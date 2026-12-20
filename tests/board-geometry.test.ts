import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { createProject } from '@/shared/model'
import { naiV5RecipeSchema, type BoardItem, type NaiV5Card } from '@/shared/board'
import { defaultReference, outputAsset, referenceSource } from '@/renderer/src/service/nai-v5'
import { wireTarget } from '@/renderer/src/service/wire-target'
import {
  guideCoordinates,
  imageSize,
  pagePixelScale,
  fitPageViewport,
  referenceWireRoute,
  wireCurve,
  snapMove,
  snapResize,
} from '@/renderer/src/service/board-geometry'

test('page fit reserves the toolbar, rail and lower-left controls at compact and full sizes', () => {
  const controls = [
    { right: 279, top: 594 },
    { right: 268, top: 476 },
  ]
  for (const width of [424, 700, 1260]) {
    for (const aspect of [2 / 3, 1, 1.5, 3]) {
      const box = { x: -160, y: 242, width: 200 * aspect, height: 200 }
      const view = { left: 64, width, height: 640 }
      const fit = fitPageViewport({ bounds: box, view, toolbarBottom: 78, controls })!
      const left = fit.pan.x + box.x * fit.zoom
      const top = fit.pan.y + box.y * fit.zoom
      const bottom = top + fit.zoom * box.height
      assert.ok(left >= 75.99 && top >= 109.99)
      assert.ok(left + box.width * fit.zoom <= view.left + width - 11.99)
      assert.ok(bottom <= 624.01)
      for (const obstacle of controls) {
        assert.ok(left >= obstacle.right + 11.99 || bottom <= obstacle.top - 11.99)
      }
    }
  }
})

test('100% manga zoom refers to source pixels regardless of card size', () => {
  for (const width of [120, 400, 1200]) {
    const box = { x: 130, y: 80, width, height: width * 1.5 }
    const scale = pagePixelScale(box, { width: 1200, height: 1800 })
    const actual = fitPageViewport({
      bounds: box,
      view: { left: 64, width: 860, height: 680 },
      toolbarBottom: 60,
      controls: [],
      actualZoom: 1 / scale,
    })!
    assert.ok(Math.abs(1200 * scale * actual.zoom - 1200) < 1e-6)
    assert.ok(Math.abs(actual.pan.x + (box.x + box.width / 2) * actual.zoom - 494) < 1e-6)
  }
})

test('move and resize guides stay orthogonal in world coordinates at every zoom', () => {
  const moving = { x: -110, y: -240, width: 100, height: 150 }
  const target = { ...moving, x: 40, y: 30 }
  for (const zoom of [0.2, 1, 4]) {
    const move = snapMove({ moving: [moving], others: [target], dx: 149, dy: 271, zoom })
    const resize = snapResize({ box: moving, others: [target], width: 151, height: 269, zoom })
    for (const { guides } of [move, resize]) {
      assert.deepEqual(
        guides.map((guide) => guide.axis),
        ['x', 'y'],
      )
      for (const guide of guides) {
        const { x1, x2, y1, y2 } = guideCoordinates(guide)
        assert.equal(x1 === x2, guide.axis === 'x')
        assert.equal(y1 === y2, guide.axis === 'y')
        assert.deepEqual(guide.axis === 'x' ? [x1, y1, y2] : [y1, x1, x2], [
          guide.at,
          guide.from,
          guide.to,
        ])
      }
    }
  }
})

const bounds = { x: 0, y: 0, width: 240, height: 320, z: 1 }
const node = (): NaiV5Card => {
  return {
    ...bounds,
    kind: 'nai-v5',
    id: randomUUID(),
    status: 'idle',
    recipe: naiV5RecipeSchema.parse({}),
    runAssetIds: [],
  }
}

test('V5 references distinguish cropped views and follow the displayed output', () => {
  const id = randomUUID()
  const viewId = randomUUID()
  const target = node()
  target.x = 400
  const source: BoardItem = { ...bounds, id: randomUUID(), kind: 'image', assetId: id }
  const crop = { ...source, id: randomUUID(), viewId }
  const result = { ...node(), x: 150, runAssetIds: [randomUUID(), id] }
  const style = defaultReference({ id, kind: 'style' })
  assert.equal(style.strength, 0.8)
  assert.equal(defaultReference({ id, kind: 'outfit' }).role, 'outfit')
  assert.equal(defaultReference({ id, kind: 'character' }).preferSameOutfit, true)
  assert.equal(
    referenceSource({ items: [source, crop, result], target, reference: style })?.id,
    result.id,
  )
  assert.equal(
    referenceSource({ items: [source, crop, result], target, reference: { ...style, viewId } })?.id,
    crop.id,
  )
  assert.equal(
    referenceSource({ items: [source, result], target, reference: style, preferredId: source.id })
      ?.id,
    source.id,
  )
  assert.equal(
    referenceSource({
      items: [source, result],
      target,
      reference: { ...style, sourceCardId: result.id },
      preferredId: source.id,
    })?.id,
    result.id,
  )
  assert.equal(
    referenceSource({ items: [source], target, reference: { ...style, sourceCardId: result.id } }),
    undefined,
  )
  result.displayedAssetId = result.runAssetIds[0]
  assert.equal(outputAsset(result), result.runAssetIds[0])
  assert.equal(referenceSource({ items: [result, target], target, reference: style }), undefined)
})

