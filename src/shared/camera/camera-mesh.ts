/** 把场景模型、人物和道具转换为镜头投影所需的网格。 */
import type { BlockingActor, BlockingLayout } from '@/shared/schema/blocking'
import type { Vec3 } from '@/shared/schema/camera'
import { actorHeading, subjectColor } from '@/shared/blocking/scene-orientation'
import { placedStage, stageSurface } from '@/shared/stage/stage-model'

import { radians, stageMetres, worldPoint } from './camera-stage'

// 特写仍沿用站位图的匿名轮廓和稳定色标。正的表面编号表示人物，负值表示道具。
export type CameraMesh = {
  /** 按三维场景坐标排列的顶点。 */
  points: Vec3[]
  /** 每三个顶点下标组成一个三角面。 */
  indices: number[]
  /** 各三角面所属的场景对象编号。 */
  ids: number[]
  /** 与三角面一一对应的 RGB 整数颜色。 */
  colors: number[]
}
type Section = [y: number, width: number, depth: number, x?: number, z?: number]

const quad = ({
  mesh,
  id,
  color,
  a,
  b,
  c,
  d,
}: {
  mesh: CameraMesh
  id: number
  color: number
  a: number
  b: number
  c: number
  d: number
}) => {
  mesh.indices.push(a, b, c, a, c, d)
  mesh.ids.push(id, id)
  mesh.colors.push(color, color)
}

const silhouette = ({
  mesh,
  actor,
  heading,
  span,
  isGuides,
}: {
  mesh: CameraMesh
  actor: BlockingActor
  heading: number
  span: number
  isGuides: boolean
}) => {
  const [originX, , originZ] = worldPoint(actor, 0, span)
  const sin = Math.sin((heading - 180) * radians)
  const cos = Math.cos((heading - 180) * radians)
  const fill = parseInt(subjectColor(actor.slot - 1).slice(1), 16)
  // 连接横向椭圆截面，鼻尖和脚尖朝局部坐标的正 Z 方向。
  const shape = (sections: Section[], steps = 10, color = fill) => {
    const base = mesh.points.length
    for (const [row, [y, width, depth, x = 0, z = 0]] of sections.entries()) {
      for (let index = 0; index < steps; index++) {
        const angle = (2 * Math.PI * index) / steps
        const px = x + width * Math.sin(angle)
        const pz = z + depth * Math.cos(angle)
        mesh.points.push([originX + px * cos - pz * sin, y, originZ + px * sin + pz * cos])
        if (row > 0) {
          const start = base + (row - 1) * steps
          const here = start + index
          const next = start + ((index + 1) % steps)
          quad({ mesh, id: actor.slot, color, a: here, b: next, c: next + steps, d: here + steps })
        }
      }
    }
  }
  for (const side of [-1, 1]) {
    const ankle = side * 0.12
    shape([
      [0, 0, 0, ankle, 0.05],
      [0.005, 0.069, 0.14, ankle, 0.05],
      [0.05, 0.062, 0.13, ankle, 0.05],
      [0.105, 0.052, 0.065, ankle],
      [0.42, 0.068, 0.082, side * 0.104],
      [0.81, 0.094, 0.118, side * 0.088],
      [0.94, 0.08, 0.098, side * 0.084],
    ])
    shape([
      [0.735, 0, 0, side * 0.255, 0.044],
      [0.76, 0.036, 0.045, side * 0.255, 0.045],
      [0.855, 0.044, 0.055, side * 0.25, 0.036],
      [1.1, 0.056, 0.065, side * 0.236, -0.015],
      [1.33, 0.072, 0.085, side * 0.196],
      [1.39, 0.056, 0.074, side * 0.17],
      [1.414, 0, 0, side * 0.157],
    ])
    const eye = 0.041 * side
    shape(
      [
        [1.565, 0, 0, eye, 0.11],
        [1.58, 0.014, 0.01, eye, 0.11],
        [1.595, 0, 0, eye, 0.11],
      ],
      8,
      0x252730,
    )
  }
  shape(
    [
      [0.768, 0, 0],
      [0.82, 0.166, 0.117],
      [0.934, 0.175, 0.118],
      [1.077, 0.15, 0.107],
      [1.32, 0.212, 0.137],
      [1.38, 0.206, 0.117],
      [1.43, 0.064, 0.07],
      [1.55, 0.056, 0.062],
    ],
    16,
  )
  const head: Section[] = []
  for (let ring = 0; ring <= 10; ring++) {
    const angle = (ring / 10 - 0.5) * Math.PI
    const radius = Math.cos(angle)
    head.push([1.58 + 0.14 * Math.sin(angle), 0.113 * radius, 0.117 * radius])
  }
  shape(head, 20)
  if (isGuides) {
    // 头部前半面投影两条结构线。背面和被其他人物挡住的部分由深度缓冲遮去。
    for (const isVertical of [false, true]) {
      for (let i = 0; i <= 32; i++) {
        const angle = (i / 32 - 0.5) * Math.PI
        for (const offset of [-0.012, 0.012]) {
          const longitude = isVertical ? offset : angle
          const latitude = isVertical ? angle : offset
          const px = 0.114 * Math.sin(longitude) * Math.cos(latitude)
          const pz = 0.118 * Math.cos(longitude) * Math.cos(latitude)
          mesh.points.push([
            originX + px * cos - pz * sin,
            1.58 + 0.141 * Math.sin(latitude),
            originZ + px * sin + pz * cos,
          ])
        }
        if (i > 0) {
          const end = mesh.points.length
          quad({
            mesh,
            id: actor.slot,
            color: 0x645e70,
            a: end - 4,
            b: end - 3,
            c: end - 1,
            d: end - 2,
          })
        }
      }
    }
  }
  shape(
    [
      [1.54, 0, 0, 0, 0.106],
      [1.554, 0.022, isGuides ? 0.019 : 0.041, 0, 0.112],
      [1.6, 0, 0, 0, 0.108],
    ],
    8,
  )
}

