import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { applyAction } from '../src/shared/actions'
import { initialLens } from '../src/shared/camera-stage'
import {
  actionSchema,
  adoptedPages,
  createProject,
  makeLayer,
  projectSchema,
  validateProject,
  type Project,
} from '../src/shared/model'

function edit(project: Project, action: unknown) {
  return applyAction(project, actionSchema.parse(action))
}

function setup() {
  const initial = createProject()
  const boardId = randomUUID()
  const pageId = randomUUID()
  const cameraId = randomUUID()
  const frame = { x: 12, y: 24, width: 384, height: 264, z: 1, boardId }
  const panel = makeLayer('panel', { strokeWidth: 0 })
  const board = edit(initial, { type: 'board.add', id: boardId, name: '工作区' })
  const draft = edit(board, {
    type: 'page.add',
    draftOf: 'standalone',
    page: { ...initial.pages[0], id: pageId, storyboard: true, layers: [panel] },
    boardPlacement: { ...frame, id: randomUUID() },
    activate: false,
  })
  const project = edit(draft, {
    type: 'board.item.add',
    boardId,
    item: { ...frame, id: cameraId, kind: 'camera', setup: 'parallel', lens: initialLens() },
  })
  const shot = { cameraId, subjectsOnly: true }
  const attach = { type: 'layer.update', pageId, id: panel.id, patch: { storyboardShot: shot } }
  const linked = edit(project, { type: 'board.edit', boardId, actions: [attach] })
  return { initial, linked, pageId, panel, boardId, shot, attach }
}

test('无框分镜稿绑定镜头可随工程保存，分镜稿不替换书稿，显示开关独立于连线', () => {
  const { initial, linked, pageId, shot, attach } = setup()
  const saved = projectSchema.parse(JSON.parse(JSON.stringify(linked)))
  validateProject(saved)
  assert.deepEqual(adoptedPages(saved), initial.pages)
  assert.equal(saved.activePageId, initial.activePageId)
  const draft = saved.pages[1]
  assert.equal(draft.storyboard, true)
  assert.equal(draft.layers[0].strokeWidth, 0)
  assert.deepEqual(draft.layers[0].storyboardShot, shot)
  const off = edit(saved, { type: 'page.update', pageId, patch: { storyboard: false } })
  assert.equal(off.pages[1].storyboard, false)
  assert.deepEqual(off.pages[1].layers[0].storyboardShot, shot)
  const clear = edit(saved, { ...attach, patch: { storyboardShot: null } })
  assert.equal(clear.pages[1].layers[0].storyboardShot, null)
})

test('复制分镜稿沿用镜头，删除镜头或整张画布只断开绑定，保留分格和原始工程', () => {
  const { linked, pageId, shot, boardId } = setup()
  const both = edit(linked, {
    type: 'page.duplicate-variant',
    sourcePageId: pageId,
    newPageId: randomUUID(),
  })
  assert.notEqual(both.pages[1].layers[0].id, both.pages[2].layers[0].id)
  for (const action of [
    { type: 'board.item.remove', boardId, id: shot.cameraId },
    { type: 'board.remove', boardId },
  ]) {
    const cleared = edit(both, action)
    for (const i of [1, 2]) {
      assert.equal(both.pages[i].storyboard, true)
      assert.deepEqual(both.pages[i].layers[0].storyboardShot, shot)
      assert.equal(cleared.pages[i].layers[0].storyboardShot, undefined)
      assert.equal(cleared.pages[i].layers[0].strokeWidth, 0)
    }
  }
})

test('拒绝镜头关联到非画格、失效镜头或错误类型的节点', () => {
  const { linked, attach, pageId, shot } = setup()
  const layer = makeLayer('text', { storyboardShot: shot })
  assert.throws(() => edit(linked, { type: 'layer.add', pageId, layer }), /只有画格/)
  for (const cameraId of [randomUUID(), linked.boards![0].items[0].id]) {
    assert.throws(
      () => edit(linked, { ...attach, patch: { storyboardShot: { cameraId } } }),
      /镜头不存在/,
    )
  }
  delete linked.boards
  assert.throws(() => validateProject(linked), /镜头不存在/)
})

test('仅当分镜画面变更时复核绑定格和页面，移动镜头卡片不触发复核', () => {
  const { linked, pageId, shot, boardId } = setup()
  const page = linked.pages[1]
  page.layers[0].panelStatus = { layout: true, art: true }
  const reviewId = randomUUID()
  const review = edit(linked, {
    type: 'board.item.add',
    boardId,
    item: {
      id: reviewId,
      x: 32,
      y: 16,
      width: 340,
      height: 330,
      kind: 'review',
      review: { pageId },
    },
  })
  const approved = edit(review, {
    type: 'board.item.update',
    boardId,
    id: reviewId,
    patch: { review: { checks: [{ key: 'story', status: 'pass' }] } },
  })
  const check = (project: Project) =>
    project.boards![0].items.find((item) => item.kind === 'review')?.review.checks?.story?.status
  const move = { type: 'board.item.update', boardId, id: shot.cameraId, patch: { x: 220 } }
  const shifted = edit(approved, move)
  assert.equal(check(shifted), 'pass')
  assert.equal(shifted.pages[1].layers[0].panelStatus?.layout, true)
  for (const action of [
    {
      type: 'board.edit',
      boardId,
      actions: [{ ...move, patch: { lens: { ...initialLens(), yaw: 110 } } }],
    },
    { type: 'board.item.remove', boardId, id: shot.cameraId },
  ]) {
    const changed = edit(shifted, action)
    assert.equal(check(changed), undefined)
    const status = changed.pages[1].layers[0].panelStatus
    assert.equal(status?.layout, false)
    assert.equal(status?.art, true)
  }
})
