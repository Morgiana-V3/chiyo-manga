import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { naiV5Service } from '@/main/module/generation'
import { cameraInstruction } from '@/shared/camera/shot-camera'
import { wireTarget } from '@/renderer/src/service/board'
import { applyAction } from '@/shared/actions'
import {
  actionSchema,
  createProject,
  projectSchema,
  validateProject,
  type Project,
} from '@/shared/model'
import {
  boardItemSchema,
  cameraScene,
  naiV5RecipeSchema,
  resolveBlocking,
  type BlockingCard,
  type CameraCard,
} from '@/shared/board/element'
import {
  blockingDescription,
  blockingSubjects,
  initialBlocking,
} from '@/shared/blocking/scene-blocking'
import { cameraComposition } from '@/shared/camera/camera-composition'
import {
  cameraSetup,
  cameraView,
  initialLens,
  lensSchema,
  shoulderShot,
  worldPoint,
  wrapYaw,
  type CameraScene,
} from '@/shared/camera/camera-stage'
import { stageMesh } from '@/shared/camera/camera-mesh'
import { rasterCamera, visibleBounds } from '@/shared/camera/camera-raster'

const scene = (): CameraScene => {
  return { ...cameraSetup('dialogue'), lens: initialLens() }
}
const frame = { x: 10, y: 40, z: 1, width: 384, height: 264 }
const camera = (blocking?: CameraCard['blocking']): CameraCard => {
  return {
    ...frame,
    id: randomUUID(),
    kind: 'camera',
    setup: 'parallel',
    lens: initialLens(),
    blocking,
  }
}
const plan = (): BlockingCard => {
  return { ...frame, id: randomUUID(), kind: 'blocking', layout: initialBlocking() }
}
const run = (project: Project, action: unknown) => {
  return applyAction({ input: project, action: actionSchema.parse(action) })
}

test('绕人物旋转相机，改变画面方向和前后关系，不改地面坐标', () => {
  const input = scene()
  const before = structuredClone(input)
  const original = cameraComposition(input)
  const reverse = cameraComposition({ ...input, lens: { ...input.lens, yaw: 180 } })
  const [a, b] = original.roles
  const [ra, rb] = reverse.roles
  assert.ok(a.center[0] < b.center[0] && ra.center[0] > rb.center[0])
  assert.match(a.instruction, /facing screen right.*foreground.*left of the other person/)
  assert.match(ra.instruction, /facing screen left.*background.*right of the other person/)
  assert.match(reverse.description, /从左到右依次为角色 2、角色 1/)
  assert.deepEqual(input, before)
  assert.deepEqual(cameraComposition({ ...input, camera: 'top' }).roles, reverse.roles)
  assert.equal(wrapYaw(181), -179)
  assert.equal(wrapYaw(-181), 179)
})

test('俯拍、仰拍、顶拍、倾斜和不同画幅共用透视投影，机位不穿过地面', () => {
  for (const pitch of [-60, -12, 0, 35, 90]) {
    for (const ratio of ['16:9', '1:1', '9:16'] as const) {
      const layout = { ...scene(), lens: { ...initialLens(), pitch, ratio } }
      const view = cameraView(layout)
      assert.ok(view.eye[1] > 0)
      assert.ok(Math.abs(view.forward[1] + Math.sin((pitch * Math.PI) / 180)) < 1e-8)
      assert.ok(view.forward.every(Number.isFinite))
      assert.ok(view.project([0, 1, 0]))
      if (pitch === 90) {
        assert.deepEqual(view.project([0, 0, 0])?.x, view.project([0, 1.72, 0])?.x)
        assert.match(blockingDescription(layout), /顶拍 90°.*[\s\S]*朝画面右上方/)
      }
      if (pitch < 0) {
        assert.match(blockingDescription(layout), /仰拍/)
      }
    }
  }
  const layout = scene()
  const rolled = cameraView({ ...layout, lens: { ...layout.lens, roll: 25 } })
  assert.ok(rolled.project([1, 0.86, 0])!.y > rolled.project([-1, 0.86, 0])!.y)
  const moved = cameraView({ ...layout, lens: { ...layout.lens, panX: 0.23, panY: -0.12 } })
  assert.equal(moved.project([0, 0.86, 0])!.x, 0.73)
  assert.equal(moved.project([0, 0.86, 0])!.y, 0.38)
})

test('竖幅近景按实际裁切判断，不被倾斜角或画幅误判成中景', () => {
  const input = scene()
  input.lens = {
    ...initialLens(),
    scale: 'close',
    ratio: '9:16',
    yaw: 112,
    focus: 2,
    roll: 18,
    focalMm: 60,
    zoom: 1,
  }
  assert.equal(cameraComposition(input).framing, '近景')
  input.lens.scale = 'medium'
  assert.equal(cameraComposition(input).framing, '中景')
})

