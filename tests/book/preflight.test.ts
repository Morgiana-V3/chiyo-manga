import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ProjectStore } from '@/main/module/project'
import { makeLayer, createProject } from '@/shared/model'
import { pageAnnotationSchema } from '@/shared/review/annotations'
import { panelProgress, preflight } from '@/shared/book/preflight'

test('预检只检查正式可印内容，识别四类问题并返回问题位置', () => {
  const project = createProject()
  const page = project.pages[0]
  const empty = makeLayer('panel', { x: 100, y: 800 })
  const full = makeLayer('panel', { x: 100, y: 100 })
  const ink = makeLayer('image', {
    x: 100,
    y: 100,
    parentId: full.id,
    assetId: crypto.randomUUID(),
  })
  const overflow = makeLayer('balloon', {
    x: 200,
    y: 100,
    width: 30,
    height: 30,
    text: '这段文字太长了',
    autoFit: false,
  })
  const gutter = makeLayer('text', { x: page.width - 18, width: 50, y: 100, text: '字' })
  page.layers = [
    empty,
    full,
    ink,
    overflow,
    gutter,
    makeLayer('text', { text: '安全', x: 100, y: 200, width: page.width }),
    makeLayer('panel', { draft: true }),
  ]
  const annotation = pageAnnotationSchema.parse({
    id: crypto.randomUUID(),
    panelId: full.id,
    index: 1,
    region: { shape: 'circle', center: [0.5, 0.5] },
    mode: 'local',
    status: 'ready',
    createdAt: '',
    updatedAt: '',
  })
  page.annotations = [annotation]
  project.pages.push({ ...structuredClone(page), id: crypto.randomUUID(), adopted: false })
  const issues = preflight(project)
  assert.deepEqual(
    issues.map((i) => [i.kind, i.layerId ?? i.annotationId]),
    [
      ['empty-panel', empty.id],
      ['overflow', overflow.id],
      ['gutter', gutter.id],
      ['annotation', annotation.id],
    ],
  )
  assert.ok(issues.every((i) => i.pageId === page.id))
  project.binding = { direction: 'ltr', firstPageSingle: true }
  assert.equal(
    preflight(project).some((i) => i.kind === 'gutter'),
    false,
  )
})
test('格定稿与整话角色样式分别单步回退，跳过文件夹锁和其他说话人', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chiyo-dialogue-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const page = store.project.pages[0]
  const panel = makeLayer('panel')
  const source = makeLayer('balloon', {
    speaker: '千代',
    fontFamily: 'thought-kai',
    fontWeight: 500,
    letterSpacing: 2,
    lineHeight: 1.6,
    tateChuYoko: true,
    vertical: true,
    fontSize: 38,
  })
  page.layers = [panel, source]
  const other = createProject().pages[0]
  const folder = makeLayer('group', { locked: true })
  const same = makeLayer('balloon', { speaker: '千代', text: '下一页', x: 320 })
  other.layers = [
    folder,
    same,
    makeLayer('balloon', { folderId: folder.id, speaker: '千代' }),
    makeLayer('balloon', { speaker: '千代', locked: true }),
    makeLayer('balloon', { speaker: '芽衣' }),
  ]
  store.project.pages.push(other)
  const run = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  run({
    type: 'layer.update',
    id: panel.id,
    patch: { panelStatus: { art: true, layout: true, lettering: true } },
  })
  assert.equal(panelProgress(store.project.pages[0]), '1/1 格定稿')
  assert.equal(
    run({ type: 'dialogue.sync-speaker-style', pageId: page.id, id: source.id }).updatedBalloons,
    1,
  )
  assert.deepEqual(store.project.pages[1].layers[1], {
    ...same,
    fontFamily: source.fontFamily,
    fontWeight: 500,
    fontSize: 38,
    vertical: true,
    tateChuYoko: true,
    lineHeight: 1.6,
    letterSpacing: 2,
  })
  assert.deepEqual(store.project.pages[1].layers.slice(2), other.layers.slice(2))
  run({ type: 'history.undo' })
  assert.deepEqual(store.project.pages[1], other)
  run({ type: 'history.undo' })
  assert.equal(panelProgress(store.project.pages[0]), '0/1 格定稿')
})
