/** 将框选与套索采样点转换为图像选区，计算轮廓、边界与当前工具可用性。 */
import clip, { type MultiPolygon } from 'polygon-clipping'

import { UserIssue } from '@/shared/outcome'
import { breakoutPolygons, paperPolygon } from '@/shared/artwork/breakout'
import { isLayerLocked, visiblePrintLayers } from '@/shared/layer/layers'
import type { Asset, Layer, Page } from '@/shared/model'
import { area, panelVertices, type Point } from '@/shared/panel/panel-geometry'
import { imagePoint, validRegion, type Region } from '@/shared/artwork/regions'

export type RegionTool = 'region' | 'region-erase'

/**
 * 判断当前工具是否用于编辑图像选区。
 * @example isRegionTool(tool)
 */
export const isRegionTool = (tool: string): tool is RegionTool => {
  return tool === 'region' || tool === 'region-erase'
}

/**
 * 检查当前页面和图层是否允许绘制选区。
 * @example canDrawRegion(page, layer)
 */
export const canDrawRegion = (page?: Page, layer?: Layer) => {
  return !!(
    page &&
    layer?.kind === 'image' &&
    layer.assetId &&
    !layer.imageMask &&
    !isLayerLocked(page.layers, layer) &&
    visiblePrintLayers(page).some((entry) => entry.id === layer.id)
  )
}

/**
 * 由两个对角点生成按边界排列的矩形顶点。
 * @example rectangle([0, 0], [1200, 1800])
 */
export const rectangle = ([x, y]: Point, [endX, endY]: Point): Point[] => {
  return [
    [x, y],
    [endX, y],
    [endX, endY],
    [x, endY],
  ]
}

/**
 * 将外轮廓、扣除区域与反选状态转换为可显示的选区形状。
 * @example regionShape({ points, holes, isInverted })
 */
export const regionShape = ({
  points,
  holes = [],
  isInverted = false,
}: {
  points: Point[]
  holes?: Point[][]
  isInverted?: boolean
}): MultiPolygon => {
  const shape = holes.length ? clip.difference([points], ...holes.map((h) => [h])) : [[points]]
  return isInverted ? clip.difference([rectangle([0, 0], [1, 1])], shape) : shape
}

// 选区依据纸面实际可见轮廓计算，包含父格框和文件夹裁切，避免大底图把相邻画格的像素带入。
/**
 * 结合画格、越框和上级裁切关系确定图层可选范围。
 * @example regionBoundary(page, layer)
 */
export const regionBoundary = (page: Page, layer: Layer): MultiPolygon => {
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

/**
 * 按当前缩放比例过滤过密的套索采样点。
 * @example addLassoSample(points, point, zoom)
 */
export const addLassoSample = (points: Point[], point: Point, zoom: number) => {
  const last = points.at(-1)
  if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) * zoom < 0.8) return
  points.push(point)
  // 按纸面像素简化笔迹，长线条也要保留终点。
  if (points.length >= 2048) {
    points.splice(0, points.length, ...simplifyContour(points, 0.6 / zoom))
  }
}

// 使用迭代式 Douglas–Peucker 简化大量采样点，在限制点数时保留两端与拐角。
/**
 * 按容差简化轮廓点，减少连续手绘产生的冗余顶点。
 * @example simplifyContour(points, tolerance)
 */
export const simplifyContour = (points: Point[], tolerance: number): Point[] => {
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
    if (candidate < 0) {
      continue
    }
    keep.add(candidate)
    if (keep.size > 512) return simplifyContour(points, Math.max(0.001, tolerance * 1.6))
    todo.push([a, candidate], [candidate, b])
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i])
}

/**
 * 将手绘轨迹转换为图像选区，指定已有选区时从中扣除新轮廓。
 * @example drawRegion({ layer, asset, boundary, points, zoom, existing })
 */
export const drawRegion = ({
  layer,
  asset,
  boundary,
  points,
  zoom,
  existing,
}: {
  layer: Layer
  asset: Asset
  boundary: MultiPolygon
  points: Point[]
  zoom: number
  existing?: Region
}): Region => {
  const trace = simplifyContour(points, 0.6 / zoom)
  if (trace.length < 3 || area(trace) * zoom * zoom < 9) {
    throw new UserIssue('请拖动圈出一块区域，按住 Shift 可框选')
  }
  const cut = clip.intersection([trace], boundary)
  if (!cut.length) {
    throw new UserIssue('请在当前画稿上圈选')
  }
  if (cut.length !== 1 || cut[0].length !== 1) {
    throw new UserIssue('轮廓分成了多块，请分开圈选')
  }
  const contour = simplifyContour(cut[0][0].slice(0, -1), 0.12 / zoom)
  const polygon = contour.map((p) => imagePoint(layer, asset, p))
  if (!validRegion(polygon)) {
    throw new UserIssue('选区太小，请重新圈选')
  }
  if (existing) {
    if (existing.inverted) {
      throw new UserIssue('请先恢复正选再挖空')
    }
    const holes = existing.holes ?? []
    if (holes.length >= 20) {
      throw new UserIssue('每个选区最多挖空 20 处')
    }
    const original = regionShape({ points: existing.points, holes })
    if (!original.length || !clip.intersection(original, [polygon]).length) {
      throw new UserIssue('请在当前选区内圈出要挖空的部分')
    }
    if (!clip.difference(original, [polygon]).length) {
      throw new UserIssue('本次挖空会移除整个选区，请缩小范围')
    }
    return { ...existing, holes: [...holes, polygon] }
  }
  const all = layer.regions ?? []
  if (all.length >= 32) {
    throw new UserIssue('每张画稿最多保存 32 个选区')
  }
  let n = 1
  while (all.some((r) => r.name === '选区 ' + n)) {
    n++
  }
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
