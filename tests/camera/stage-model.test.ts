import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'

import { naiV5Service } from '@/main/module/generation'
import { projectArchiveSource, readProjectArchive } from '@/main/module/project'
import { sceneService } from '@/main/module/canvas'
import { applyAction } from '@/shared/actions'
import { allBoardItems, naiV5RecipeSchema, resolveBlocking } from '@/shared/board/element'
import { cameraComposition } from '@/shared/camera/camera-composition'
import { renderStudio, studioLabels } from '@/shared/camera/camera-render'
import {
  cameraSetup,
  cameraView,
  initialLens,
  toggleFixedLens,
  type CameraScene,
} from '@/shared/camera/camera-stage'
import { createProject, actionSchema } from '@/shared/model'
import { importStageGlb } from '@/shared/stage/stage-glb'
import {
  bindStage,
  packStage,
  placeStage,
  resolvedModel,
  stageSurface,
  unpackStage,
} from '@/shared/stage/stage-model'
import { sectionHeight, stageFootprint, stageShots, stageStart } from '@/shared/stage/stage-shots'

// 带步长的三角形实例挂在已平移的父节点下。第二个场景特意排除在默认导出之外。
const triangle = (overrides: Record<string, unknown> = {}) => {
  const bin = Buffer.alloc(52)
  ;[0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0].forEach((n, i) => bin.writeFloatLE(n, i * 4))
  bin.set([0, 1, 2], 48)
  const json = Buffer.from(
    JSON.stringify({
      asset: { version: '2.0' },
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteLength: 48, byteStride: 16 },
        { buffer: 0, byteOffset: 48, byteLength: 3 },
      ],
      accessors: [
        { bufferView: 0, type: 'VEC3', componentType: 5126, count: 3 },
        { bufferView: 1, type: 'SCALAR', componentType: 5121, count: 3 },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      nodes: [
        { translation: [2, 0, -1], children: [1, 2] },
        { mesh: 0, scale: [2, 1, 1] },
        { mesh: 0, rotation: [0, 1, 0, 0] },
        { mesh: 0 },
      ],
      scenes: [{ nodes: [0] }, { nodes: [3] }],
      ...overrides,
    }),
  )
  const len = Math.ceil(json.length / 4) * 4
  const buffer = new ArrayBuffer(28 + len + bin.length)
  const words = new DataView(buffer)
  ;[0x46546c67, 2, buffer.byteLength, len, 0x4e4f534a].forEach((n, i) =>
    words.setUint32(i * 4, n, true),
  )
  new Uint8Array(buffer, 20, len).fill(32).set(json)
  words.setUint32(20 + len, bin.length, true)
  words.setUint32(24 + len, 0x004e4942, true)
  new Uint8Array(buffer, 28 + len).set(bin)
  return buffer
}

test('静态 GLB 展平默认场景、嵌套变换和同网格实例，仅按几何去重', () => {
  const model = importStageGlb(triangle(), '街角.glb')
  assert.equal(model.name, '街角')
  assert.equal(importStageGlb(triangle(), '副本.glb').id, model.id)
  const mesh = unpackStage(model)
  assert.deepEqual(
    [...mesh.positions],
    [2, 0, -1, 4, 0, -1, 2, 1, -1, 2, 0, -1, 1, 0, -1, 2, 1, -1],
  )
  assert.deepEqual([...mesh.indices], [0, 1, 2, 3, 4, 5])
  assert.throws(() => unpackStage({ ...model, geometry: model.geometry.slice(4) }), /校验/)
})

test('拒绝外部缓冲、压缩网格、循环层级、截断数据和越界三角形', () => {
  const read = (buffer: ArrayBuffer) => importStageGlb(buffer, 'bad.glb')
  assert.throws(() => read(triangle({ buffers: [{ uri: 'external.bin', byteLength: 52 }] })), /GLB/)
  assert.throws(() => read(triangle({ extensionsRequired: ['EXT_meshopt_compression'] })), /无压缩/)
  assert.throws(() => read(triangle({ nodes: [{ children: [0] }] })), /GLB/)
  assert.throws(() => read(triangle().slice(0, -1)), /GLB/)
  const bad = triangle()
  new Uint8Array(bad)[bad.byteLength - 2] = 12
  assert.throws(() => read(bad), /GLB/)
})

