import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { createProject, makeLayer, type Action, type Layer, type Project } from '@/shared/model'
import { applyAction } from '@/shared/actions'
import { panelProgress } from '@/shared/book/preflight'
import { checkManuscript } from '@/shared/book/book-checks'
import { nextPanelStatus, pendingReview } from '@/shared/review/panel-review'
import { canvasPanelSource } from '@/shared/board/canvas-panel'
import { captureLayer, createPasteAction } from '@/shared/layer/layer-copy'
import { letteringValues } from '@/shared/lettering/dialogue'
import { ProjectStore } from '@/main/module/project'
import { strokeTouchesPanel } from '@/shared/artwork/ink-path'

const done = { layout: true, art: true, lettering: true }

const layer = (project: Project, id: string) => {
  return project.pages[0].layers.find((l) => l.id === id)!
}

test('斜向笔画只复核实际穿过的画格，旋转画格、压感和单点按笔尖宽度判定', () => {
  const project = createProject()
  const page = project.pages[0]
  const hit = makeLayer('panel', {
    x: 350,
    y: 350,
    width: 160,
    height: 160,
    rotation: 17,
    panelStatus: { ...done },
  })
  const miss = makeLayer('panel', {
    x: 630,
    y: 80,
    width: 120,
    height: 140,
    rotation: 27,
    panelStatus: { ...done },
  })
  const pen = makeLayer('stroke', {
    x: 0,
    y: 0,
    width: 1200,
    height: 1800,
    points: [
      [70, 70],
      [820, 820],
    ],
    strokeWidth: 8,
  })
  page.layers = [hit, miss]
  const changed = applyAction({ input: project, action: { type: 'layer.add', layer: pen } })
  assert.deepEqual(pendingReview(layer(changed, hit.id)), ['art'])
  assert.deepEqual(pendingReview(layer(changed, miss.id)), [])
  assert.deepEqual(
    checkManuscript({ project: changed })
      .filter((m) => m.label.includes('缺少画稿'))
      .map((m) => m.layerId),
    [miss.id],
  )
  const dot = makeLayer('stroke', {
    x: 0,
    y: 0,
    width: 1200,
    height: 1800,
    points: [[347, 403]],
    strokeWidth: 8,
  })
  assert.ok(strokeTouchesPanel(dot, { ...hit, rotation: 0 }))
  assert.ok(!strokeTouchesPanel({ ...dot, inkPressure: [0.01] }, { ...hit, rotation: 0 }))
})
const manuscript = () => {
  const project = createProject()
  const page = project.pages[0]
  const first = makeLayer('panel', {
    x: 610,
    y: 100,
    width: 520,
    height: 640,
    readingOrder: 1,
    panelStatus: { ...done },
    name: '候车',
  })
  const second = makeLayer('panel', {
    x: 60,
    y: 100,
    width: 520,
    height: 640,
    readingOrder: 2,
    panelStatus: { ...done },
    name: '上车',
  })
  const art = makeLayer('effect', {
    x: 610,
    y: 100,
    width: 520,
    height: 640,
    parentId: first.id,
    toneDensity: 0.2,
  })
  const balloon = makeLayer('balloon', {
    x: 920,
    y: 140,
    width: 140,
    height: 180,
    parentId: first.id,
    speaker: '千代',
    text: '走吧。',
  })
  page.layers.push(first, second, art, balloon)
  return { project, page, first, second, art, balloon }
}

const update = (project: Project, id: string, patch: Partial<Layer>) => {
  return applyAction({ input: project, action: { type: 'layer.update', id, patch } })
}

test('只把改动过的部分交回复核，定稿计数、出稿检查和重新确认同步', () => {
  const { project, page, first, second, art, balloon } = manuscript()
  const ink = update(project, art.id, { toneDensity: 0.5 })
  assert.deepEqual(layer(ink, first.id).panelStatus, { ...done, art: false, pending: ['art'] })
  assert.deepEqual(layer(ink, second.id).panelStatus, done)
  assert.equal(panelProgress(page), '2/2 格定稿')
  const before = letteringValues(balloon)
  const changed = applyAction({
    input: ink,
    action: {
      type: 'lettering.batch',
      edits: [
        {
          type: 'lettering.edit',
          pageId: page.id,
          id: balloon.id,
          before,
          after: { ...before, parts: ['跟我走。'] },
        },
      ],
    },
  })
  assert.equal(panelProgress(changed.pages[0]), '1/2 格定稿 · 1 格待核')
  const pending = checkManuscript({ project: changed }).filter((m) => m.group === '定稿')
  assert.equal(pending.length, 1)
  assert.equal(pending[0].layerId, first.id)
  assert.match(pending[0].label, /画稿、嵌字/u)
  assert.ok(layer(changed, first.id).panelStatus?.layout)
  const approved = update(changed, first.id, {
    panelStatus: nextPanelStatus(layer(changed, first.id), 'art'),
  })
  assert.deepEqual(pendingReview(layer(approved, first.id)), ['lettering'])
  const all = update(approved, first.id, {
    panelStatus: nextPanelStatus(layer(approved, first.id), 'lettering'),
  })
  assert.deepEqual(layer(all, first.id).panelStatus, done)
  assert.equal(panelProgress(all.pages[0]), '2/2 格定稿')
  assert.ok(!checkManuscript({ project: all }).some((m) => m.group === '定稿'))
})

