import assert from 'node:assert/strict'
import { test } from 'node:test'

import { naiV5Service } from '@/main/module/generation'
import { naiV5RecipeSchema } from '@/shared/board/element'
import {
  blockingDescription,
  blockingLayoutSchema,
  blockingLinkSchema,
  blockingPositions,
  blockingSubjects,
  changeActor,
  initialBlocking,
  newActor,
  type BlockingLayout,
} from '@/shared/blocking/scene-blocking'
import {
  changeObstacle,
  drawObstacle,
  footprintContains,
  handles,
  maxObstacles,
  moveObstacle,
  obstacleLetter,
  obstaclePrompt,
  projectObstacles,
  removeObstacle,
  resizeObstacle,
  sightIntersection,
  type BlockingObstacle,
} from '@/shared/blocking/scene-obstacles'

const counter: BlockingObstacle = {
  id: 1,
  name: '售票台',
  kind: 'counter',
  heightCm: 105,
  x: 0.58,
  y: 0.46,
  width: 0.3,
  height: 0.18,
}
const wall: BlockingObstacle = {
  id: 2,
  name: '隔墙',
  kind: 'wall',
  heightCm: 230,
  x: 0.47,
  y: 0.2,
  width: 0.06,
  height: 0.6,
}
const scene = (...obstacles: BlockingObstacle[]): BlockingLayout => {
  return { ...initialBlocking(), obstacles }
}

test('旧站位图保持原结构，矩形及自定高度可固定为独立快照', () => {
  const original = initialBlocking()
  assert.deepEqual(blockingLayoutSchema.parse(original), original)
  assert.equal(obstaclePrompt(original), '')
  assert.equal(blockingDescription(original), blockingDescription(scene()))
  const layout = scene(counter, wall)
  const saved = blockingLinkSchema.parse({ snapshot: layout })
  assert.deepEqual(saved, { snapshot: layout })
  assert.ok('snapshot' in saved)
  assert.notEqual(saved.snapshot.obstacles?.[0], counter)
  assert.deepEqual(removeObstacle(removeObstacle(layout, 1), 2), original)
  for (const patch of [
    { id: 0 },
    { id: 27 },
    { name: ' ' },
    { name: 'x'.repeat(41) },
    { kind: 'window' },
    { width: 0.01 },
    { height: 0 },
    { x: -0.1 },
    { x: 0.71 },
    { y: 0.83 },
    { heightCm: 0 },
    { heightCm: 400.1 },
    { heightCm: 15.5 },
  ]) {
    assert.equal(
      blockingLayoutSchema.safeParse({ ...original, obstacles: [{ ...counter, ...patch }] })
        .success,
      false,
    )
  }
  assert.equal(blockingLayoutSchema.safeParse(scene(counter, counter)).success, false)
})

test('矩形可以反向画，过小不创建，编号可回收，最多 A 至 Z', () => {
  const a = { x: 0.88, y: 0.46 }
  const b = { x: 0.58, y: 0.64 }
  const before = [wall]
  const drawn = drawObstacle(before, a, b)
  assert.deepEqual(drawn, { ...counter, name: '柜台' })
  assert.deepEqual(drawObstacle(before, b, a), drawn)
  assert.equal(drawObstacle(before, a, a), undefined)
  assert.equal(drawObstacle(before, a, { x: 0.87, y: 0 }), undefined)
  assert.deepEqual(before, [wall])
  const items = Array.from({ length: maxObstacles }, (_, i) => ({ ...counter, id: i + 1 }))
  assert.equal(drawObstacle(items, a, b), undefined)
  assert.equal(obstacleLetter(maxObstacles), 'Z')
  assert.equal(
    drawObstacle(
      items.filter((o) => o.id !== 5),
      a,
      b,
    )?.id,
    5,
  )
})

test('平移与缩放保持边界，拖过对角也保留最小尺寸，导入小数坐标可继续编辑', () => {
  assert.deepEqual(moveObstacle(counter, -0.3, 1), { ...counter, x: 0, y: 0.82 })
  assert.deepEqual(resizeObstacle(counter, 'nw', { x: 0.2, y: 0.1 }), {
    ...counter,
    x: 0.2,
    y: 0.1,
    width: 0.68,
    height: 0.54,
  })
  assert.deepEqual(resizeObstacle(counter, 'se', { x: 0.1, y: 0.1 }), {
    ...counter,
    width: 0.02,
    height: 0.02,
  })
  assert.deepEqual(resizeObstacle(counter, 'ne', { x: 1, y: 0.54 }), {
    ...counter,
    y: 0.54,
    width: 0.42,
    height: 0.1,
  })
  assert.deepEqual(resizeObstacle(counter, 'sw', { x: 0.69, y: 1 }), {
    ...counter,
    x: 0.69,
    width: 0.19,
    height: 0.54,
  })
  const input = { ...counter, x: 0.333, y: 0.225, width: 0.333, height: 0.215 }
  for (const point of [
    { x: 0, y: 0 },
    { x: 1.5, y: 1.5 },
    { x: 0.67, y: 0.43 },
  ]) {
    for (const grip of handles) {
      const changed = resizeObstacle(input, grip, point)
      blockingLayoutSchema.parse(scene(changed))
      blockingLayoutSchema.parse(scene(moveObstacle(changed, point.x, point.y)))
    }
  }
  const layout = scene(counter, wall)
  assert.deepEqual(
    changeObstacle(layout, { ...wall, name: '砖墙' }),
    scene(counter, { ...wall, name: '砖墙' }),
  )
  assert.equal(layout.obstacles?.[1].name, '隔墙')
})

