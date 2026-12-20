/** 定义三维模型的存档结构与容量限制，处理镜头引用的模型数据和空间变换。 */
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { z } from 'zod'

import type { Vec3 } from '@/shared/schema/camera'
import { UserIssue } from '@/shared/outcome'

// 每个工程只保留一份静态三角网格。重新打开镜头无需原始模型路径、图片、可执行扩展或对象树。
export const maxStageVertices = 100_000
export const maxStageTriangles = 50_000
const maxPacked = 4 * Math.ceil((4 + 12 * (maxStageVertices + maxStageTriangles)) / 3)
const key = z.string().regex(/^[0-9a-f]{64}$/)
export const stageModelSchema = z.strictObject({
  /** 静态网格的内容摘要，相同网格共用一份数据。 */
  id: key,
  /** 工程中的场景模型名称。 */
  name: z.string().trim().min(1).max(120),
  /** 以 Base64 保存的顶点和三角形索引数据。 */
  geometry: z.string().min(1).max(maxPacked),
})
export type StageModel = z.infer<typeof stageModelSchema>

const offset = z.number().min(-10000).max(10000)
export const stagePlacementSchema = z.strictObject({
  /** 工程中引用的场景模型摘要。 */
  modelId: key,
  /** 布景的横向平移，单位为米。 */
  x: offset,
  /** 布景的垂直平移，单位为米。 */
  y: offset,
  /** 布景的纵深平移，单位为米。 */
  z: offset,
  /** 布景绕竖轴旋转的角度，单位为度。 */
  yaw: z.number().min(-180).max(180),
  /** 布景的等比缩放倍数。 */
  scale: z.number().min(0.0001).max(1000),
  /** 平面站位图对应的实际跨度，单位为米。 */
  span: z.number().min(2).max(200),
})
export type StagePlacement = z.infer<typeof stagePlacementSchema>
export const stageSurface = -30000

// 符号属性能随编辑中的对象展开保留。快照、跨进程通信和工程清单只记录放置位置与内容摘要。
export const resolvedModel = Symbol('resolvedModel')
export type StageSource = {
  /** 镜头绑定的场景位置和比例，无场景时省略。 */
  stage?: StagePlacement
  /** 在内存中解析得到的实际模型，尚未绑定时为空。 */
  [resolvedModel]?: StageModel
}

/**
 * 为镜头解析工程中的场景模型，未放置场景时保留原数据。
 * @example const scene = bindStage(layout, project)
 */
export const bindStage = <T extends StageSource>(
  scene: T,
  project: { stageModels?: StageModel[] },
): T => {
  if (!scene.stage) return scene
  const model = project.stageModels?.find((m) => m.id === scene.stage!.modelId)
  if (!model) {
    throw new UserIssue('站位图引用的 3D 场景已不存在')
  }
  return { ...scene, [resolvedModel]: model }
}

/**
 * 比较两组场景放置设置是否相同。
 * @example sameStage(a, b)
 */
export const sameStage = (a: StageSource, b: StageSource) => {
  const before = a.stage
  const after = b.stage
  if (!before || !after) return before === after
  return (
    before.modelId === after.modelId &&
    before.x === after.x &&
    before.y === after.y &&
    before.z === after.z &&
    before.scale === after.scale &&
    before.yaw === after.yaw &&
    before.span === after.span
  )
}

/**
 * 将三维顶点和三角面索引编码为可存入工程的灰模。
 * @example packStage(name, points, indices)
 */
export const packStage = (name: string, points: number[], indices: number[]): StageModel => {
  // 先写 32 位浮点 XYZ 坐标，再写 32 位无符号三角形索引，均为小端序。
  const bytes = new Uint8Array(4 + 4 * (points.length + indices.length))
  const view = new DataView(bytes.buffer)
  view.setUint32(0, points.length / 3, true)
  points.forEach((v, i) => view.setFloat32(4 + 4 * i, v, true))
  indices.forEach((v, i) => view.setUint32(4 + 4 * (points.length + i), v, true))
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  const model = stageModelSchema.parse({
    id: bytesToHex(sha256(bytes)),
    name:
      name
        .replace(/\.glb$/i, '')
        .trim()
        .slice(0, 120) || '未命名场景',
    geometry: btoa(text),
  })
  unpackStage(model)
  return model
}

