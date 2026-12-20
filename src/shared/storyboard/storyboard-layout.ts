/** 从画格轮廓推导可拖动的分隔边和调节点，限制位移并校验调整结果。 */
import type { Layer } from '@/shared/schema/project'
import { validPanel, type Point } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'
import { isLayerLocked, visiblePrintLayers } from '@/shared/layer/layers'
import { layerPaperPoint, localPoint, panelVertices } from '@/shared/panel/panel-geometry'

export type LayoutHandle = 'middle' | 'start' | 'end'
type LayoutEdge = {
  panelId: string
  index: number
  start: Point
  end: Point
  outward: Point
}
export type LayoutDivider = {
  /** 分隔线起点的纸面像素坐标。 */
  start: Point
  /** 分隔线终点的纸面像素坐标。 */
  end: Point
  /** 属于同一分隔线、可能需要联动的画格边。 */
  edges: LayoutEdge[]
}

const minus = (a: Point, b: Point): Point => {
  return [a[0] - b[0], a[1] - b[1]]
}
const along = (a: Point, v: Point, d: number): Point => {
  return [a[0] + v[0] * d, a[1] + v[1] * d]
}
const dot = (a: Point, b: Point) => {
  return a[0] * b[0] + a[1] * b[1]
}
const unit = (v: Point): Point => {
  const length = Math.hypot(...v)
  if (length < 1e-6) {
    throw new UserIssue('格边长度不足')
  }
  return [v[0] / length, v[1] / length]
}
const normal = (v: Point): Point => {
  return [-v[1], v[0]]
}
const corners = (layer: Layer) => {
  return panelVertices(layer).map(([x, y]) =>
    layerPaperPoint(layer, [x * layer.width, y * layer.height]),
  )
}
const panelEdges = (layer: Layer): LayoutEdge[] => {
  const points = corners(layer)
  const center: Point = [0, 0]
  for (const [x, y] of points) {
    center[0] += x / points.length
    center[1] += y / points.length
  }
  const edges: LayoutEdge[] = []
  for (let i = 0; i < points.length; i++) {
    let start = points[i]
    let end = points[(i + 1) % points.length]
    const [dx, dy] = minus(end, start)
    if (Math.hypot(dx, dy) < 1e-6) {
      continue
    }
    if ((Math.abs(dx) >= Math.abs(dy) ? dx : dy) < 0) {
      ;[start, end] = [end, start]
    }
    const n = normal(unit(minus(end, start)))
    const outward: Point = dot(minus(center, start), n) < 0 ? n : [-n[0], -n[1]]
    edges.push({ panelId: layer.id, index: i, start, end, outward })
  }
  return edges
}

// 旋转格和无框格都按纸面坐标测量。一条短边可能只与对面长边的部分区段相邻。
const facingGap = (a: LayoutEdge, b: LayoutEdge) => {
  if (a.panelId === b.panelId || dot(a.outward, b.outward) > -0.99995) return
  const delta = minus(b.start, a.start)
  const gap = dot(delta, a.outward)
  if (gap < -0.01 || Math.abs(gap - dot(minus(b.end, a.start), a.outward)) > 1.5) return
  const axis = unit(minus(a.end, a.start))
  const from = dot(delta, axis)
  const to = dot(minus(b.end, a.start), axis)
  const overlap =
    Math.min(Math.hypot(...minus(a.end, a.start)), Math.max(from, to)) -
    Math.max(0, Math.min(from, to))
  if (overlap < 8 || gap > Math.max(100, overlap * 0.3)) return
  return gap
}

const dividerFor = (edges: LayoutEdge[]): LayoutDivider => {
  const { start, end } = edges[0]
  const axis = unit(minus(end, start))
  const n = normal(axis)
  let min = 0
  let max = 0
  let low = 0
  let high = 0
  for (const edge of edges) {
    for (const p of [edge.start, edge.end]) {
      const u = dot(minus(p, start), axis)
      const v = dot(minus(p, start), n)
      min = Math.min(min, u)
      max = Math.max(max, u)
      low = Math.min(low, v)
      high = Math.max(high, v)
    }
  }
  const origin = along(start, n, (low + high) / 2)
  return { edges, start: along(origin, axis, min), end: along(origin, axis, max) }
}