test('重命名、锁定和调整参考备注不打回成稿，更新分镜说明或读序只影响分镜', () => {
  const { project, page, first, second, art } = manuscript()
  const rename = update(project, art.id, { name: '新名字', locked: true, notes: '色调仍在尝试' })
  assert.equal(panelProgress(rename.pages[0]), '2/2 格定稿')
  const shot = update(rename, first.id, { prompt: '特写，眼神转向站牌。' })
  assert.deepEqual(pendingReview(layer(shot, first.id)), ['layout'])
  const order = applyAction({
    input: project,
    action: {
      type: 'panel.order',
      pageId: page.id,
      ids: [second.id, first.id],
    },
  })
  assert.deepEqual(pendingReview(layer(order, second.id)), ['layout'])
  const moved = applyAction({
    input: project,
    action: {
      type: 'layer.translate',
      pageId: page.id,
      id: first.id,
      dx: 8,
      dy: 10,
    },
  })
  assert.deepEqual(pendingReview(layer(moved, first.id)), ['layout'])
  const before = canvasPanelSource(page, first)
  const off = update(project, first.id, { panelStatus: nextPanelStatus(first, 'layout') })
  assert.equal(before.signature, canvasPanelSource(off.pages[0], layer(off, first.id)).signature)
})

test('无裁切笔迹按实际落笔范围匹配，草稿和隐藏层不打回画稿，改说话人触发嵌字复核', () => {
  const { project, first, second, balloon } = manuscript()
  const stroke = makeLayer('stroke', {
    x: 0,
    y: 0,
    width: 1200,
    height: 1800,
    points: [
      [130, 110],
      [240, 140],
    ],
  })
  const next = applyAction({ input: project, action: { type: 'layer.add', layer: stroke } })
  assert.deepEqual(pendingReview(layer(next, second.id)), ['art'])
  assert.deepEqual(pendingReview(layer(next, first.id)), [])
  for (const variant of [{ draft: true }, { visible: false }, { opacity: 0 }]) {
    const no = applyAction({
      input: project,
      action: { type: 'layer.add', layer: { ...stroke, ...variant } },
    })
    assert.equal(panelProgress(no.pages[0]), '2/2 格定稿')
  }
  const line = update(project, balloon.id, { speaker: '支配人' })
  assert.deepEqual(pendingReview(layer(line, first.id)), ['lettering'])
  const removed = applyAction({ input: project, action: { type: 'layer.remove', id: balloon.id } })
  assert.deepEqual(pendingReview(layer(removed, first.id)), ['lettering'])
})

test('新切格、复制粘贴与页面备选不继承定稿，原格保留必要复核', () => {
  const { project, page, first, art, balloon } = manuscript()
  const newPanelId = randomUUID()
  const divided = applyAction({
    input: project,
    action: {
      type: 'panel.split',
      pageId: page.id,
      id: first.id,
      newPanelId,
      from: [550, 400],
      to: [1170, 400],
      gap: 20,
      keepLettering: true,
      childIds: { [art.id]: randomUUID(), [balloon.id]: randomUUID() },
    },
  })
  assert.equal(layer(divided, newPanelId).panelStatus, undefined)
  assert.ok(pendingReview(layer(divided, first.id)).includes('layout'))
  const paste = createPasteAction({
    copy: captureLayer({ project, id: first.id }),
    folderId: null,
    isDuplicate: true,
  })
  const copy = applyAction({ input: project, action: paste })
  assert.equal(layer(copy, paste.selectedId).panelStatus, undefined)
  const variant = applyAction({
    input: project,
    action: {
      type: 'page.duplicate-variant',
      sourcePageId: page.id,
      newPageId: randomUUID(),
    },
  })
  assert.equal(panelProgress(variant.pages[1]), '0/2 格定稿')
  assert.equal(panelProgress(variant.pages[0]), '2/2 格定稿')
})
test('整批修改只比较最终结果，撤销和工程重开保留复核状态', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-status-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const { project, page, first, balloon } = manuscript()
  store.replace({ project })
  const exec = (action: Action) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  exec({
    type: 'board.item.add',
    item: {
      kind: 'page',
      id: randomUUID(),
      pageId: page.id,
      x: 20,
      y: 40,
      width: 300,
      height: 450,
      z: 1,
      title: page.name,
    },
  })
  exec({
    type: 'board.edit',
    actions: ['临时', balloon.text].map((text) => ({
      type: 'layer.update',
      pageId: page.id,
      id: balloon.id,
      patch: { text },
    })),
  })
  assert.deepEqual(pendingReview(layer(store.project, first.id)), [])
  exec({ type: 'layer.update', id: balloon.id, patch: { vertical: true } })
  assert.deepEqual(pendingReview(layer(store.project, first.id)), ['lettering'])
  exec({ type: 'history.undo' })
  assert.deepEqual(layer(store.project, first.id).panelStatus, done)
  exec({ type: 'history.redo' })
  const path = join(root, 'check.chiyo')
  store.save(path)
  store.open(path)
  assert.deepEqual(pendingReview(layer(store.project, first.id)), ['lettering'])
})
