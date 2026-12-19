import { stageMesh } from './camera-mesh'
import { rasterCamera } from './camera-raster'
import { cameraView, type CameraScene } from './camera-stage'
import { shadeSet } from './stage-light'
import { resolvedModel } from './stage-model'

export type StageInk = 'line' | 'tone'

// Render the architecture alone from the original optical centre. Removing
// stand-ins before cameraView would reframe every auto-fit shot.
export function renderStageInk(scene: CameraScene, edge: number, style: StageInk) {
  if (!scene.stage || !scene[resolvedModel]) throw new Error('请先关联场景灰模')
  const view = cameraView(scene)
  const width = Math.round(edge * Math.min(1, view.ratio))
  const height = Math.round(edge * Math.min(1, 1 / view.ratio))
  const samples = width * height <= 2304000 ? 2 : 1
  const w = width * samples
  const h = height * samples
  const mesh = stageMesh({ ...scene, actors: [], obstacles: [] })
  const clay = new Uint8ClampedArray(w * h * 4)
  const frame = rasterCamera(mesh, view, w, h, clay)
  const depth = frame.inverseDepth
  const lines = new Uint8Array(w * h)
  // Inverse depth is affine on each projected plane. Its second difference
  // excludes perspective gradients and diagonals inside triangulated walls.
  function crease(i: number, step: number) {
    const a = depth[i - step]
    const b = depth[i + step]
    if (!a || !b) return 255
    const bend = Math.abs(a + b - 2 * depth[i]) / depth[i]
    const contrast = Math.abs(clay[4 * (i + step) + 1] - clay[4 * i + 1])
    if (bend > 0.012) return 250
    if (contrast > 20 || bend > 0.002) return 205
    return 0
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (depth[i])
        lines[i] = Math.max(x && x < w - 1 ? crease(i, 1) : 0, y && y < h - 1 ? crease(i, w) : 0)
    }
  }
  const toned = style === 'tone'
  if (toned) shadeSet(mesh, view, frame)
  const pixels = new Uint8ClampedArray(width * height * 4)
  // A 45-degree dot screen stays in page space. Cast shadows stay in world space.
  const pitch = Math.max(6, Math.max(w, h) / 260)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      let value = 255 - lines[i]
      if (toned && depth[i]) {
        const light = clay[4 * i + 1]
        if (light < 75) value = 18
        else if (light < 178) {
          const u = (x + y) / pitch
          const v = (x - y) / pitch
          const dot = (u - Math.round(u)) ** 2 + (v - Math.round(v)) ** 2
          if (dot < (180 - light) / 680) value = 26
        }
      }
      const offset = (Math.floor(y / samples) * width + Math.floor(x / samples)) * 4
      pixels[offset] += Math.round(value / (samples * samples))
    }
  }
  for (let p = 0; p < pixels.length; p += 4) {
    pixels[p + 1] = pixels[p + 2] = pixels[p]
    pixels[p + 3] = 255
  }
  return { width, height, pixels }
}