const model = packStage(
  '墙体原稿.glb',
  [-1, 0, 1, 1, 0, 1, 1, 2.4, 1, -1, 2.4, 1],
  [0, 1, 2, 0, 2, 3],
)
const wall = (): CameraScene => {
  return bindStage(
    {
      ...cameraSetup('single'),
      stage: { ...placeStage(model), span: 10 },
      lens: { ...initialLens(), fixed: { x: 0, y: 1.2, z: 6 }, focalMm: 26 },
    },
    { stageModels: [model] },
  )
}
test('同一几何参与投影、遮挡和预览，移动人物不影响固定机位，空镜隐藏人物', () => {
  const scene = wall()
  const hidden = cameraComposition(scene)
  assert.equal(hidden.visible.length, 0)
  assert.deepEqual(hidden.roles[0].occludedBy, { modelId: model.id })
  const frame = renderStudio(scene, 320)
  assert.ok(frame.surfaces.includes(stageSurface))
  assert.equal(frame.surfaces.includes(1), false)
  assert.deepEqual(
    studioLabels(scene, frame, () => 3),
    [],
  )
  const moved = wall()
  moved.actors[0].x = 0.73
  moved.camera = 'top'
  assert.deepEqual(cameraView(moved).eye, cameraView(scene).eye)
  assert.deepEqual(cameraView(moved).project([0.6, 1, 1]), cameraView(scene).project([0.6, 1, 1]))
  assert.equal(cameraComposition(moved).visible.length, 1)
  const picture = renderStudio(moved, 320)
  assert.ok(picture.surfaces.includes(1))
  moved.lens.backgroundOnly = true
  const clean = renderStudio(moved, 320)
  assert.deepEqual(clean.surfaces, frame.surfaces)
  const shot = cameraComposition(moved)
  assert.match(shot.instruction, /no people/)
  assert.doesNotMatch(shot.description, /角色 1|墙体原稿/)
})
test('站位图上的取景截面与实际透视投影一致，支持偏移、倾斜、顶拍和场外机位', () => {
  for (const pitch of [0, 35, 90]) {
    const scene = wall()
    const z = pitch === 90 ? 0 : 6
    scene.lens = {
      ...scene.lens,
      pitch,
      roll: 13,
      panX: -0.17,
      panY: 0.08,
      yaw: 21,
      fixed: { x: -1, y: 3, z },
    }
    const footprint = stageFootprint(scene)!
    assert.equal(footprint.outside, z === 6)
    const view = cameraView(scene)
    const { points } = footprint
    assert.ok(points.length >= 3)
    for (let i = 1; i < 20; i++) {
      for (let j = 1; j < 20; j++) {
        const x = i / 20
        const y = j / 20
        const projected = view.project([(x - 0.5) * 10, sectionHeight, (y - 0.5) * 10])
        const isInFrame =
          !!projected &&
          projected.x >= 0 &&
          projected.x <= 1 &&
          projected.y >= 0 &&
          projected.y <= 1
        const isInPolygon = points.every(([u, v], index) => {
          const [s, t] = points[(index + 1) % points.length]
          return (s - u) * (y - v) - (t - v) * (x - u) >= -1e-9
        })
        assert.equal(isInPolygon, isInFrame)
      }
    }
  }
})

test('锁定采用绝对方位，解除锁定后站位方向仍正确', () => {
  const scene: CameraScene = {
    ...cameraSetup('parallel'),
    camera: 'right',
    lens: { ...initialLens(), yaw: 8 },
  }
  const locked = { ...scene, lens: toggleFixedLens(scene) }
  assert.deepEqual(cameraView(scene).eye, cameraView(locked).eye)
  assert.equal(cameraView(scene).yaw, cameraView(locked).yaw)
  const changed = sceneService.adjustLens(locked, { lens: { fixed: null } })
  assert.equal(changed.fixed, undefined)
  assert.equal(changed.yaw, 8)
})

