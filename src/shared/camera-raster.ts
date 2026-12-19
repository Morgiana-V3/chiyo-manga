import type { CameraView } from './camera-stage'
import type { CameraMesh } from './camera-mesh'

// A shared depth buffer keeps camera previews, PNG exports and the visibility
// test used by the generation queue independent of a GPU or browser context.
const near = 0.04
type Vertex = { x: number; y: number; z: number }
export interface CameraFrame {
  width: number
  height: number
  pixels?: Uint8ClampedArray
  surfaces: Int16Array
  silhouettes: Uint32Array
  coverage?: Uint32Array
  inverseDepth: Float32Array
}

function intersection(a: Vertex, b: Vertex): Vertex {
  const t = (near - a.z) / (b.z - a.z)
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: near }
}

export function rasterCamera(
  mesh: CameraMesh,
  view: Pick<CameraView, 'cx' | 'cy' | 'fx' | 'fy' | 'local'>,
  width: number,
  height: number,
  pixels?: Uint8ClampedArray,
  orthographic = false,
): CameraFrame {
  const size = width * height
  const surfaces = new Int16Array(size)
  const zBuffer = new Float32Array(size)
  // One bit per cast member (up to 22) records the complete on-screen
  // silhouettes. Only the small analysis frame needs this second pass.
  const coverage = pixels || orthographic ? undefined : new Uint32Array(size)
  const silhouettes = new Uint32Array(23)
  const screen = (p: Vertex): Vertex =>
    orthographic
      ? {
          x: width * (view.cx + view.fx * p.x),
          y: height * (view.cy - view.fy * p.y),
          z: p.z,
        }
      : {
          x: width * (view.cx + (view.fx * p.x) / p.z),
          y: height * (view.cy - (view.fy * p.y) / p.z),
          z: 1 / p.z,
        }
  const points = mesh.points.map((position) => {
    const [x, y, z] = view.local(position)
    return { x, y, z }
  })
  const projected = points.map((point) => (point.z >= near ? screen(point) : undefined))

  function triangle(id: number, color: number, a: Vertex, b: Vertex, c: Vertex) {
    const left = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) - 0.5))
    const right = Math.min(width - 1, Math.floor(Math.max(a.x, b.x, c.x) - 0.5))
    const top = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) - 0.5))
    const bottom = Math.min(height - 1, Math.floor(Math.max(a.y, b.y, c.y) - 0.5))
    if (left > right || top > bottom) return
    const bx = b.x - a.x
    const by = b.y - a.y
    const cx = c.x - a.x
    const cy = c.y - a.y
    const area = bx * cy - by * cx
    if (Math.abs(area) < 1e-8) return
    const stepB = cy / area
    const stepC = -by / area
    const red = (color >> 16) & 255
    const green = (color >> 8) & 255
    const blue = color & 255
    for (let y = top; y <= bottom; y++) {
      const dy = y + 0.5 - a.y
      let weightB = (left + 0.5 - a.x) * stepB - (dy * cx) / area
      let weightC = (left + 0.5 - a.x) * stepC + (dy * bx) / area
      for (let x = left; x <= right; x++, weightB += stepB, weightC += stepC) {
        const weightA = 1 - weightB - weightC
        if (weightB < -1e-7 || weightC < -1e-7 || weightA < -1e-7) continue
        const index = y * width + x
        if (coverage && id > 0) {
          const bit = 1 << (id - 1)
          if (!(coverage[index] & bit)) {
            coverage[index] |= bit
            silhouettes[id]++
          }
        }
        const depth = a.z * weightA + b.z * weightB + c.z * weightC
        if (depth <= zBuffer[index]) continue
        zBuffer[index] = depth
        surfaces[index] = id
        if (pixels) {
          const pixel = index * 4
          pixels[pixel] = red
          pixels[pixel + 1] = green
          pixels[pixel + 2] = blue
          pixels[pixel + 3] = 255
        }
      }
    }
  }

  const { indices, ids } = mesh
  for (let index = 0; index < ids.length; index++) {
    const a = indices[index * 3]
    const b = indices[index * 3 + 1]
    const c = indices[index * 3 + 2]
    const first = projected[a]
    const second = projected[b]
    const third = projected[c]
    const color = mesh.colors[index]
    if (first && second && third) {
      triangle(ids[index], color, first, second, third)
    } else if (first || second || third) {
      // Clip crossing triangles before the perspective divide. This also
      // handles extreme close-ups and orbiting through a foreground prop.
      const clipped: Vertex[] = []
      let last = points[c]
      for (const point of [points[a], points[b], points[c]]) {
        if (point.z >= near !== last.z >= near) {
          clipped.push(screen(intersection(last, point)))
        }
        if (point.z >= near) clipped.push(screen(point))
        last = point
      }
      for (let corner = 2; corner < clipped.length; corner++) {
        triangle(ids[index], color, clipped[0], clipped[corner - 1], clipped[corner])
      }
    }
  }
  return { width, height, pixels, surfaces, silhouettes, coverage, inverseDepth: zBuffer }
}

export function mainOccluder(frame: CameraFrame, slot: number) {
  if (!frame.coverage) return
  const bit = 1 << (slot - 1)
  const hits = new Map<number, number>()
  let most = 0
  let blocker: number | undefined
  for (let index = 0; index < frame.surfaces.length; index++) {
    const id = frame.surfaces[index]
    if (!id || id === slot || !(frame.coverage[index] & bit)) continue
    const count = (hits.get(id) ?? 0) + 1
    hits.set(id, count)
    if (count > most) {
      most = count
      blocker = id
    }
  }
  return blocker
}

export function visibleBounds(frame: CameraFrame) {
  const bounds = new Map<
    number,
    { left: number; right: number; top: number; bottom: number; count: number }
  >()
  const { width, surfaces } = frame
  for (let index = 0; index < surfaces.length; index++) {
    const id = surfaces[index]
    if (!id) continue
    const x = index % width
    const y = Math.floor(index / width)
    const rect = bounds.get(id)
    if (!rect) {
      bounds.set(id, { left: x, right: x, top: y, bottom: y, count: 1 })
      continue
    }
    rect.left = Math.min(rect.left, x)
    rect.right = Math.max(rect.right, x)
    rect.bottom = y
    rect.count++
  }
  return bounds
}
