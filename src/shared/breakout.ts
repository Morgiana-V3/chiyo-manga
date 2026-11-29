import polygonClipping from 'polygon-clipping'
import { imageViewport } from './regions'
import type { Asset, Layer } from './model'
import { layerPaperPoint, localPoint, panelVertices, type Point } from './panel-geometry'

export function paperPolygon(layer: Layer, points: Point[]): Point[] {
  return points.map(([x, y]) => layerPaperPoint(layer, [x * layer.width, y * layer.height]))
}

// Retain the interior half-plane of each closed panel edge. Panel outlines are convex.
export function breakoutPolygons(layer: Layer, panel: Layer): Point[][] {
  const mask = layer.breakoutMask
  if (!mask) return []
  const outline = paperPolygon(panel, panelVertices(panel))
  const center: Point = [
    outline.reduce((n, p) => n + p[0], 0) / outline.length,
    outline.reduce((n, p) => n + p[1], 0) / outline.length,
  ]
  return mask.polygons
    .map((points) => {
      let polygon = paperPolygon(layer, points)
      if (!mask.edges) return polygon
      for (const [i, a] of outline.entries()) {
        if (mask.edges.includes(i)) continue
        const b = outline[(i + 1) % outline.length]
        const cross = (p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
        const sign = Math.sign(cross(center))
        const strokeInset =
          (panel.stroke === 'none' ? 0 : panel.strokeWidth / 2) *
          Math.hypot(b[0] - a[0], b[1] - a[1])
        const result: Point[] = []
        polygon.forEach((p, j) => {
          const q = polygon[(j + 1) % polygon.length]
          const dp = sign * cross(p) - strokeInset
          const dq = sign * cross(q) - strokeInset
          if (dp >= 0) result.push(p)
          if (dp * dq < 0)
            result.push([
              p[0] + ((q[0] - p[0]) * dp) / (dp - dq),
              p[1] + ((q[1] - p[1]) * dp) / (dp - dq),
            ])
        })
        polygon = result
      }
      return polygon
    })
    .filter((p) => p.length >= 3)
}
// Move an existing selection with the image when its source viewport is panned or zoomed.
export function reframedMask(layer: Layer, next: Layer, asset: Asset) {
  const mask = layer.breakoutMask
  if (!mask) return mask
  function viewport(l: Layer) {
    const v = imageViewport(l, asset)
    const scale = Math.max(l.width / v.width, l.height / v.height)
    return {
      cx: v.x + v.width / 2,
      cy: v.y + v.height / 2,
      w: l.width / scale,
      h: l.height / scale,
    }
  }
  const from = viewport(layer)
  const to = viewport(next)
  const bounds: Point[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  const polygons = mask.polygons.flatMap((poly) => {
    const moved = poly.map(([x, y]): Point => [
      0.5 + (from.cx - to.cx + (x - 0.5) * from.w) / to.w,
      0.5 + (from.cy - to.cy + (y - 0.5) * from.h) / to.h,
    ])
    return polygonClipping.intersection([moved], [bounds]).map(([ring]) => ring.slice(0, -1))
  })
  if (polygons.length > 16 || polygons.some((p) => p.length > 128))
    throw new Error('此取景使破框轮廓过于复杂')
  return polygons.length ? { ...mask, polygons } : null
}

export function toggleBreakoutTarget(layer: Layer, id: string) {
  const mask = layer.breakoutMask
  if (!mask || layer.parentId === id) return mask
  const ids = mask.abovePanelIds ?? []
  if (ids.length >= 16 && !ids.includes(id)) throw new Error('最多可选择 16 个格框')
  return { ...mask, abovePanelIds: ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id] }
}
export function protectedPanels(layer: Layer, panels: Layer[]) {
  return panels.filter(
    (p) => p.id !== layer.parentId && !layer.breakoutMask?.abovePanelIds?.includes(p.id),
  )
}
export function panelExportPolygons(panel: Layer, layers: Layer[]): Point[][] {
  const outlines = [paperPolygon(panel, panelVertices(panel))]
  for (const l of layers.filter((l) => l.parentId === panel.id)) {
    if (l.breakoutMask) {
      const obstacles = protectedPanels(
        l,
        layers.filter((p) => p.kind === 'panel' && p.opacity > 0),
      ).map((p) => [paperPolygon(p, panelVertices(p))])
      for (const ring of breakoutPolygons(l, panel)) {
        if (obstacles.length)
          outlines.push(...polygonClipping.difference([ring], ...obstacles).map((p) => p[0]))
        else outlines.push(ring)
      }
    } else if (l.breakout)
      outlines.push(
        paperPolygon(l, [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]),
      )
  }
  return outlines.map((poly) => poly.map((p) => localPoint(panel, p)))
}
