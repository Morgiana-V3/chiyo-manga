// Recreate the pressure strokes found in older project archives for compatibility tests.
import { makeLayer, type Layer, type Page } from '../../src/shared/model'
import { annotationHitPanel } from '../../src/shared/annotations'
import { isLayerLocked } from '../../src/shared/layers'
import type { Point } from '../../src/shared/panel-geometry'

export type InkTool = 'pen' | 'white'
export type InkSettings = { pressure: boolean; clip: boolean; stabilization: 0 | 1 | 2 }
export interface Brush {
  kind: InkTool
  width: number
  settings?: InkSettings
}
export function brushWidth(value: number, tool: InkTool) {
  if (!Number.isFinite(value) || value <= 0) return tool === 'pen' ? 4 : 18
  return Math.min(40, Math.max(1, Math.round(value)))
}

export function inkPanel(paper: Page, start: Point) {
  const hit = annotationHitPanel(paper, start[0], start[1])
  if (!hit) throw new Error('请在画格内落笔，按住 Alt 可画在整页上')
  if (isLayerLocked(paper.layers, hit.panel)) throw new Error('请先解锁「' + hit.panel.name + '」')
  return hit.panel
}

export function newStroke(paper: Page, brush: Brush, start: Point, panel?: Layer) {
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

// Keep the end of a long continuous stroke, including the final lift. Reduce
// older samples only at the file format's point limit.
export function addInkSample(
  points: Point[],
  sample: Point,
  final = false,
  pressures?: number[],
  pressure?: number,
) {
  const previous = points.at(-1)!
  const distance = Math.hypot(sample[0] - previous[0], sample[1] - previous[1])
  if (!distance || (!final && distance < 0.35)) return
  if (points.length === 5000) {
    let write = 1
    for (let read = 2; read < points.length; read += 2) {
      if (pressures) pressures[write] = pressures[read]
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
  if (pressures)
    pressures.push(pressure && pressure > 0 ? Math.min(1, pressure) : (pressures.at(-1) ?? 0.5))
}

// Interpolate by distance, not time. This keeps unevenly spaced samples on a
// straight line still. Bound the correction in screen pixels and pin both ends.
export function stabilizeInk(points: Point[], mode: InkSettings['stabilization'], zoom: number) {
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

export function sampledStroke(
  layer: Layer,
  samples: Point[],
  pressure: number[] | undefined,
  straight: boolean,
  mode: InkSettings['stabilization'],
  zoom: number,
) {
  const line = straight && samples.length > 1
  const points = line
    ? [samples[0], samples[samples.length - 1]]
    : stabilizeInk(samples, mode, zoom)
  if (!pressure?.some((value) => value !== 0.5)) return { ...layer, points }
  const values = line ? [pressure[0], pressure[pressure.length - 1]] : pressure
  const inkPressure = values.map((value, i) => {
    const smoothed =
      i && i < values.length - 1 ? (values[i - 1] + value * 2 + values[i + 1]) / 4 : value
    return Math.round(smoothed * 1000) / 1000
  })
  return { ...layer, points, inkPressure }
}

export function compactStroke(stroke: Layer): Layer {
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
