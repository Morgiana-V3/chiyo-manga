import clip, { type MultiPolygon } from 'polygon-clipping'
import { breakoutPolygons, paperPolygon } from '../../../shared/breakout'
import { isLayerLocked, visiblePrintLayers } from '../../../shared/layers'
import type { Asset, Layer, Page } from '../../../shared/model'
import { area, panelVertices, type Point } from '../../../shared/panel-geometry'
import { imagePoint, validRegion, type Region } from '../../../shared/regions'

export type RegionTool = 'region' | 'region-erase'
export function isRegionTool(tool: string): tool is RegionTool {
  return tool === 'region' || tool === 'region-erase'
}
export function canDrawRegion(page?: Page, layer?: Layer) {
  return !!(
    page &&
    layer?.kind === 'image' &&
    layer.assetId &&
    !layer.imageMask &&
    !isLayerLocked(page.layers, layer) &&
    visiblePrintLayers(page).some((entry) => entry.id === layer.id)
  )
}

export function rectangle([x, y]: Point, [endX, endY]: Point): Point[] {
  return [
    [x, y],
    [endX, y],
    [endX, endY],
    [x, endY],
  ]
}

export function regionShape(
  points: Point[],
  holes: Point[][] = [],
  inverted = false,
): MultiPolygon {
  const shape = holes.length ? clip.difference([points], ...holes.map((h) => [h])) : [[points]]
  return inverted ? clip.difference([rectangle([0, 0], [1, 1])], shape) : shape
}

// Use the actual page-space outline, including the parent frame and any
// folder clips. A selection stored on the source must not include pixels
// from a neighbour simply because the underlying image is oversized.
export function regionBoundary(page: Page, layer: Layer): MultiPolygon {
  const sheet = rectangle([0, 0], [page.width, page.height])
  const art = paperPolygon(layer, rectangle([0, 0], [1, 1]))
  let boundary = clip.intersection([sheet], [art])
  if (layer.breakout && !layer.breakoutMask) return boundary
  const byId = new Map(page.layers.map((l) => [l.id, l]))
  let node: Layer | undefined = layer
  while (node && boundary.length) {
    const panel = node.parentId && byId.get(node.parentId)
    if (panel) {
      const frame = paperPolygon(panel, panelVertices(panel))
      const extra = breakoutPolygons(node, panel).map((ring) => [ring])
      boundary = clip.intersection(boundary, extra.length ? clip.union([frame], ...extra) : [frame])
    }
    node = byId.get(node.folderId ?? '')
  }
  return boundary
}

export function addLassoSample(points: Point[], point: Point, zoom: number) {
  const last = points.at(-1)
  if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) * zoom < 0.8) return
  points.push(point)
  // Long pen strokes must still retain their end. Simplify in paper pixels.
  if (points.length >= 2048) points.splice(0, points.length, ...simplifyContour(points, 0.6 / zoom))
}

// Iterative Douglas–Peucker with a bounded result, preserving corners and
// both ends even if a freehand stroke has thousands of raw pen samples.
export function simplifyContour(points: Point[], tolerance: number): Point[] {
  if (points.length <= 3) return points
  const last = points.length - 1
  const keep = new Set([0, last])
  const todo = [[0, last]]
  while (todo.length) {
    const [a, b] = todo.pop()!
    const [x, y] = points[a]
    const dx = points[b][0] - x
    const dy = points[b][1] - y
    const length = dx * dx + dy * dy
    let candidate = -1
    let max = tolerance * tolerance
    for (let i = a + 1; i < b; i++) {
      const u = points[i][0] - x
      const v = points[i][1] - y
      const t = length ? Math.max(0, Math.min(1, (u * dx + v * dy) / length)) : 0
      const d = (u - t * dx) ** 2 + (v - t * dy) ** 2
      if (d > max) {
        candidate = i
        max = d
      }
    }
    if (candidate < 0) continue
    keep.add(candidate)
    if (keep.size > 512) return simplifyContour(points, Math.max(0.001, tolerance * 1.6))
    todo.push([a, candidate], [candidate, b])
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i])
}

export function drawRegion(
  layer: Layer,
  asset: Asset,
  boundary: MultiPolygon,
  points: Point[],
  zoom: number,
  existing?: Region,
): Region {
  const trace = simplifyContour(points, 0.6 / zoom)
  if (trace.length < 3 || area(trace) * zoom * zoom < 9)
    throw new Error('请拖动圈出一块区域，按住 Shift 可框选')
  const cut = clip.intersection([trace], boundary)
  if (!cut.length) throw new Error('请在当前画稿上圈选')
  if (cut.length !== 1 || cut[0].length !== 1) throw new Error('轮廓分成了多块，请分开圈选')
  const contour = simplifyContour(cut[0][0].slice(0, -1), 0.12 / zoom)
  const polygon = contour.map((p) => imagePoint(layer, asset, p))
  if (!validRegion(polygon)) throw new Error('选区太小，请重新圈选')
  if (existing) {
    if (existing.inverted) throw new Error('请先恢复正选再挖空')
    const holes = existing.holes ?? []
    if (holes.length >= 20) throw new Error('每个选区最多挖空 20 处')
    const original = regionShape(existing.points, holes)
    if (!original.length || !clip.intersection(original, [polygon]).length)
      throw new Error('请在当前选区内圈出要挖空的部分')
    if (!clip.difference(original, [polygon]).length)
      throw new Error('本次挖空会移除整个选区，请缩小范围')
    return { ...existing, holes: [...holes, polygon] }
  }
  const all = layer.regions ?? []
  if (all.length >= 32) throw new Error('每张画稿最多保存 32 个选区')
  let n = 1
  while (all.some((r) => r.name === '选区 ' + n)) n++
  return {
    id: crypto.randomUUID(),
    name: '选区 ' + n,
    kind: 'other',
    state: '',
    notes: '',
    referenceIds: [],
    points: polygon,
  }
}