test('跨画布复用后机位和站位独立，删除来源后固定镜头，归档仅保留一份模型', async (t) => {
  let project = createProject('灰模试拍')
  const apply = (a: unknown) => {
    project = applyAction({ input: project, action: actionSchema.parse(a) })
  }
  apply({ type: 'board.scene.add', model })
  assert.throws(() => apply({ type: 'board.scene.add', model }), /已经/)
  const original = wall()
  const one = randomUUID()
  const camera = randomUUID()
  const two = randomUUID()
  const other = randomUUID()
  const otherCamera = randomUUID()
  const box = { x: 0, y: 0, z: 0, width: 380, height: 380 }
  const { layout, lens } = stageStart(model, original)
  apply({ type: 'board.item.add', item: { ...box, id: one, kind: 'blocking', layout } })
  apply({
    type: 'board.item.add',
    item: {
      ...box,
      id: camera,
      kind: 'camera',
      setup: 'single',
      lens,
      blocking: { sourceCardId: one },
    },
  })
  apply({ type: 'board.add', id: two, name: '第二页' })
  const take = stageStart(model, stageShots(project)[0].scene)
  take.layout.actors[0].x = 0.73
  apply({
    type: 'board.item.add',
    boardId: two,
    item: { ...box, id: other, kind: 'blocking', layout: take.layout },
  })
  apply({
    type: 'board.item.add',
    boardId: two,
    item: {
      ...box,
      id: otherCamera,
      kind: 'camera',
      setup: 'single',
      lens: take.lens,
      blocking: { sourceCardId: other },
    },
  })
  const shots = stageShots(project)
  assert.equal(shots.length, 2)
  assert.deepEqual(shots[0].scene.lens, shots[1].scene.lens)
  assert.equal(shots[0].scene.actors[0].x, 0.5)
  assert.equal(shots[1].scene.actors[0].x, 0.73)
  apply({ type: 'board.item.remove', id: one })
  apply({ type: 'board.remove', boardId: two })
  const fixed = allBoardItems(project)[0]
  assert.ok(fixed.kind === 'camera' && fixed.blocking && 'snapshot' in fixed.blocking)
  assert.throws(() => apply({ type: 'board.scene.remove', modelId: model.id }), /引用/)
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-stage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, '试拍.chiyo')
  projectArchiveSource(project, dir).writeTo(path)
  const reopened = readProjectArchive(path).project
  assert.equal(JSON.stringify(reopened).split(model.geometry).length, 2)
  const resolved = resolveBlocking(reopened, { sourceCardId: camera })
  assert.equal(resolved?.[resolvedModel]?.id, model.id)
  assert.ok(resolved?.lens)
  assert.deepEqual(
    renderStudio({ ...resolved, lens: resolved.lens }, 240).pixels,
    renderStudio(original, 240).pixels,
  )
  apply({ type: 'board.item.remove', id: camera })
  apply({ type: 'board.scene.remove', modelId: model.id })
  assert.equal(project.stageModels?.length, 0)
})

test('V5 默认不附灰模底图，显式启用后等比适配，拒绝错幅或替换原底图', async () => {
  const scene = wall()
  const options = { strength: 0.64 }
  const sources = { references: [] }
  const recipe = naiV5RecipeSchema.parse({ width: 1344, height: 768 })
  const normal = await naiV5Service.preparePayload({ recipe, sources, blocking: scene })
  assert.equal(normal.action, 'generate')
  assert.equal(normal.parameters.image, undefined)
  const guided = await naiV5Service.preparePayload({
    recipe,
    sources,
    blocking: scene,
    sceneGuide: options,
  })
  assert.equal(guided.action, 'img2img')
  assert.equal(guided.parameters.strength, options.strength)
  const meta = await sharp(Buffer.from(guided.parameters.image!, 'base64')).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1344, 768])
  await assert.rejects(
    naiV5Service.preparePayload({
      recipe: { ...recipe, width: 768, height: 1344 },
      sources,
      blocking: scene,
      sceneGuide: options,
    }),
    /画幅/,
  )
  await assert.rejects(
    naiV5Service.preparePayload({
      recipe,
      sources: { ...sources, base: { path: Buffer.alloc(0) } },
      blocking: scene,
      sceneGuide: options,
    }),
    /底图/,
  )
  await assert.rejects(
    naiV5Service.preparePayload({ recipe, sources, blocking: undefined, sceneGuide: options }),
    /连接/,
  )
})
