/** 复现旧工程里的压感笔触，用于验证兼容性。 */
import { makeLayer, type Layer, type Page } from '@/shared/model'
import { annotationHitPanel } from '@/shared/review/annotations'
import { isLayerLocked } from '@/shared/layer/layers'
import type { Point } from '@/shared/panel/panel-geometry'

export type InkTool = 'pen' | 'white'
export type InkSettings = { pressure: boolean; clip: boolean; stabilization: 0 | 1 | 2 }
export type Brush = {
  kind: InkTool
  width: number
  settings?: InkSettings
}
export const brushWidth = (value: number, tool: InkTool) => {
  if (!Number.isFinite(value) || value <= 0) return tool === 'pen' ? 4 : 18
  return Math.min(40, Math.max(1, Math.round(value)))
}

export const inkPanel = (paper: Page, start: Point) => {
  const hit = annotationHitPanel({ page: paper, pageX: start[0], pageY: start[1] })
  if (!hit) {
    throw new Error('请在画格内落笔，按住 Alt 可画在整页上')
  }
  if (isLayerLocked(paper.layers, hit.panel)) {
    throw new Error('请先解锁「' + hit.panel.name + '」')
  }
  return hit.panel
}

export const newStroke = ({
  paper,
  brush,
  start,
  panel,
}: {
  paper: Page
  brush: Brush
  start: Point
  panel?: Layer
}) => {
  return makeLayer('stroke', {
    name: brush.kind === 'white' ? '白笔' : '黑笔',
    x: 0,
    y: 0,
    width: paper.width,
    height: paper.height,
    stroke: brush.kind === 'white' ? '#ffffff' : '#171717',
    strokeWidth: brush.width,
    points: [start],
    ...(panel ? { parentId: panel.id } : {}),
    ...(panel?.folderId ? { folderId: panel.folderId } : {}),
  })
}

// 笔迹超过格式允许的点数时，只精简较早的采样，保留最后的提笔动作。
export const addInkSample = ({
  points,
  sample,
  isFinal = false,
  pressures,
  pressure,
}: {
  points: Point[]
  sample: Point
  isFinal?: boolean
  pressures?: number[]
  pressure?: number
}) => {
  const previous = points.at(-1)!
  const distance = Math.hypot(sample[0] - previous[0], sample[1] - previous[1])
  if (!distance || (!isFinal && distance < 0.35)) return
  if (points.length === 5000) {
    let write = 1
    for (let read = 2; read < points.length; read += 2) {
      if (pressures) {
        pressures[write] = pressures[read]
      }
      points[write++] = points[read]
    }
    if (pressures) {
      pressures[write] = pressures[pressures.length - 1]
      pressures.length = write + 1
    }
    points[write++] = previous
    points.length = write
  }
  points.push(sample)
  if (pressures) {
    pressures.push(pressure && pressure > 0 ? Math.min(1, pressure) : (pressures.at(-1) ?? 0.5))
  }
}

// 按距离插值，避免采样间距不均时直线变弯。修正幅度按屏幕像素限制，并固定两个端点。
export const stabilizeInk = (points: Point[], mode: InkSettings['stabilization'], zoom: number) => {
  if (!mode || points.length < 3) return points.slice()
  let result = points
  const limit = (mode === 1 ? 1.25 : 3) / Math.max(0.01, zoom)
  for (let pass = 0; pass < (mode === 1 ? 1 : 4); pass++) {
    const source = result
    result = source.map((p, i): Point => {
      if (!i || i === source.length - 1) return p
      const a = source[i - 1]
      const b = source[i + 1]
      const before = Math.hypot(a[0] - p[0], a[1] - p[1])
      const after = Math.hypot(b[0] - p[0], b[1] - p[1])
      if (!before || !after) return p
      const t = before / (before + after)
      const origin = points[i]
      const dx = (p[0] + a[0] + (b[0] - a[0]) * t) / 2 - origin[0]
      const dy = (p[1] + a[1] + (b[1] - a[1]) * t) / 2 - origin[1]
      const factor = Math.min(1, limit / Math.hypot(dx, dy))
      return [origin[0] + dx * factor, origin[1] + dy * factor]
    })
  }
  return result
}

export const sampledStroke = ({
  layer,
  samples,
  pressure,
  isStraight,
  mode,
  zoom,
}: {
  layer: Layer
  samples: Point[]
  pressure: number[] | undefined
  isStraight: boolean
  mode: InkSettings['stabilization']
  zoom: number
}) => {
  const isLine = isStraight && samples.length > 1
  const points = isLine
    ? [samples[0], samples[samples.length - 1]]
    : stabilizeInk(samples, mode, zoom)
  if (!pressure?.some((value) => value !== 0.5)) return { ...layer, points }
  const values = isLine ? [pressure[0], pressure[pressure.length - 1]] : pressure
  const inkPressure = values.map((value, i) => {
    const smoothed =
      i && i < values.length - 1 ? (values[i - 1] + value * 2 + values[i + 1]) / 4 : value
    return Math.round(smoothed * 1000) / 1000
  })
  return { ...layer, points, inkPressure }
}

export const compactStroke = (stroke: Layer): Layer => {
  const xs = stroke.points.map(([x]) => x)
  const ys = stroke.points.map(([, y]) => y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const width = Math.max(8, Math.max(...xs) - left)
  const height = Math.max(8, Math.max(...ys) - top)
  return {
    ...stroke,
    x: left,
    y: top,
    width,
    height,
    points: stroke.points.map(([x, y]) => [x - left, y - top]),
  }
}
