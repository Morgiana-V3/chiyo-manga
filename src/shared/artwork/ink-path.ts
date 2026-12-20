/** 根据笔压与笔宽计算笔迹轮廓，判断笔画和画格的接触范围。 */
import type { Layer } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { layerPaperPoint, panelVertices } from '@/shared/panel/panel-geometry'

// 轻压时仍要留下细线。属性面板的线宽作为最大直径，原有控制也可调整压感笔迹。
/**
 * 按笔宽和压感计算笔触半径。
 * @example inkRadius(width, pressure)
 */
export const inkRadius = (width: number, pressure?: number) => {
  return (width / 2) * (pressure === undefined ? 1 : 0.12 + 0.88 * pressure)
}

// 按凸格框内侧裁切每一段笔迹，避免把外接矩形覆盖但斜线实际没有经过的画格算入。
/**
 * 判断笔迹是否接触指定画格。
 * @example strokeTouchesPanel(layer, panel)
 */
export const strokeTouchesPanel = (layer: Layer, panel: Layer) => {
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
      if (from < 0) {
        lo = Math.max(lo, from / (from - to))
      }
      if (to < 0) {
        hi = Math.min(hi, from / (from - to))
      }
      if (lo > hi) {
        break
      }
    }
    if (lo <= hi) return true
    a = b
    radius = next
  }
  return false
}

const pair = (x: number, y: number) => {
  return Math.round(x * 1000) / 1000 + ' ' + Math.round(y * 1000) / 1000
}
const disk = ([x, y]: Point, r: number) => {
  const arc = 'A' + pair(r, r) + ' 0 1 0 '
  return 'M' + pair(x - r, y) + arc + pair(x + r, y) + arc + pair(x - r, y) + 'Z'
}

// 用连续圆形笔触的两条公切线衔接。各子路径保持一致绕向，避免转角和交叉处出现空隙或重复加深。
/**
 * 按笔迹采样点、宽度和压感生成绘制路径。
 * @example pressurePath(points, width, pressure)
 */
export const pressurePath = (points: Point[], width: number, pressure: number[]) => {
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