test('过肩正反打保持屏幕左右顺序，交换前景人物和取景主体', () => {
  const input = scene()
  for (const isReverse of [false, true]) {
    const lens = shoulderShot({ scene: input, isReversed: isReverse })!
    assert.ok(lensSchema.safeParse(lens).success)
    assert.equal(lens.focus, isReverse ? 1 : 2)
    const shot = cameraComposition({ ...input, lens })
    assert.equal(shot.framing, '过肩')
    assert.equal(shot.visible.length, 2)
    assert.ok(shot.roles[0].center[0] < shot.roles[1].center[0])
    assert.equal(shot.roles[isReverse ? 1 : 0].layer, '前景')
  }
  input.actors[1].x = input.actors[0].x
  input.actors[1].y = input.actors[0].y
  assert.equal(shoulderShot({ scene: input, isReversed: false }), undefined)
})

test('按真实遮挡区分被墙挡住、部分遮挡和画外，俯视时能看到墙后的人', () => {
  const layout: CameraScene = {
    ...cameraSetup('single'),
    lens: initialLens(),
    obstacles: [
      {
        id: 1,
        kind: 'wall',
        name: '屏风',
        x: 0.3,
        y: 0.61,
        width: 0.4,
        height: 0.06,
        heightCm: 215,
      },
    ],
  }
  const wall = cameraComposition(layout)
  assert.equal(wall.visible.length, 0)
  assert.equal(wall.roles[0].blocker, '屏风')
  assert.match(wall.description, /完全被屏风遮挡/)
  assert.deepEqual(blockingSubjects({ subjects: [{ prompt: 'actor', negative: '' }] }, layout), [])
  const top = cameraComposition({ ...layout, lens: { ...layout.lens, pitch: 90 } })
  assert.equal(top.visible.length, 1)
  assert.equal(top.visible[0].occluded, false)
  layout.obstacles![0].heightCm = 75
  const partial = cameraComposition(layout)
  assert.equal(partial.visible.length, 1)
  assert.match(partial.description, /身体部分被屏风遮挡/)
  assert.match(partial.visible[0].instruction, /partially occluded by the wall/)
  assert.ok(partial.visible[0].center[1] < 0.5)
  const outside = cameraComposition({ ...layout, lens: { ...layout.lens, panX: 0.75 } })
  assert.equal(outside.visible.length, 0)
  assert.match(outside.description, /在画外/)
})

test('预览和生成共用可见轮廓，极近裁切时不出现镜头后方的倒影', () => {
  const input = scene()
  input.lens = { ...input.lens, scale: 'close', focus: 1, yaw: -85, zoom: 1 }
  const view = cameraView(input)
  const mesh = stageMesh(input)
  const pixels = new Uint8ClampedArray(320 * 180 * 4)
  const image = rasterCamera({ mesh, view, width: 320, height: 180, pixels })
  const analysis = rasterCamera({ mesh, view, width: 320, height: 180 })
  assert.deepEqual(image.surfaces, analysis.surfaces)
  assert.deepEqual([...visibleBounds(image).keys()], [1])
  assert.equal(view.project(worldPoint(input.actors[1], 1.57)), undefined)
  assert.ok(pixels.some((value) => value !== 0))
  assert.ok(!lensSchema.safeParse({ ...input.lens, pitch: 91 }).success)
  assert.ok(!lensSchema.safeParse({ ...input.lens, zoom: 0 }).success)
  assert.ok(!lensSchema.safeParse({ ...input.lens, focalMm: Infinity }).success)
})

test('镜头只接收站位图，站位图与镜头都可接生图节点，不能循环或越权改写', () => {
  const root = plan()
  const shot = camera()
  const body = boardItemSchema.parse({
    ...frame,
    id: randomUUID(),
    kind: 'gpt-image',
    recipe: { prompt: '候车室' },
  })
  const project = createProject()
  project.board = { items: [root, shot, body] }
  assert.ok(wireTarget({ origin: root, other: shot, port: 'output' }))
  assert.ok(wireTarget({ origin: shot, other: root, port: 'input' }))
  assert.ok(wireTarget({ origin: shot, other: body, port: 'output' }))
  assert.equal(wireTarget({ origin: shot, other: camera(), port: 'output' }), undefined)
  assert.equal(wireTarget({ origin: shot, other: root, port: 'output' }), undefined)
  assert.match(
    wireTarget({ origin: root, other: { ...shot, locked: true }, port: 'output' })!.issue!,
    /解锁/,
  )
  assert.deepEqual(cameraScene(project, shot).actors, cameraSetup('parallel').actors)
  const update = (id: string, patch: object) =>
    run(project, { type: 'board.item.update', id, patch })
  assert.throws(() => update(shot.id, { blocking: { sourceCardId: shot.id } }), /站位图/)
  assert.throws(() => update(shot.id, { blocking: { snapshot: scene() } }), /不能包含/)
  assert.throws(() => update(root.id, { previous: { sourceCardId: shot.id } }), /不存在/)
  assert.throws(() => update(body.id, { lens: initialLens() }), /不支持/)
  assert.throws(() => update(shot.id, { layout: initialBlocking() }), /不支持/)
  const connected = update(shot.id, { blocking: { sourceCardId: root.id } })
  assert.deepEqual(resolveBlocking(connected, { sourceCardId: shot.id }), {
    ...root.layout,
    lens: shot.lens,
  })
  const before = structuredClone(connected)
  const restored = projectSchema.parse(JSON.parse(JSON.stringify(connected)))
  validateProject(restored)
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(before)))
})

