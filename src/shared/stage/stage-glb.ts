/** 读取 GLB 场景模型，核对数据范围与几何容量后转换为可保存的场景数据。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'

import { maxStageTriangles, maxStageVertices, packStage } from './stage-model'

// 只导入静态 Blender 白模。禁止访问资源地址或解码材质和纹理，内嵌资源也跳过。
export const maxGlbBytes = 64 * 1024 * 1024
const index = z.number().int().nonnegative()
const vec3 = z.tuple([z.number(), z.number(), z.number()])
const manifest = z.object({
  asset: z.object({ version: z.literal('2.0') }),
  extensionsRequired: z.array(z.string()).optional(),
  buffers: z.array(z.object({ byteLength: index, uri: z.never().optional() })).length(1),
  bufferViews: z.array(
    z.object({
      buffer: z.literal(0),
      byteOffset: index.default(0),
      byteLength: index,
      byteStride: index.optional(),
    }),
  ),
  accessors: z.array(
    z.object({
      bufferView: index.optional(),
      byteOffset: index.default(0),
      componentType: index,
      count: index,
      type: z.string(),
      sparse: z.unknown().optional(),
    }),
  ),
  meshes: z.array(
    z.object({
      primitives: z.array(
        z.object({
          attributes: z.object({ POSITION: index }),
          indices: index.optional(),
          mode: index.default(4),
          targets: z.unknown().optional(),
        }),
      ),
    }),
  ),
  nodes: z.array(
    z.object({
      children: z.array(index).optional(),
      mesh: index.optional(),
      skin: index.optional(),
      translation: vec3.optional(),
      rotation: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
      scale: vec3.optional(),
      matrix: z.array(z.number()).length(16).optional(),
      extensions: z.object({ EXT_mesh_gpu_instancing: z.unknown().optional() }).optional(),
    }),
  ),
  scenes: z.array(z.object({ nodes: z.array(index).optional() })),
  scene: index.default(0),
})
type Node = z.infer<typeof manifest>['nodes'][number]
const matrix = (node: Node) => {
  if (node.matrix) return node.matrix
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1]
  const [a, b, c] = node.scale ?? [1, 1, 1]
  return [
    a * (1 - 2 * (y * y + z * z)),
    a * 2 * (x * y + w * z),
    a * 2 * (x * z - w * y),
    0,
    b * 2 * (x * y - w * z),
    b * (1 - 2 * (x * x + z * z)),
    b * 2 * (y * z + w * x),
    0,
    c * 2 * (x * z + w * y),
    c * 2 * (y * z - w * x),
    c * (1 - 2 * (x * x + y * y)),
    0,
    ...(node.translation ?? [0, 0, 0]),
    1,
  ]
}
const multiply = (a: number[], b: number[]) => {
  return b.map((_, i) => {
    const r = i % 4
    const c = i - r
    return a[r] * b[c] + a[r + 4] * b[c + 1] + a[r + 8] * b[c + 2] + a[r + 12] * b[c + 3]
  })
}

/**
 * 校验单文件 GLB 2.0 静态三角网格并转换为工程灰模。
 * @example const model = importStageGlb(bytes, '街道灰模')
 */
