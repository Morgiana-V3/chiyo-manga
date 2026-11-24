import type { Point } from '../../shared/panel-geometry'

// Compare neighbouring pixels outside the destination contour to the same edge at the source.
// The channel medians keep an isolated highlight or an ink line from tinting the whole patch.
export function boundaryTone(
  image: HTMLImageElement,
  points: Point[],
  dx: number,
  dy: number,
): [number, number, number] {
  const w = image.naturalWidth
  const h = image.naturalHeight
  const corners = points.map(([x, y]) => [x * w, y * h])
  const edges = corners.map(([x, y], i) => {
    const next = corners[(i + 1) % corners.length]
    const vx = next[0] - x
    const vy = next[1] - y
    return { x, y, vx, vy, length: Math.hypot(vx, vy), cross: x * next[1] - y * next[0] }
  })
  const orientation = Math.sign(edges.reduce((sum, e) => sum + e.cross, 0))
  const step = Math.max(1, edges.reduce((sum, e) => sum + e.length, 0) / 512)
  const pixels: Point[] = []
  for (const e of edges) {
    if (!e.length) continue
    const count = Math.ceil(e.length / step)
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count
      const x = Math.floor(e.x + t * e.vx + (orientation * 2 * e.vy) / e.length)
      const y = Math.floor(e.y + t * e.vy - (orientation * 2 * e.vx) / e.length)
      if (
        Math.min(x, x + dx) >= 0 &&
        Math.max(x, x + dx) < w &&
        Math.min(y, y + dy) >= 0 &&
        Math.max(y, y + dy) < h
      )
        pixels.push([x, y])
    }
  }
  if (!pixels.length) return [0, 0, 0]
  const canvas = document.createElement('canvas')
  canvas.width = pixels.length
  canvas.height = 2
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  pixels.forEach(([x, y], i) => {
    ctx.drawImage(image, x, y, 1, 1, i, 0, 1, 1)
    ctx.drawImage(image, x + dx, y + dy, 1, 1, i, 1, 1, 1)
  })
  const data = ctx.getImageData(0, 0, canvas.width, 2).data
  const channels: number[][] = [[], [], []]
  const stride = pixels.length * 4
  for (let i = 0; i < stride; i += 4) {
    if (data[i + 3] < 250 || data[stride + i + 3] < 250) continue
    channels.forEach((c, k) => c.push(data[i + k] - data[stride + i + k]))
  }
  function median(values: number[]) {
    return values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
  }
  return [median(channels[0]), median(channels[1]), median(channels[2])]
}