const box = ({ mesh, id, from, to }: { mesh: CameraMesh; id: number; from: Vec3; to: Vec3 }) => {
  for (const axis of [0, 1, 2]) {
    const a = (axis + 1) % 3
    const b = (axis + 2) % 3
    for (const side of [-1, 1]) {
      const start = mesh.points.length
      for (const [x, y] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const position: Vec3 = [...from]
        position[axis] = side > 0 ? to[axis] : from[axis]
        position[a] = x ? to[a] : from[a]
        position[b] = y ? to[b] : from[b]
        mesh.points.push(position)
      }
      const color = [0x896640, 0xbe9666, 0x775937][axis]
      quad({ mesh, id: -id, color, a: start, b: start + 1, c: start + 2, d: start + 3 })
    }
  }
}

const scenery = (mesh: CameraMesh, layout: BlockingLayout) => {
  const set = placedStage(layout)
  if (!set) return
  const { points, indices } = set
  const start = mesh.points.length
  for (const p of points) {
    mesh.points.push(p)
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = points[indices[i]]
    const b = points[indices[i + 1]]
    const c = points[indices[i + 2]]
    const x = b[0] - a[0]
    const y = b[1] - a[1]
    const z = b[2] - a[2]
    const u = c[0] - a[0]
    const v = c[1] - a[1]
    const w = c[2] - a[2]
    const nx = y * w - z * v
    const ny = z * u - x * w
    const nz = x * v - y * u
    const magnitude = Math.hypot(nx, ny, nz)
    if (!magnitude) {
      continue
    }
    // 中性的灰模光源固定在世界坐标，转动镜头时墙面亮度应保持稳定。
    const shade = Math.round(151 + (ny * 66 + nz * 35 - nx * 38) / magnitude)
    mesh.indices.push(start + indices[i], start + indices[i + 1], start + indices[i + 2])
    mesh.ids.push(stageSurface)
    mesh.colors.push((shade - 3) * 65536 + shade * 256 + shade + 4)
  }
}

/**
 * 将场景、障碍物和人物转换为三维网格，可选择添加脸部朝向辅助线。
 * @example stageMesh(layout, { faceGuides: true })
 */
export const stageMesh = (layout: BlockingLayout, { faceGuides: isFaceGuides = false } = {}) => {
  const mesh: CameraMesh = { points: [], indices: [], ids: [], colors: [] }
  const span = layout.stage?.span ?? stageMetres
  scenery(mesh, layout)
  for (const actor of layout.lens?.backgroundOnly ? [] : layout.actors) {
    silhouette({
      mesh,
      actor,
      heading: actorHeading(actor, layout.actors),
      span,
      isGuides: isFaceGuides,
    })
  }
  for (const prop of layout.obstacles ?? []) {
    const [x, , z] = worldPoint(prop, 0, span)
    box({
      mesh,
      id: prop.id,
      from: [x, 0, z],
      to: [x + prop.width * span, prop.heightCm / 100, z + prop.height * span],
    })
  }
  return mesh
}
