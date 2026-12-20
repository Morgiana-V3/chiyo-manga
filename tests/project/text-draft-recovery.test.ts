import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, readdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'

import { ProjectStore, TextDraftRecovery } from '@/main/module/project'
import { createProject, makeLayer, type TextDrafts, type Action } from '@/shared/model'
import { letteringValues } from '@/shared/lettering/dialogue'
import { applyAction } from '@/shared/actions'
import {
  draftCount,
  letteringDrafts,
  scriptDrafts,
  letteringSession,
} from '@/renderer/src/store/lettering-session'
import { reviewConflicts } from '@/renderer/src/service/lettering'

const sample = () => {
  const project = createProject()
  const page = project.pages[0]
  page.story = '小满：夜车'
  const layer = makeLayer('balloon', { speaker: '小满', text: '夜车' })
  page.layers.push(layer)
  const before = letteringValues(layer)
  const draft: TextDrafts = {
    projectId: project.id,
    scripts: [
      {
        type: 'story.edit',
        pageId: page.id,
        name: page.name,
        before: page.story,
        after: '小满：夜行列车',
      },
    ],
    lettering: [
      {
        type: 'lettering.edit',
        pageId: page.id,
        id: layer.id,
        before,
        after: { ...before, parts: ['夜行列车'] },
      },
    ],
  }
  return { project, draft, page, layer }
}

test('文稿恢复文件与当前工程隔离，损坏时仍能打开作品，空草稿清除临时文件', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-drafts-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { draft, project } = sample()
  const cache = new TextDraftRecovery(root)
  cache.write(project.id, draft)
  assert.deepEqual(cache.read(project.id), draft)
  assert.equal(cache.read(randomUUID()), undefined)
  cache.write(randomUUID(), { ...draft, scripts: [] })
  assert.deepEqual(cache.read(project.id), draft)
  assert.throws(() =>
    cache.write(project.id, {
      ...draft,
      scripts: [{ ...draft.scripts[0], after: '字'.repeat(10001) }],
    }),
  )
  assert.deepEqual(cache.read(project.id), draft)
  writeFileSync(join(root, 'recovery-text.json'), 'invalid')
  assert.equal(cache.read(project.id), undefined)
  writeFileSync(join(root, 'recovery-text.json.tmp'), JSON.stringify(draft))
  assert.deepEqual(cache.read(project.id), draft)
  cache.write(project.id, { ...draft, scripts: [], lettering: [] })
  assert.equal(cache.read(project.id), undefined)
})

test('恢复本地文稿只还原未应用的修改，冲突及临时无效读序保留供核对', (t) => {
  letteringSession.resetReview()
  t.after(letteringSession.resetReview)
  const { project, draft, layer, page } = sample()
  letteringSession.restoreDrafts(createProject(), draft)
  assert.equal(draftCount.value, 0)
  letteringSession.updateScript(page, '新的台词')
  assert.equal(scriptDrafts.get(page.id)?.before, page.story)
  letteringSession.updateScript(page, page.story!)
  assert.equal(draftCount.value, 0)
  layer.text = '另一版本'
  draft.lettering[0].after.order = 501
  letteringSession.restoreDrafts(project, draft)
  assert.equal(draftCount.value, 2)
  assert.equal(reviewConflicts(project.pages, letteringDrafts.values()).size, 1)
  letteringSession.resetReview()
  layer.text = '夜行列车'
  draft.lettering[0].after.order = null
  page.story = draft.scripts[0].after
  letteringSession.restoreDrafts(project, draft)
  assert.equal(draftCount.value, 0)
})

test('保存同时提交剧本和校对，整批撤销重做并实际重开工程，恢复副本不随工程打包', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-doc-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const runtime = { root, dataDirectory: root, mode: 'test', mcpConfig: '' }
  const { project, draft } = sample()
  const cache = new TextDraftRecovery(root)
  const store = new ProjectStore(root, runtime)
  store.replace({ project })
  cache.write(project.id, draft)
  const file = join(root, 'book.chiyo')
  store.save(file)
  const archive = unzipSync(readFileSync(file))
  assert.deepEqual(Object.keys(archive), ['project.json'])
  assert.ok(!Buffer.from(archive['project.json']).toString().includes('夜行列车'))
  const restarted = new ProjectStore(root, runtime)
  const drafts = new TextDraftRecovery(root).read(restarted.project.id)!
  const exec = (action: Action) =>
    restarted.execute({
      input: action,
      expectedRevision: restarted.project.revision,
      operationId: randomUUID(),
    })
  const apply: Action = { type: 'lettering.batch', edits: [...drafts.lettering, ...drafts.scripts] }
  const baseline = restarted.project.revision
  const content = () => [
    restarted.project.pages[0].story,
    restarted.project.pages[0].layers[0].text,
  ]
  exec(apply)
  assert.equal(restarted.project.revision, baseline + 1)
  assert.deepEqual(content(), ['小满：夜行列车', '夜行列车'])
  exec({ type: 'history.undo' })
  assert.deepEqual(content(), ['小满：夜车', '夜车'])
  exec({ type: 'history.redo' })
  assert.deepEqual(content(), ['小满：夜行列车', '夜行列车'])
  restarted.save(file)
  restarted.open(file)
  assert.deepEqual(content(), ['小满：夜行列车', '夜行列车'])
  const stale = structuredClone(project)
  stale.pages[0].story = '原稿已更新'
  assert.throws(() => applyAction({ input: stale, action: apply }), /剧本已变化/u)
  assert.equal(stale.pages[0].layers[0].text, '夜车')
})

test('文字恢复位置不可替换时保留唯一的旧版临时草稿', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-draft-busy-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { draft, project } = sample()
  const cache = new TextDraftRecovery(root)
  mkdirSync(join(root, 'recovery-text.json'))
  writeFileSync(join(root, 'recovery-text.json.tmp'), JSON.stringify(draft))
  assert.throws(() => cache.write(project.id, { ...draft, scripts: [] }))
  assert.deepEqual(cache.read(project.id), draft)
  assert.deepEqual(readdirSync(root).sort(), ['recovery-text.json', 'recovery-text.json.tmp'])
})