type Geometry = { positions: Float32Array; indices: Uint32Array; min: Vec3; max: Vec3 }
const cache = new Map<string, { data: string; mesh: Geometry }>()

/**
 * 解码并缓存灰模几何数据，模型内容改变时重新计算。
 * @example unpackStage(model)
 */
export const unpackStage = (model: StageModel): Geometry => {
  const hit = cache.get(model.id)
  if (hit && hit.data === model.geometry) return hit.mesh
  const broken = new UserIssue('3D 场景几何数据无效或校验失败', 'INVALID_INPUT')
  if (model.geometry.length > maxPacked) {
    throw broken
  }
  let text: string
  try {
    text = atob(model.geometry)
  } catch {
    throw broken
  }
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = text.charCodeAt(i)
  }
  if (bytes.length < 52 || bytesToHex(sha256(bytes)) !== model.id) {
    throw broken
  }
  const view = new DataView(bytes.buffer)
  const count = view.getUint32(0, true)
  const triangles = (bytes.length - 4 - 12 * count) / 12
  if (
    count < 3 ||
    count > maxStageVertices ||
    !Number.isInteger(triangles) ||
    triangles < 1 ||
    triangles > maxStageTriangles
  ) {
    throw broken
  }
  const positions = new Float32Array(count * 3)
  const indices = new Uint32Array(triangles * 3)
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    const n = view.getFloat32(4 + 4 * i, true)
    if (!Number.isFinite(n) || Math.abs(n) > 1e6) {
      throw broken
    }
    positions[i] = n
    min[i % 3] = Math.min(min[i % 3], n)
    max[i % 3] = Math.max(max[i % 3], n)
  }
  for (let i = 0; i < indices.length; i++) {
    indices[i] = view.getUint32(4 + 4 * (positions.length + i), true)
    if (indices[i] >= count) {
      throw broken
    }
  }
  const mesh = { positions, indices, min, max }
  if (cache.size >= 12) {
    cache.delete(cache.keys().next().value!)
  }
  cache.set(model.id, { data: model.geometry, mesh })
  return mesh
}

/**
 * 根据模型尺寸生成初始场景放置参数。
 * @example placeStage(model)
 */
export const placeStage = (model: StageModel): StagePlacement => {
  const { min, max } = unpackStage(model)
  const size = Math.max(max[0] - min[0], max[2] - min[2], max[1] - min[1])
  // 保留 Blender 中设定的原点和米制单位。只有整套模型远离原点时才重新居中，常见于建筑导出数据。
  const offset = (axis: number) =>
    min[axis] > 3 || max[axis] < -3 ? -(max[axis] + min[axis]) * 0.5 : 0
  const scale = size > 150 || size < 0.5 ? Math.min(1000, Math.max(0.0001, 12 / (size || 1))) : 1
  return stagePlacementSchema.parse({
    modelId: model.id,
    x: offset(0) * scale,
    y: Math.abs(min[1] * scale) > 1 ? -min[1] * scale : 0,
    z: offset(2) * scale,
    yaw: 0,
    scale,
    span: Math.max(6, Math.min(24, Math.ceil(size * scale))),
  })
}

/**
 * 将灰模换算到当前场景的坐标，没有对应模型时返回 undefined。
 * @example placedStage(source)
 */
export const placedStage = (source: StageSource) => {
  const model = source[resolvedModel]
  const stage = source.stage
  if (!model || !stage || model.id !== stage.modelId) return
  const { positions, indices } = unpackStage(model)
  const angle = (stage.yaw * Math.PI) / 180
  const cos = Math.cos(angle) * stage.scale
  const sin = Math.sin(angle) * stage.scale
  const points: Vec3[] = []
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const z = positions[i + 2]
    points.push([
      x * cos - z * sin + stage.x,
      positions[i + 1] * stage.scale + stage.y,
      x * sin + z * cos + stage.z,
    ])
  }
  return { points, indices }
}