test('机位旋转同时换算矩形横向范围和占地纵深，不会移动原物件', () => {
  const layout = scene(counter)
  for (const [camera, left, right, far, near] of [
    ['bottom', 0.58, 0.88, 0.46, 0.64],
    ['top', 0.12, 0.42, 0.36, 0.54],
    ['left', 0.46, 0.64, 0.12, 0.42],
    ['right', 0.36, 0.54, 0.58, 0.88],
  ] as const) {
    const [obj] = projectObstacles({ ...layout, camera })
    assert.deepEqual([obj.left, obj.right, obj.far, obj.near], [left, right, far, near])
    assert.ok(obj.top <= obj.frontTop && obj.frontTop < obj.bottom)
  }
  assert.deepEqual(layout, scene(counter))
})

test('柜台挡住下半身，换成墙可完全挡住，反打或移开后恢复可见', () => {
  const layout = scene(counter)
  const [a, b] = blockingPositions(layout)
  assert.equal(a.covers.length, 0)
  assert.equal(b.covers[0].part, '下半身')
  assert.match(
    blockingDescription(layout),
    /售票台（高 105 厘米，横向 58%–88%，纵深 46%–64%）在镜头中挡住角色 2的下半身/,
  )
  const tall = scene({ ...counter, kind: 'wall', heightCm: 230 })
  assert.equal(blockingPositions(tall)[1].covers[0].hidden, true)
  assert.equal(blockingPositions({ ...tall, camera: 'top' })[1].covers.length, 0)
  assert.equal(blockingPositions({ ...tall, camera: 'left' })[1].covers.length, 0)
  const first = changeActor(tall, 2, { x: 0.58 })
  assert.equal(blockingPositions(first)[1].covers[0].part, '右侧身体')
  const close = changeActor(layout, 2, { y: 0.64 })
  assert.equal(blockingPositions(close)[1].covers.length, 0)
  const inside = changeActor(layout, 2, { y: 0.5 })
  assert.equal(blockingPositions(inside)[1].inside?.id, 1)
  assert.equal(footprintContains(counter, { x: 0.58, y: 0.5 }), false)
  const empty = newActor(layout.actors, [{ ...counter, x: 0, y: 0, width: 0.7, height: 1 }])
  assert.ok(empty && empty.x > 0.7)
})

test('墙与相向人物连线相交才提示视线阻断，低台、擦边、落点重叠不误判', () => {
  const layout = scene(wall)
  const [a, b] = layout.actors
  const hit = sightIntersection(wall, a, b)
  assert.ok(hit)
  assert.ok(Math.abs(hit.x - 0.5) < 1e-8)
  assert.ok(Math.abs(hit.y - 0.5) < 1e-8)
  assert.equal(sightIntersection({ ...wall, heightCm: 144 }, a, b), undefined)
  assert.equal(sightIntersection(wall, { x: 0.47, y: 0 }, { x: 0.47, y: 1 }), undefined)
  assert.equal(sightIntersection(wall, { x: 0.5, y: 0.4 }, b), undefined)
  assert.equal(sightIntersection(wall, { x: 0.27, y: 0.4 }, { x: 0.67, y: 0 }), undefined)
  assert.equal(blockingPositions({ ...layout, camera: 'right' })[0].blocked?.item.id, wall.id)
  assert.match(blockingDescription(layout), /视线被隔墙挡住/)
  assert.match(
    blockingSubjects({ subjects: [] }, layout)[0].action ?? '',
    /line of sight blocked by the wall/,
  )
})

test('V5 写入场景和遮挡提示，标定身高不强求全身，保留原配方、负向词和对白', async () => {
  const recipe = naiV5RecipeSchema.parse({
    prompt: 'station',
    plane: { horizon: 0.34, eyeCm: 145 },
    subjects: [
      { prompt: 'woman' },
      {
        prompt: 'man, Text: hello',
        negative: 'cap',
        center: [0.2, 0.4],
        footing: { heightCm: 172, footY: 0.75 },
      },
    ],
  })
  const before = structuredClone(recipe)
  const result = await naiV5Service.preparePayload({
    recipe,
    sources: { references: [] },
    blocking: scene(counter),
  })
  const { v4_prompt: positive, v4_negative_prompt: negative } = result.parameters
  assert.match(
    positive.caption.base_caption,
    /售票台 \(counter\) on the right, midground, 105 cm tall[\s\S]*station/,
  )
  assert.doesNotMatch(positive.caption.char_captions[0].char_caption, /obscured/)
  const other = positive.caption.char_captions[1]
  assert.match(other.char_caption, /lower body obscured by the counter, 172 cm tall, Text: hello$/)
  assert.doesNotMatch(other.char_caption, /full figure/)
  assert.equal(other.centers[0].x, 0.72)
  assert.equal(negative.caption.char_captions[1].char_caption, 'cap')
  const unobstructed = await naiV5Service.preparePayload({
    recipe,
    sources: { references: [] },
    blocking: initialBlocking(),
  })
  assert.match(
    unobstructed.parameters.v4_prompt.caption.char_captions[1].char_caption,
    /full figure/,
  )
  assert.deepEqual(recipe, before)
})