// 十字交点两侧可能没有可重叠的边。只跨越窄缝连接同轨线段，保留外边作为单格调整柄。
const continuous = (a: LayoutDivider, b: LayoutDivider) => {
  if (a.edges.length < 2 || b.edges.length < 2) return false
  const axis = unit(minus(a.end, a.start))
  const n = normal(axis)
  const gap = (line: LayoutDivider) => Math.abs(dot(minus(line.edges[0].start, line.start), n)) * 2
  const width = gap(a)
  const tolerance = 0.1
  if (Math.abs(width - gap(b)) > tolerance) return false
  const from = minus(b.start, a.start)
  const to = minus(b.end, a.start)
  if (Math.abs(dot(from, n)) > tolerance || Math.abs(dot(to, n)) > tolerance) return false
  const distance = Math.max(
    Math.min(dot(from, axis), dot(to, axis)) - Math.hypot(...minus(a.end, a.start)),
    -Math.max(dot(from, axis), dot(to, axis)),
  )
  return distance >= -0.01 && distance <= Math.max(48, width * 2)
}

/**
 * 提取画格边缘并找出可联动调整的分隔线。
 * @example const dividers = layoutDividers(page.layers)
 */
export const layoutDividers = (layers: Layer[]): LayoutDivider[] => {
  const edges = visiblePrintLayers({ layers })
    .filter((p) => p.kind === 'panel')
    .flatMap(panelEdges)
  const pairs: { a: LayoutEdge; b: LayoutEdge; gap: number }[] = []
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const gap = facingGap(edges[i], edges[j])
      if (gap != null) {
        pairs.push({ a: edges[i], b: edges[j], gap })
      }
    }
  }
  // 先匹配最近的相邻边，再沿同一格缝连接丁字交点。
  const groups = new Map<LayoutEdge, { edges: LayoutEdge[]; gap: number }>()
  for (const { a, b, gap } of pairs.sort((a, b) => a.gap - b.gap)) {
    const left = groups.get(a)
    const right = groups.get(b)
    if (
      (left && Math.abs(left.gap - gap) > 1.5) ||
      (right && Math.abs(right.gap - gap) > 1.5) ||
      (left && left === right)
    ) {
      continue
    }
    const group = { edges: [...(left?.edges ?? [a]), ...(right?.edges ?? [b])], gap }
    if (new Set(group.edges.map((e) => e.panelId)).size !== group.edges.length) {
      continue
    }
    for (const edge of group.edges) {
      groups.set(edge, group)
    }
  }
  const result: LayoutDivider[] = []
  for (const edge of edges) {
    const group = groups.get(edge)
    if (group && group.edges[0] !== edge) {
      continue
    }
    let line = dividerFor(group?.edges ?? [edge])
    if (group) {
      for (let i = result.length - 1; i >= 0; i--) {
        if (!continuous(line, result[i])) {
          continue
        }
        line = dividerFor([...result[i].edges, ...line.edges])
        result.splice(i, 1)
      }
    }
    result.push(line)
  }
  return result
}

// 移动端点时以另一端为支点调整角度，各原始格边与中线的有符号垂距保持不变。
/**
 * 根据拖动的端点或中段计算分隔线的新位置和倾角。
 * @example shiftedDivider(line, 'middle', [0, 12])
 */
export const shiftedDivider = (line: LayoutDivider, handle: LayoutHandle, delta: Point) => {
  const direction = unit(minus(line.end, line.start))
  const n = normal(direction)
  const shift = dot(delta, n)
  const start = along(line.start, n, handle === 'end' ? 0 : shift)
  const end = along(line.end, n, handle === 'start' ? 0 : shift)
  return { start, end }
}