test('both port directions accept the same reference and explain unavailable destinations', () => {
  const source = { ...node(), runAssetIds: [randomUUID()] }
  const target = node()
  assert.deepEqual(
    wireTarget({ origin: source, other: target, port: 'output' }),
    wireTarget({ origin: target, other: source, port: 'input' }),
  )
  assert.equal(wireTarget({ origin: source, other: target, port: 'output' })?.target.id, target.id)
  assert.equal(wireTarget({ origin: source, other: source, port: 'output' }), undefined)
  assert.equal(wireTarget({ origin: target, other: source, port: 'output' }), undefined)
  target.recipe.references.push({
    ...defaultReference({ id: source.runAssetIds[0], kind: 'character' }),
    sourceCardId: source.id,
  })
  assert.equal(wireTarget({ origin: target, other: source, port: 'input' })?.issue, '已连接')
  target.status = 'running'
  assert.equal(wireTarget({ origin: source, other: target, port: 'output' })?.issue, '节点正在生图')
})

test('backward wires run outside card bounds and parallel wires retain both socket positions', () => {
  const left = { ...bounds, x: 0 }
  const right = { ...bounds, x: 350 }
  const reverse = referenceWireRoute({ source: right, target: left })
  assert.ok(reverse.y > left.y + left.height)
  for (const [source, target] of [
    [left, right],
    [right, left],
  ]) {
    const upper = referenceWireRoute({ source, target, lane: -15 })
    const lower = referenceWireRoute({ source, target, lane: 15 })
    assert.ok(lower.y > upper.y)
    for (const { path } of [upper, lower]) {
      assert.ok(path.startsWith(`M ${source.x + source.width} 160 `))
      assert.ok(path.endsWith(`${target.x} 160`))
    }
  }
})

test('正向接线与拖拽预览使用同一段曲线，窄间距也不会绕到节点底部', () => {
  const target = { ...bounds, x: 256, y: 144 }
  const route = referenceWireRoute({ source: bounds, target })
  assert.deepEqual(route, wireCurve({ sourceX: 240, sourceY: 160, targetX: 256, targetY: 304 }))
  assert.equal(route.detour, undefined)
  assert.equal(route.y, 232)
  assert.ok(route.length >= Math.hypot(16, 144))
  const upper = referenceWireRoute({ source: bounds, target, lane: -17 })
  const lower = referenceWireRoute({ source: bounds, target, lane: 17 })
  assert.ok(upper.x > lower.x && upper.y < lower.y)
  assert.match(upper.path, /^M 240 160 C .+ S .+, 256 304$/)
})

test('回折连线给卡片标题和相邻连线留出空间，适合窗口计入两侧弧线', () => {
  const source = { ...bounds, x: 620 }
  const first = referenceWireRoute({ source, target: bounds })
  assert.ok(first.detour)
  assert.ok(first.detour.x < bounds.x)
  assert.ok(first.detour.x + first.detour.width > source.x + source.width)
  assert.equal(first.detour.y, first.y)
  const obstacle = { x: 321, y: first.y + 36, width: 124, height: 94 }
  const next = referenceWireRoute({
    source,
    target: bounds,
    lane: 0,
    occupied: [source, bounds, first.detour, obstacle],
  })
  assert.ok(Math.abs(next.y - first.y) >= 26)
  assert.ok(next.y <= obstacle.y - 48 || next.y >= obstacle.y + obstacle.height + 26)
  const tall = { ...obstacle, y: -60, height: 720 }
  const around = referenceWireRoute({
    source,
    target: bounds,
    lane: 0,
    occupied: [source, bounds, tall],
  })
  assert.ok(around.y >= tall.y + tall.height + 26)
  assert.equal(
    referenceWireRoute({ source, target: bounds, lane: 0, occupied: [{ ...obstacle, x: 960 }] }).y,
    first.y,
  )
})

test('V5 batch edits respect board ownership for add, update and removal', () => {
  const card = node()
  const boardId = randomUUID()
  const project = applyAction({
    input: createProject(),
    action: { type: 'board.add', id: boardId, name: '副画布' },
  })
  const added = applyAction({
    input: project,
    action: {
      type: 'board.edit',
      boardId,
      actions: [
        { type: 'board.item.add', item: card },
        { type: 'board.item.update', id: card.id, patch: { title: '新配方' } },
      ],
    },
  })
  assert.equal(added.boards?.[0].items[0].title, '新配方')
  assert.throws(
    () =>
      applyAction({
        input: added,
        action: {
          type: 'board.edit',
          actions: [{ type: 'board.item.remove', id: card.id }],
        },
      }),
    /当前画布/,
  )
  const removed = applyAction({
    input: added,
    action: {
      type: 'board.edit',
      boardId,
      actions: [{ type: 'board.item.remove', id: card.id }],
    },
  })
  assert.equal(removed.boards?.[0].items.length, 0)
})

test('小尺寸历史图放置和拖动手柄都保持真实比例', () => {
  for (const source of [
    { width: 32, height: 48 },
    { width: 96, height: 32 },
  ]) {
    const ratio = source.width / source.height
    const size = imageSize(source)
    assert.equal(size.width / size.height, ratio)
    const bounds = { x: 0, y: 0, ...size }
    for (const [dx, dy] of [
      [60, 0],
      [0, 60],
    ]) {
      const resized = snapResize({
        box: bounds,
        others: [],
        width: size.width + dx,
        height: size.height + dy,
        zoom: 1,
        aspectRatio: ratio,
      })
      assert.ok(resized.width > size.width)
      assert.ok(Math.abs(resized.width / resized.height - ratio) < 1e-6)
    }
  }
})
