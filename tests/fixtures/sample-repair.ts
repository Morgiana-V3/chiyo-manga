// Legacy sampled patches are still loadable and exportable.
import type { Asset, Layer } from '../../src/shared/model'
import type { Point } from '../../src/shared/panel-geometry'
import type { ImageMask } from '../../src/shared/regions'

export type Sample = NonNullable<Layer['sample']>
export type Offset = Pick<Sample, 'dx' | 'dy'>

export function sampleGeometry(asset: Pick<Asset, 'width' | 'height'>, mask: ImageMask) {
  const { width, height } = asset
  const xs = mask.points.map(([x]) => x * width)
  const ys = mask.points.map(([, y]) => y * height)
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const y0 = Math.min(...ys)
  const y1 = Math.max(...ys)
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const minX = Math.ceil(-x0)
  const maxX = Math.floor(width - x1)
  const minY = Math.ceil(-y0)
  const maxY = Math.floor(height - y1)
  const side = Math.max(x1 - x0, y1 - y0, 20)
  const padding = Math.max(side * 0.36, 56)
  const crop = [
    Math.max(0, x0 - padding),
    Math.max(0, y0 - padding),
    Math.min(width, x1 + padding) - Math.max(0, x0 - padding),
    Math.min(height, y1 + padding) - Math.max(0, y0 - padding),
  ].join(' ')
  function offset(dx: number, dy: number): Offset {
    return {
      dx: Math.min(maxX, Math.max(minX, Math.round(dx))) || 0,
      dy: Math.min(maxY, Math.max(minY, Math.round(dy))) || 0,
    }
  }
  const pick = (x: number, y: number) => offset(x - cx, y - cy)
  function valid({ dx, dy }: Offset) {
    return (
      !mask.inverted &&
      Number.isInteger(dx) &&
      Number.isInteger(dy) &&
      (!!dx || !!dy) &&
      dx >= minX &&
      dx <= maxX &&
      dy >= minY &&
      dy <= maxY
    )
  }
  const w = Math.ceil(x1 - x0) + 2
  const h = Math.ceil(y1 - y0) + 2
  const nearby = [
    { name: '左侧', dx: -w, dy: 0 },
    { name: '上方', dx: 0, dy: -h },
    { name: '下方', dx: 0, dy: h },
    { name: '右侧', dx: w, dy: 0 },
  ].filter(valid)
  return { offset, pick, valid, crop, nearby, minX, maxX, minY, maxY, cx, cy, w, h }
}

// Sample just outside the outline at roughly uniform distances. The winding
// matters for reflected or manually drawn selections.
export function edgePixels(width: number, height: number, points: Point[], distance = 2) {
  const corners = points.map(([x, y]) => [x * width, y * height])
  const edges = corners.map(([x, y], i) => {
    const [u, v] = corners[(i + 1) % corners.length]
    return { x, y, vx: u - x, vy: v - y, length: Math.hypot(u - x, v - y), cross: x * v - y * u }
  })
  const orientation = Math.sign(edges.reduce((s, e) => s + e.cross, 0))
  const step = Math.max(1, edges.reduce((s, e) => s + e.length, 0) / 384)
  const pixels: Point[] = []
  let next = step / 2
  for (const e of edges) {
    if (!e.length) continue
    while (next < e.length) {
      const t = next / e.length
      const x = Math.floor(e.x + t * e.vx + (orientation * distance * e.vy) / e.length)
      const y = Math.floor(e.y + t * e.vy - (orientation * distance * e.vx) / e.length)
      if (x >= 0 && x < width && y >= 0 && y < height) pixels.push([x, y])
      next += step
    }
    next -= e.length
  }
  return pixels
}

// A median ignores isolated ink strokes and white highlights. Transparent
// pixels are excluded, so an off-image sample cannot tint the entire patch.
export function medianTone(data: Uint8ClampedArray): Sample['tone'] {
  const stride = data.length / 2
  const channels: number[][] = [[], [], []]
  for (let i = 0; i < stride; i += 4) {
    if (data[i + 3] < 250 || data[stride + i + 3] < 250) continue
    channels.forEach((values, k) => values.push(data[i + k] - data[stride + i + k]))
  }
  const median = (values: number[]) =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
  return [median(channels[0]), median(channels[1]), median(channels[2])]
}

export function createToneSampler(image: HTMLImageElement, mask: ImageMask) {
  const pixels = edgePixels(image.naturalWidth, image.naturalHeight, mask.points)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, pixels.length)
  canvas.height = 2
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingEnabled = false
  pixels.forEach(([x, y], i) => ctx.drawImage(image, x, y, 1, 1, i, 0, 1, 1))
  return ({ dx, dy }: Offset) => {
    ctx.clearRect(0, 1, canvas.width, 1)
    pixels.forEach(([x, y], i) => ctx.drawImage(image, x + dx, y + dy, 1, 1, i, 1, 1, 1))
    return medianTone(ctx.getImageData(0, 0, canvas.width, 2).data)
  }
}
