import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ProjectStore } from '../src/main/project-store'
import { applyAction } from '../src/shared/actions'
import { actionSchema, createProject, makeLayer, type Action } from '../src/shared/model'
import { translationTargets } from '../src/shared/layers'
import { planPanelDivision } from '../src/renderer/src/board/panel-division'
import { addInkSample, brushWidth, compactStroke, newStroke } from './fixtures/paper-ink'

test('格框与带裁切内容整体移动，目录与裁切指向同一内容时只移动一次', () => {
  const project = createProject()
  const page = project.pages[0]
  const folder = makeLayer('group')
  const panel = makeLayer('panel', { folderId: folder.id })
  const art = makeLayer('stroke', {
    folderId: folder.id,
    parentId: panel.id,
    points: [
      [0, 0],
      [10, 15],
    ],
  })
  const letter = makeLayer('balloon', { parentId: panel.id, breakout: true, text: '一起来吧。' })
  const other = makeLayer('text', { text: '页外' })
  page.layers = [folder, panel, art, letter, other]
  const move = { type: 'layer.translate' as const, id: panel.id, pageId: page.id, dx: 12, dy: -7 }
  const changed = applyAction(project, actionSchema.parse(move))
  assert.equal(changed.selectedId, panel.id)
  for (const [i, layer] of changed.pages[0].layers.entries()) {
    assert.equal(layer.x, page.layers[i].x + (i >= 1 && i <= 3 ? 12 : 0))
    assert.equal(layer.y, page.layers[i].y + (i >= 1 && i <= 3 ? -7 : 0))
  }
  const all = applyAction(project, { ...move, id: folder.id })
  assert.equal(all.pages[0].layers[2].x, art.x + 12)
  assert.equal(all.pages[0].layers[3].x, letter.x + 12)
  assert.equal(all.pages[0].layers[4].x, other.x)
  art.locked = true
  assert.throws(() => applyAction(project, move), /锁定/u)
  assert.throws(() => translationTargets(page.layers, folder.id), /锁定/u)
  const frame = applyAction(project, { ...move, frameOnly: true })
  assert.equal(frame.pages[0].layers[1].x, panel.x + 12)
  assert.equal(frame.pages[0].layers[2].x, art.x)
  assert.equal(frame.pages[0].layers[3].x, letter.x)
  folder.locked = true
  assert.throws(() => applyAction(project, { ...move, frameOnly: true }), /锁定/u)
})

test('画笔保留单点和精细短线，笔径分开记忆且符合工程约束', () => {
  const project = createProject()
  const paper = project.pages[0]
  assert.equal(brushWidth(0, 'pen'), 4)
  assert.equal(brushWidth(NaN, 'white'), 18)
  assert.equal(brushWidth(48, 'pen'), 40)
  const stroke = newStroke(paper, { kind: 'white', width: 24 }, [320.5, 425.25])
  addInkSample(stroke.points, [320.5, 425.25], true)
  const dot = compactStroke(stroke)
  assert.deepEqual([dot.x, dot.y, dot.width, dot.height], [320.5, 425.25, 8, 8])
  assert.equal(dot.stroke, '#ffffff')
  assert.deepEqual(dot.points, [[0, 0]])
  addInkSample(stroke.points, [320.45, 425.23])
  assert.equal(stroke.points.length, 1)
  addInkSample(stroke.points, [320.4, 425.21], true)
  assert.equal(stroke.points.length, 2)
  const compact = compactStroke(stroke)
  assert.deepEqual(
    compact.points.map(([x, y]) => [x + compact.x, y + compact.y]),
    stroke.points,
  )
})

test('超长连续笔画在点数限制内保留首尾和最近一段，原稿坐标无偏移', () => {
  const project = createProject()
  const paper = project.pages[0]
  const line = newStroke(paper, { kind: 'pen', width: 4 }, [900, 760])
  for (let i = 1; i <= 17511; i++) addInkSample(line.points, [i % 500, i % 700])
  addInkSample(line.points, [738, 1167], true)
  assert.ok(line.points.length <= 5000)
  assert.deepEqual(line.points[0], [900, 760])
  assert.deepEqual(line.points.at(-2), [11, 11])
  assert.deepEqual(line.points.at(-1), [738, 1167])
  const layer = compactStroke(line)
  const next = applyAction(
    project,
    actionSchema.parse({ type: 'layer.add', pageId: paper.id, layer }),
  )
  assert.deepEqual(next.pages[0].layers[0], layer)
})

test('连续等分和整体平移各占一个撤销步骤，重做后工程可以重开', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-page-edit-'))
  try {
    const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
    const exec = (action: Action) => store.execute(action, store.project.revision, randomUUID())
    const page = store.project.pages[0]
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
    const panel = makeLayer('panel', { x: 60, y: 60, width: 1080, height: 1680, readingOrder: 1 })
    const letter = makeLayer('text', {
      x: 180,
      y: 88,
      width: 240,
      height: 120,
      parentId: panel.id,
      text: '别错过这班车。',
    })
    exec({ type: 'layer.add', layer: panel })
    exec({ type: 'layer.add', layer: letter })
    const original = structuredClone(store.project.pages[0])
    const plan = planPanelDivision(structuredClone(original), panel, 'rows', 6, 18, 'rtl')
    exec({ type: 'board.edit', actions: plan.actions })
    const divided = structuredClone(store.project.pages[0])
    assert.equal(divided.layers.length, 7)
    exec({ type: 'layer.translate', pageId: page.id, id: panel.id, dx: 12, dy: 18 })
    const moved = structuredClone(store.project.pages[0])
    assert.equal(moved.layers.find((l) => l.id === letter.id)?.y, 106)
    exec({ type: 'history.undo' })
    assert.deepEqual(store.project.pages[0], divided)
    exec({ type: 'history.undo' })
    assert.deepEqual(store.project.pages[0], original)
    exec({ type: 'history.redo' })
    exec({ type: 'history.redo' })
    assert.deepEqual(store.project.pages[0], moved)
    const path = join(root, 'page.chiyo')
    store.save(path)
    store.open(path)
    assert.deepEqual(store.project.pages[0], moved)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
