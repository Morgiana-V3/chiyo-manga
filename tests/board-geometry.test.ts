import { randomUUID } from 'node:crypto'
import { applyAction } from '../src/shared/actions'
import { createProject } from '../src/shared/model'
import { naiV5RecipeSchema, type BoardItem, type NaiV5Card } from '../src/shared/board'
import { defaultReference, outputAsset, referenceSource } from '../src/renderer/src/board/nai-v5'
import { wireTarget } from '../src/renderer/src/board/wire-target'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  guideCoordinates,
  imageSize,
  referenceWireRoute,
  snapMove,
  snapResize,
} from '../src/renderer/src/board/geometry'

test('move and resize guides stay orthogonal in world coordinates at every zoom', () => {
  const moving = { x: -110, y: -240, width: 100, height: 150 }
  const target = { ...moving, x: 40, y: 30 }
  for (const zoom of [0.2, 1, 4]) {
    const move = snapMove([moving], [target], 149, 271, zoom)
    const resize = snapResize(moving, [target], 151, 269, zoom)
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
function node(): NaiV5Card {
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
  assert.equal(referenceSource([source, crop, result], target, style)?.id, result.id)
  assert.equal(referenceSource([source, crop, result], target, { ...style, viewId })?.id, crop.id)
  assert.equal(referenceSource([source, result], target, style, source.id)?.id, source.id)
  assert.equal(
    referenceSource([source, result], target, { ...style, sourceCardId: result.id }, source.id)?.id,
    result.id,
  )
  assert.equal(referenceSource([source], target, { ...style, sourceCardId: result.id }), undefined)
  result.displayedAssetId = result.runAssetIds[0]
  assert.equal(outputAsset(result), result.runAssetIds[0])
  assert.equal(referenceSource([result, target], target, style), undefined)
})

test('both port directions accept the same reference and explain unavailable destinations', () => {
  const source = { ...node(), runAssetIds: [randomUUID()] }
  const target = node()
  assert.deepEqual(wireTarget(source, target, 'output'), wireTarget(target, source, 'input'))
  assert.equal(wireTarget(source, target, 'output')?.target.id, target.id)
  assert.equal(wireTarget(source, source, 'output'), undefined)
  assert.equal(wireTarget(target, source, 'output'), undefined)
  target.recipe.references.push({
    ...defaultReference({ id: source.runAssetIds[0], kind: 'character' }),
    sourceCardId: source.id,
  })
  assert.equal(wireTarget(target, source, 'input')?.issue, '已连接')
  target.status = 'running'
  assert.equal(wireTarget(source, target, 'output')?.issue, '节点正在生图')
})

test('backward wires run outside card bounds and parallel wires retain both socket positions', () => {
  const left = { ...bounds, x: 0 }
  const right = { ...bounds, x: 350 }
  const reverse = referenceWireRoute(right, left)
  assert.ok(reverse.y > left.y + left.height)
  for (const [source, target] of [
    [left, right],
    [right, left],
  ]) {
    const upper = referenceWireRoute(source, target, -15)
    const lower = referenceWireRoute(source, target, 15)
    assert.ok(lower.y > upper.y)
    for (const { path } of [upper, lower]) {
      assert.ok(path.startsWith(`M ${source.x + source.width} 160 `))
      assert.ok(path.endsWith(`${target.x} 160`))
    }
  }
})

test('V5 batch edits respect board ownership for add, update and removal', () => {
  const card = node()
  const boardId = randomUUID()
  const project = applyAction(createProject(), { type: 'board.add', id: boardId, name: '副画布' })
  const added = applyAction(project, {
    type: 'board.edit',
    boardId,
    actions: [
      { type: 'board.item.add', item: card },
      { type: 'board.item.update', id: card.id, patch: { title: '新配方' } },
    ],
  })
  assert.equal(added.boards?.[0].items[0].title, '新配方')
  assert.throws(
    () =>
      applyAction(added, {
        type: 'board.edit',
        actions: [{ type: 'board.item.remove', id: card.id }],
      }),
    /当前画布/,
  )
  const removed = applyAction(added, {
    type: 'board.edit',
    boardId,
    actions: [{ type: 'board.item.remove', id: card.id }],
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
      const resized = snapResize(bounds, [], size.width + dx, size.height + dy, 1, ratio)
      assert.ok(resized.width > size.width)
      assert.ok(Math.abs(resized.width / resized.height - ratio) < 1e-6)
    }
  }
})
