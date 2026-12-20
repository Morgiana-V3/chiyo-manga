/** 计算跨格画面的可见多边形和蒙版，调整允许穿出的边与目标画格。 */
import polygonClipping from 'polygon-clipping'

import type { Asset, Layer } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'
import { layerPaperPoint, localPoint, panelVertices } from '@/shared/panel/panel-geometry'

import { imageViewport } from './regions'

/**
 * 将图层局部多边形换算为页面坐标。
 * @example paperPolygon(layer, points)
 */
export const paperPolygon = (layer: Layer, points: Point[]): Point[] => {
  return points.map(([x, y]) => layerPaperPoint(layer, [x * layer.width, y * layer.height]))
}

// 画格轮廓为凸多边形，每条封闭格边都保留朝向内部的半平面。
/**
 * 计算图层越出画格后可显示的多边形范围。
 * @example breakoutPolygons(layer, panel)
 */
export const breakoutPolygons = (layer: Layer, panel: Layer): Point[][] => {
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
        if (mask.edges.includes(i)) {
          continue
        }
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
          if (dp >= 0) {
            result.push(p)
          }
          if (dp * dq < 0) {
            result.push([
              p[0] + ((q[0] - p[0]) * dp) / (dp - dq),
              p[1] + ((q[1] - p[1]) * dp) / (dp - dq),
            ])
          }
        })
        polygon = result
      }
      return polygon
    })
    .filter((p) => p.length >= 3)
}
// 平移或缩放原图取景窗口时，已有选区需要跟随图像移动。
/**
 * 在调整取景后重新映射越框遮罩，保持遮罩与原图对齐。
 * @example reframedMask(layer, next, asset)
 */
export const reframedMask = (layer: Layer, next: Layer, asset: Asset) => {
  const mask = layer.breakoutMask
  if (!mask) return mask
  const viewport = (l: Layer) => {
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
  if (polygons.length > 16 || polygons.some((p) => p.length > 128)) {
    throw new UserIssue('此取景使破框轮廓过于复杂')
  }
  return polygons.length ? { ...mask, polygons } : null
}

/**
 * 切换越框图层是否能覆盖指定画格。
 * @example toggleBreakoutTarget(layer, id)
 */
export const toggleBreakoutTarget = (layer: Layer, id: string) => {
  const mask = layer.breakoutMask
  if (!mask || layer.parentId === id) return mask
  const ids = mask.abovePanelIds ?? []
  if (ids.length >= 16 && !ids.includes(id)) {
    throw new UserIssue('最多可选择 16 个格框', 'INVALID_INPUT')
  }
  return { ...mask, abovePanelIds: ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id] }
}

/**
 * 筛出需要遮挡越框内容的其他画格。
 * @example protectedPanels(layer, panels)
 */
export const protectedPanels = (layer: Layer, panels: Layer[]) => {
  return panels.filter(
    (p) => p.id !== layer.parentId && !layer.breakoutMask?.abovePanelIds?.includes(p.id),
  )
}

/**
 * 汇总画格本身和所属越框图层在导出时应保留的区域。
 * @example panelExportPolygons(panel, layers)
 */
export const panelExportPolygons = (panel: Layer, layers: Layer[]): Point[][] => {
  const outlines = [paperPolygon(panel, panelVertices(panel))]
  for (const l of layers.filter((l) => l.parentId === panel.id)) {
    if (l.breakoutMask) {
      const obstacles = protectedPanels(
        l,
        layers.filter((p) => p.kind === 'panel' && p.opacity > 0),
      ).map((p) => [paperPolygon(p, panelVertices(p))])
      for (const ring of breakoutPolygons(l, panel)) {
        if (obstacles.length) {
          outlines.push(...polygonClipping.difference([ring], ...obstacles).map((p) => p[0]))
        } else {
          outlines.push(ring)
        }
      }
    } else if (l.breakout) {
      outlines.push(
        paperPolygon(l, [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]),
      )
    }
  }
  return outlines.map((poly) => poly.map((p) => localPoint(panel, p)))
}
