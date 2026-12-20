import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { applyAction } from '@/shared/actions'
import { storyboardService } from '@/shared/storyboard'
import { layerPaperPoint, visibleLocalBounds } from '@/shared/panel/panel-geometry'
import { initialLens } from '@/shared/camera/camera-stage'
import {
  actionSchema,
  adoptedPages,
  createProject,
  makeLayer,
  projectSchema,
  validateProject,
  type Project,
} from '@/shared/model'

const edit = (project: Project, action: unknown) => {
  return applyAction({ input: project, action: actionSchema.parse(action) })
}

const setup = () => {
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
test('斜切无框分镜时只给大格留镜头，可指定换边，笔划方向不改变结果', () => {
  const { linked, panel, pageId, shot } = setup()
  const page = linked.pages.find((p) => p.id === pageId)!
  for (const direction of ['rtl', 'ltr'] as const) {
    const a = layerPaperPoint(panel, [panel.width * 0.72, 0])
    const b = layerPaperPoint(panel, [panel.width, panel.height * 0.6])
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const cut = storyboardService.createSplitAction({
        page,
        panel,
        from,
        to,
        gapPx: 8,
        direction,
      })
      const pieces = edit(linked, cut).pages[1].layers
      assert.equal(pieces.length, 2)
      const main = pieces.find((p) => p.vertices?.length === 5)!
      const triangle = pieces.find((p) => p.vertices?.length === 3)!
      assert.equal(triangle.storyboardShot, undefined)
      assert.deepEqual(main.storyboardShot, shot)
      assert.equal(main.strokeWidth, 0)
      const other = edit(linked, {
        ...cut,
        shotTarget: triangle.id === panel.id ? 'original' : 'new',
      }).pages[1]
      assert.deepEqual(other.layers.find((p) => p.id === triangle.id)?.storyboardShot, shot)
      assert.equal(other.layers.find((p) => p.id === main.id)?.storyboardShot, undefined)
    }
  }
  assert.deepEqual(page.layers[0].storyboardShot, shot)
})
test('旋转分镜等分按阅读顺序保留一个镜头，预览和落盘一致', () => {
  const { linked, pageId, boardId, shot } = setup()
  const page = linked.pages.find((p) => p.id === pageId)!
  const panel = page.layers[0]
  Object.assign(panel, { width: 910, height: 688, x: 135, y: 210, rotation: 11 })
  for (const axis of ['rows', 'columns'] as const) {
    for (const direction of ['ltr', 'rtl'] as const) {
      for (const n of [2, 3, 4, 5, 6]) {
        const plan = storyboardService.planPanelDivision({
          page,
          panelId: panel.id,
          axis,
          count: n,
          gapPx: 14,
          direction,
        })
        const saved = edit(linked, { type: 'board.edit', boardId, actions: plan.actions })
        const parts = saved.pages[1].layers
        assert.deepEqual(parts, plan.layers)
        assert.equal(parts.filter((p) => p.storyboardShot).length, 1)
        assert.deepEqual(parts[0].storyboardShot, shot)
        const box = visibleLocalBounds(parts[0])
        if (axis === 'rows') {
          assert.ok(box.minY < 1)
        } else if (direction === 'ltr') {
          assert.ok(box.minX < 1)
        } else {
          assert.ok(box.minX > panel.width * 0.45)
        }
      }
    }
  }
})
test('梯形三等分按最终各格的面积选择镜头，不复制到其他格', () => {
  const { linked, pageId, boardId, shot } = setup()
  const page = linked.pages.find((p) => p.id === pageId)!
  const panel = page.layers[0]
  Object.assign(panel, {
    width: 880,
    height: 688,
    shape: 'polygon',
    vertices: [
      [0, 0.4],
      [1, 0],
      [1, 1],
      [0, 0.6],
    ],
  })
  const plan = storyboardService.planPanelDivision({
    page,
    panelId: panel.id,
    axis: 'columns',
    count: 3,
    gapPx: 10,
    direction: 'ltr',
  })
  assert.deepEqual(
    plan.layers.map((p) => p.storyboardShot),
    [undefined, undefined, shot],
  )
  assert.deepEqual(
    edit(linked, { type: 'board.edit', boardId, actions: plan.actions }).pages[1].layers,
    plan.layers,
  )
})

test('换边指令与两种拖动方向的预览一致，镜头只保留一份', () => {
  const { linked, pageId, shot } = setup()
  const page = linked.pages.find((item) => item.id === pageId)!
  const panel = page.layers[0]
  const top = layerPaperPoint(panel, [panel.width * 0.66, 0])
  const bottom = layerPaperPoint(panel, [panel.width * 0.78, panel.height])
  for (const direction of ['ltr', 'rtl'] as const) {
    for (const isSwap of [false, true]) {
      for (const [from, to] of [
        [top, bottom],
        [bottom, top],
      ]) {
        const input = { page, panel, from, to, direction, isSwap, gapPx: 10 }
        const preview = storyboardService.previewSplit(input)
        const action = storyboardService.createSplitAction(input)
        const saved = edit(linked, action).pages[1]
        const owner = saved.layers.filter((layer) => layer.storyboardShot)
        assert.equal(owner.length, 1)
        assert.deepEqual(owner[0].storyboardShot, shot)
        assert.equal(owner[0].id, preview.target === 'original' ? panel.id : action.newPanelId)
        assert.equal(preview.target === 'new', (direction === 'rtl') !== isSwap)
        assert.deepEqual(
          saved.layers.map((layer) => layer.vertices),
          preview.pieces,
        )
      }
    }
  }
})