export const importStageGlb = (file: ArrayBuffer, name: string) => {
  const bad = new UserIssue('无法读取 GLB，请导出包含几何数据的单个 GLB 2.0 文件')
  const unsupported = new UserIssue('请在 Blender 应用修改器，导出无压缩的静态三角面 GLB')
  const heavy = new UserIssue('灰模过于复杂，请在 Blender 精简至 5 万个三角面、10 万个顶点以内')
  if (file.byteLength > maxGlbBytes) {
    throw new UserIssue('请移除贴图，导出 64 MB 以内的 GLB 灰模')
  }
  const header = new DataView(file)
  const word = (n: number) => header.getUint32(n, true)
  if (
    file.byteLength < 32 ||
    word(0) !== 0x46546c67 ||
    word(4) !== 2 ||
    word(8) !== file.byteLength ||
    word(16) !== 0x4e4f534a
  ) {
    throw bad
  }
  const jsonSize = word(12)
  const bin = 20 + jsonSize
  if (
    jsonSize > 12 * 1024 * 1024 ||
    bin + 8 > file.byteLength ||
    word(bin + 4) !== 0x004e4942 ||
    bin + 8 + word(bin) > file.byteLength
  ) {
    throw bad
  }
  let data: z.infer<typeof manifest>
  try {
    const json = new TextDecoder().decode(new Uint8Array(file, 20, jsonSize))
    data = manifest.parse(JSON.parse(json))
  } catch {
    throw bad
  }
  if (
    data.extensionsRequired?.some((ext) =>
      [
        'KHR_draco_mesh_compression',
        'EXT_meshopt_compression',
        'KHR_meshopt_compression',
        'EXT_mesh_gpu_instancing',
      ].includes(ext),
    )
  ) {
    throw unsupported
  }
  const roots = data.scenes[data.scene]?.nodes
  const size = data.buffers[0].byteLength
  if (!roots || size > word(bin)) {
    throw bad
  }
  const bytes = new DataView(file, bin + 8, size)
  const access = ({ id, isPosition }: { id: number; isPosition: boolean }) => {
    const a = data.accessors[id]
    if (!a || a.bufferView === undefined || a.sparse) {
      throw unsupported
    }
    const view = data.bufferViews[a.bufferView]
    const type = a.componentType
    if (
      isPosition
        ? a.type !== 'VEC3' || type !== 5126
        : a.type !== 'SCALAR' || ![5121, 5123, 5125].includes(type)
    ) {
      throw unsupported
    }
    const length = isPosition ? 12 : ({ 5121: 1, 5123: 2, 5125: 4 } as Record<number, number>)[type]
    const step = view?.byteStride ?? length
    if (
      !view ||
      step < length ||
      !a.count ||
      view.byteOffset + view.byteLength > size ||
      a.byteOffset + (a.count - 1) * step + length > view.byteLength
    ) {
      throw bad
    }
    const start = view.byteOffset + a.byteOffset
    return {
      count: a.count,
      read(i: number, k = 0) {
        const offset = start + step * i + k * 4
        if (isPosition) return bytes.getFloat32(offset, true)
        if (length === 4) return bytes.getUint32(offset, true)
        return length === 2 ? bytes.getUint16(offset, true) : bytes.getUint8(offset)
      },
    }
  }
  const points: number[] = []
  const indices: number[] = []
  const visited = new Set<number>()
  const walk = (id: number, parent: number[], level: number) => {
    const node = data.nodes[id]
    if (!node || visited.has(id) || level > 128) {
      throw bad
    }
    visited.add(id)
    if (node.skin !== undefined || node.extensions?.EXT_mesh_gpu_instancing) {
      throw unsupported
    }
    const m = multiply(parent, matrix(node))
    if (node.mesh !== undefined) {
      const mesh = data.meshes[node.mesh]
      if (!mesh) {
        throw bad
      }
      for (const part of mesh.primitives) {
        if (part.mode !== 4 || part.targets) {
          throw unsupported
        }
        const positions = access({ id: part.attributes.POSITION, isPosition: true })
        const faces =
          part.indices === undefined ? undefined : access({ id: part.indices, isPosition: false })
        const n = faces?.count ?? positions.count
        const base = points.length / 3
        if (
          base + positions.count > maxStageVertices ||
          indices.length + n > maxStageTriangles * 3
        ) {
          throw heavy
        }
        if (n % 3 !== 0) {
          throw bad
        }
        for (let i = 0; i < positions.count; i++) {
          const x = positions.read(i)
          const y = positions.read(i, 1)
          const z = positions.read(i, 2)
          for (let j = 0; j < 3; j++) {
            points.push(m[j] * x + m[4 + j] * y + m[8 + j] * z + m[12 + j])
          }
        }
        for (let i = 0; i < n; i++) {
          const v = faces ? faces.read(i) : i
          if (v >= positions.count) {
            throw bad
          }
          indices.push(base + v)
        }
      }
    }
    for (const child of node.children ?? []) {
      walk(child, m, level + 1)
    }
  }
  for (const id of roots) {
    walk(id, matrix({}), 0)
  }
  if (!indices.length) {
    throw new UserIssue('GLB 默认场景中没有可用网格')
  }
  return packStage(name, points, indices)
}
