import { actorHeading, subjectColor } from './scene-orientation'
import type { BlockingActor, BlockingLayout } from './scene-blocking'
import { radians, stageMetres, worldPoint, type Vec3 } from './camera-stage'
import { placedStage, stageSurface } from './stage-model'

// Use the floor plan's anonymous silhouettes and stable colours, even in
// close-ups. A positive surface id is a person, a negative id is a prop.
export type CameraMesh = { points: Vec3[]; indices: number[]; ids: number[]; colors: number[] }
type Section = [y: number, width: number, depth: number, x?: number, z?: number]

function quad(
  mesh: CameraMesh,
  id: number,
  color: number,
  a: number,
  b: number,
  c: number,
  d: number,
) {
  mesh.indices.push(a, b, c, a, c, d)
  mesh.ids.push(id, id)
  mesh.colors.push(color, color)
}

function silhouette(
  mesh: CameraMesh,
  actor: BlockingActor,
  heading: number,
  span: number,
  guides: boolean,
) {
  const [originX, , originZ] = worldPoint(actor, 0, span)
  const sin = Math.sin((heading - 180) * radians)
  const cos = Math.cos((heading - 180) * radians)
  const fill = parseInt(subjectColor(actor.slot - 1).slice(1), 16)
  // Join horizontal elliptical rings. The nose and toes point towards local +Z.
  function shape(sections: Section[], steps = 10, color = fill) {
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
          quad(mesh, actor.slot, color, here, next, next + steps, here + steps)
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
  if (guides) {
    // Project two construction lines on the front half of the head. The
    // depth buffer hides the far side and any parts behind other actors.
    for (const vertical of [false, true]) {
      for (let i = 0; i <= 32; i++) {
        const angle = (i / 32 - 0.5) * Math.PI
        for (const offset of [-0.012, 0.012]) {
          const longitude = vertical ? offset : angle
          const latitude = vertical ? angle : offset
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
          quad(mesh, actor.slot, 0x645e70, end - 4, end - 3, end - 1, end - 2)
        }
      }
    }
  }
  shape(
    [
      [1.54, 0, 0, 0, 0.106],
      [1.554, 0.022, guides ? 0.019 : 0.041, 0, 0.112],
      [1.6, 0, 0, 0, 0.108],
    ],
    8,
  )
}

function box(mesh: CameraMesh, id: number, from: Vec3, to: Vec3) {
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
      quad(mesh, -id, color, start, start + 1, start + 2, start + 3)
    }
  }
}

function scenery(mesh: CameraMesh, layout: BlockingLayout) {
  const set = placedStage(layout)
  if (!set) return
  const { points, indices } = set
  const start = mesh.points.length
  for (const p of points) mesh.points.push(p)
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
    if (!magnitude) continue
    // A single neutral, world-space clay light. Turning the camera does not
    // move it or change the value of a facade.
    const shade = Math.round(151 + (ny * 66 + nz * 35 - nx * 38) / magnitude)
    mesh.indices.push(start + indices[i], start + indices[i + 1], start + indices[i + 2])
    mesh.ids.push(stageSurface)
    mesh.colors.push((shade - 3) * 65536 + shade * 256 + shade + 4)
  }
}

export function stageMesh(layout: BlockingLayout, { faceGuides = false } = {}) {
  const mesh: CameraMesh = { points: [], indices: [], ids: [], colors: [] }
  const span = layout.stage?.span ?? stageMetres
  scenery(mesh, layout)
  for (const actor of layout.lens?.backgroundOnly ? [] : layout.actors) {
    silhouette(mesh, actor, actorHeading(actor, layout.actors), span, faceGuides)
  }
  for (const prop of layout.obstacles ?? []) {
    const [x, , z] = worldPoint(prop, 0, span)
    box(
      mesh,
      prop.id,
      [x, 0, z],
      [x + prop.width * span, prop.heightCm / 100, z + prop.height * span],
    )
  }
  return mesh
}