test('同一站位可供多个镜头取景，删除站位、镜头或整张画布都保留下游快照', () => {
  const root = plan()
  const a = camera({ sourceCardId: root.id })
  const b = camera({ sourceCardId: root.id })
  b.lens.pitch = 35
  const project = createProject()
  const boardId = randomUUID()
  const target = boardItemSchema.parse({
    ...frame,
    id: randomUUID(),
    kind: 'gpt-image',
    recipe: {},
    blocking: { sourceCardId: b.id },
  })
  project.boards = [{ name: '站位和机位', id: boardId, items: [root, b] }]
  project.board = { items: [a, target] }
  const output = { sourceCardId: b.id }
  const first = resolveBlocking(project, output)
  assert.equal(first?.lens?.pitch, 35)
  assert.equal(cameraScene(project, a).lens.pitch, 0)
  const changed = run(project, {
    type: 'board.item.update',
    boardId,
    id: root.id,
    patch: { layout: cameraSetup('depth') },
  })
  const removed = run(changed, { type: 'board.remove', boardId })
  const saved = projectSchema.parse(JSON.parse(JSON.stringify(removed)))
  validateProject(saved)
  const [left, right] = saved.board!.items
  assert.ok(left.kind === 'camera' && right.kind === 'gpt-image')
  assert.deepEqual(left.blocking, { snapshot: cameraSetup('depth') })
  assert.deepEqual(right.blocking, { snapshot: { ...cameraSetup('depth'), lens: b.lens } })
  const detached = run(project, { type: 'board.item.remove', boardId, id: b.id })
  const card = detached.board!.items[1]
  assert.ok(card.kind === 'gpt-image')
  assert.deepEqual(resolveBlocking(detached, card.blocking), first)
  assert.deepEqual(cameraScene(project, a), { ...root.layout, lens: a.lens })
})

test('V5 只覆盖关联角色的构图及相机，保留动作、负向、对白和未关联角色，断开后原配方不变', async () => {
  const recipe = naiV5RecipeSchema.parse({
    prompt: 'station',
    seriesPrompt: 'black and white',
    camera: { framing: 'extreme', view: 'low', beat: 'contact', travel: 'right' },
    plane: { horizon: 0.3, eyeCm: 150 },
    subjects: [
      {
        prompt: 'scarf, Text: hello',
        negative: 'hat',
        center: [0.85, 0.77],
        footing: { heightCm: 172, footY: 0.91 },
      },
      { prompt: 'coat', negative: 'tie', center: [0.12, 0.8] },
      { prompt: 'dog', negative: 'large', center: [0.42, 0.79] },
    ],
  })
  const original = structuredClone(recipe)
  const input = scene()
  input.lens.pitch = 34
  const result = await naiV5Service.preparePayload({
    recipe,
    sources: { references: [] },
    blocking: input,
  })
  assert.match(result.input, /high angle shot.*34 degrees/)
  assert.ok(result.input.includes(cameraInstruction({ beat: 'contact', travel: 'right' })))
  assert.doesNotMatch(result.input, /extreme close-up|low angle/)
  const captions = result.parameters.v4_prompt.caption.char_captions
  const [first] = cameraComposition(input).roles
  assert.deepEqual(captions[0].centers, [{ x: first.center[0], y: first.center[1] }])
  assert.match(captions[0].char_caption, /scarf, .*Text: hello$/)
  assert.doesNotMatch(captions[0].char_caption, /standing on level ground/)
  assert.deepEqual(captions[2].centers, [{ x: 0.42, y: 0.79 }])
  assert.equal(result.parameters.v4_negative_prompt.caption.char_captions[0].char_caption, 'hat')
  input.lens = { ...initialLens(), scale: 'close', focus: 1, yaw: -85, zoom: 1 }
  const solo = await naiV5Service.preparePayload({
    recipe,
    sources: { references: [] },
    blocking: input,
  })
  assert.deepEqual(
    blockingSubjects(recipe, input).map((item) => item.slot),
    [1, 3],
  )
  assert.deepEqual(
    solo.parameters.v4_negative_prompt.caption.char_captions.map((item) => item.char_caption),
    ['hat', 'large'],
  )
  const manual = await naiV5Service.preparePayload({ recipe, sources: { references: [] } })
  assert.match(manual.input, /extreme close-up.*low angle/)
  assert.deepEqual(recipe, original)
})
