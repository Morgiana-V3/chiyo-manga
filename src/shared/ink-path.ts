import type { Layer } from './model'
import { layerPaperPoint, panelVertices, type Point } from './panel-geometry'

// A low-pressure nib still leaves a hairline. The inspector's line width is
// the maximum diameter, so old width controls work for variable lines too.
export function inkRadius(width: number, pressure?: number) {
  return (width / 2) * (pressure === undefined ? 1 : 0.12 + 0.88 * pressure)
}

// Clip each nib movement against the inward edges of a convex frame. A long
// diagonal stroke can miss panels covered by its bounding rectangle.
export function strokeTouchesPanel(layer: Layer, panel: Layer) {
  if (!layer.strokeWidth || !layer.points.length || layer.stroke === 'none') return false
  const vertices = panelVertices(panel).map(([x, y]) =>
    layerPaperPoint(panel, [x * panel.width, y * panel.height]),
  )
  const cx = vertices.reduce((total, p) => total + p[0], 0) / vertices.length
  const cy = vertices.reduce((total, p) => total + p[1], 0) / vertices.length
  const edges = vertices.map(([x, y], i) => {
    const [u, v] = vertices[(i + 1) % vertices.length]
    const dx = u - x
    const dy = v - y
    const side = Math.sign(dx * (cy - y) - dy * (cx - x)) / Math.hypot(dx, dy)
    return ([px, py]: Point, r: number) => side * (dx * (py - y) - dy * (px - x)) + r
  })
  let a = layerPaperPoint(layer, layer.points[0])
  let radius = inkRadius(layer.strokeWidth, layer.inkPressure?.[0])
  for (let i = 0; i < layer.points.length; i++) {
    const b = layerPaperPoint(layer, layer.points[i])
    const next = inkRadius(layer.strokeWidth, layer.inkPressure?.[i])
    let lo = 0
    let hi = 1
    for (const distance of edges) {
      const from = distance(a, radius)
      const to = distance(b, next)
      if (from < 0 && to < 0) {
        hi = -1
        break
      }
      if (from < 0) lo = Math.max(lo, from / (from - to))
      if (to < 0) hi = Math.min(hi, from / (from - to))
      if (lo > hi) break
    }
    if (lo <= hi) return true
    a = b
    radius = next
  }
  return false
}

function pair(x: number, y: number) {
  return Math.round(x * 1000) / 1000 + ' ' + Math.round(y * 1000) / 1000
}
function disk([x, y]: Point, r: number) {
  const arc = 'A' + pair(r, r) + ' 0 1 0 '
  return 'M' + pair(x - r, y) + arc + pair(x + r, y) + arc + pair(x - r, y) + 'Z'
}

// Use the two shared tangents of successive circular nib impressions. Every
// subpath has the same winding, so tight corners and crossings do not leave
// tiny gaps or darken a translucent stroke at overlapping joins.
export function pressurePath(points: Point[], width: number, pressure: number[]) {
  if (!width || !points.length || points.length !== pressure.length) return ''
  let a = points[0]
  let r = inkRadius(width, pressure[0])
  if (points.length === 1) return disk(a, r)
  let path = ''
  for (let i = 1; i < points.length; i++) {
    const b = points[i]
    const s = inkRadius(width, pressure[i])
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const length = Math.hypot(dx, dy)
    if (length <= Math.abs(r - s)) {
      path += r >= s ? disk(a, r) : disk(b, s)
    } else {
      const k = (r - s) / length
      const h = Math.sqrt(1 - k * k)
      const nx = (dx * k - dy * h) / length
      const ny = (dy * k + dx * h) / length
      const mx = (dx * k + dy * h) / length
      const my = (dy * k - dx * h) / length
      const start = pair(a[0] + nx * r, a[1] + ny * r)
      path += 'M' + start + 'L' + pair(b[0] + nx * s, b[1] + ny * s)
      path +=
        'A' + pair(s, s) + (s > r ? ' 0 1 0 ' : ' 0 0 0 ') + pair(b[0] + mx * s, b[1] + my * s)
      path += 'L' + pair(a[0] + mx * r, a[1] + my * r)
      path += 'A' + pair(r, r) + (r > s ? ' 0 1 0 ' : ' 0 0 0 ') + start + 'Z'
    }
    a = b
    r = s
  }
  return path
}