const resizePanel = ({
  layer,
  index,
  origin,
  distance: n,
}: {
  layer: Layer
  index: number
  origin: Point
  distance: Point
}): Layer => {
  const points = corners(layer)
  const count = points.length
  const next = (index + 1) % count
  const intersection = (a: Point, b: Point) => {
    const v = minus(b, a)
    const denominator = dot(v, n)
    if (Math.abs(denominator) < 1e-6) {
      throw new UserIssue('格边不能与邻边重合')
    }
    const fraction = dot(minus(origin, a), n) / denominator
    if (fraction <= 0) {
      throw new UserIssue('画格不能翻转')
    }
    return along(a, v, fraction)
  }
  const before = points[(index + count - 1) % count]
  const after = points[(next + 1) % count]
  const old = minus(points[next], points[index])
  points[index] = intersection(before, points[index])
  points[next] = intersection(after, points[next])
  if (dot(old, minus(points[next], points[index])) <= 0) {
    throw new UserIssue('画格不能翻转')
  }
  const local = points.map((point) => localPoint(layer, point))
  const xs = local.map((p) => p[0])
  const ys = local.map((p) => p[1])
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const width = Math.max(...xs) - left
  const height = Math.max(...ys) - top
  const center = layerPaperPoint(layer, [left + width / 2, top + height / 2])
  const x = center[0] - width / 2
  const y = center[1] - height / 2
  if (
    width < 8 ||
    height < 8 ||
    width > 12000 ||
    height > 10000 ||
    x < -10000 ||
    x > 12000 ||
    Math.abs(y) > 10000
  ) {
    throw new UserIssue('画格尺寸超出范围，宽高至少保留 8 px')
  }
  const vertices: Point[] = local.map(([u, v]) => [(u - left) / width, (v - top) / height])
  if (!validPanel(vertices)) {
    throw new UserIssue('画格需要保持凸多边形')
  }
  const isRectangle =
    vertices.length === 4 &&
    vertices.every(
      ([u, v], i) => Math.abs(u - [0, 1, 1, 0][i]) < 1e-9 && Math.abs(v - [0, 0, 1, 1][i]) < 1e-9,
    )
  return {
    ...layer,
    x,
    y,
    width,
    height,
    shape: isRectangle ? 'rectangle' : 'polygon',
    vertices: isRectangle ? undefined : vertices,
  }
}

/**
 * 移动分隔线并联动相邻画格，指定单格标识时仅调整该格。
 * @example moveDivider({ layers, divider, handle: 'middle', delta: [0, 12] })
 */
export const moveDivider = ({
  layers,
  divider,
  handle,
  delta,
  only,
}: {
  layers: Layer[]
  divider: LayoutDivider
  handle: LayoutHandle
  delta: Point
  only?: string
}): Layer[] => {
  const edges = only ? divider.edges.filter((e) => e.panelId === only) : divider.edges
  if (!edges.length) {
    throw new UserIssue('画格未接触这条格线')
  }
  const line = only ? dividerFor(edges) : divider
  const shifted = shiftedDivider(line, handle, delta)
  const before = normal(unit(minus(line.end, line.start)))
  const after = normal(unit(minus(shifted.end, shifted.start)))
  const byPanel = new Map(edges.map((edge) => [edge.panelId, edge]))
  return layers.map((layer) => {
    const edge = byPanel.get(layer.id)
    if (!edge) return layer
    if (isLayerLocked(layers, layer)) {
      throw new UserIssue('关联画格已锁定，可按住 Alt 单独调整未锁定的画格')
    }
    if (Math.abs(dot(delta, before)) < 1e-6) return layer
    const offset = dot(minus(edge.start, line.start), before)
    return resizePanel({
      layer,
      index: edge.index,
      origin: along(shifted.start, after, offset),
      distance: after,
    })
  })
}
