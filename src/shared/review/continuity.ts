/** 按书稿读序列出可见画格，用前后镜头的两对标记点计算对齐变换。 */
import type { Project, Page, Layer } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { artworkLayers, isLayerVisible, orderedLayers } from '@/shared/layer/layers'

export type Markers = [Point, Point]
type Shot = {
  page: Page
  panel: Layer
  label: string
}

/**
 * 按书稿阅读顺序列出可见画格镜头。
 * @example readingShots(project)
 */
export const readingShots = (project: Project): Shot[] => {
  return project.pages.flatMap((page, i) => {
    const layers = artworkLayers(page.layers, 'final')
    const panels = orderedLayers(layers).filter((l) => {
      if (l.kind !== 'panel' || !isLayerVisible(layers, l)) return false
      for (
        let ancestor: Layer | undefined = l;
        ancestor;
        ancestor = layers.find((p) => p.id === ancestor?.folderId)
      ) {
        if (ancestor.opacity === 0) return false
      }
      return true
    })
    return panels
      .sort((a, b) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501))
      .map((panel, j) => ({ page, panel, label: `第 ${i + 1} 页 · ${j + 1} · ${panel.name}` }))
  })
}

// 两点确定的相似变换可以保留原图比例与左右朝向。
/**
 * 按两张画面中的对应标记点计算对齐变换矩阵。
 * @example alignShots({ source, target, from, to })
 */
export const alignShots = ({
  source,
  target,
  from,
  to,
}: {
  source: Markers
  target: Markers
  from: { width: number; height: number }
  to: { width: number; height: number }
}) => {
  const pixels = (points: Markers, box: { width: number; height: number }) =>
    points.map(([x, y]) => [x * box.width, y * box.height])
  const [p, q] = pixels(source, from)
  const [r, s] = pixels(target, to)
  const u = q[0] - p[0]
  const v = q[1] - p[1]
  const x = s[0] - r[0]
  const y = s[1] - r[1]
  const length = u * u + v * v
  if (length < 4 || x * x + y * y < 4) return
  const a = (u * x + v * y) / length
  const b = (u * y - v * x) / length
  return [a, b, -b, a, r[0] - a * p[0] + b * p[1], r[1] - b * p[0] - a * p[1]]
}

export { type ContinuityReview } from '@/shared/schema/layer-effects'
