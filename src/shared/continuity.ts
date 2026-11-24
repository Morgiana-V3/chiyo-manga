import { z } from 'zod'
import type { Project, Page, Layer } from './model'
import { artworkLayers, isLayerVisible, orderedLayers } from './layers'
import type { Point } from './panel-geometry'

const position = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
const pair = z.tuple([position, position])
export const continuitySchema = z.object({
  sourcePageId: z.string().uuid(),
  sourceId: z.string().uuid(),
  sourcePoints: pair,
  targetPoints: pair,
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  targetHash: z.string().regex(/^[a-f0-9]{64}$/),
  view: z.enum(['sample-art', 'sample-final']),
  note: z.string().trim().min(1).max(1000),
})
export type ContinuityReview = z.infer<typeof continuitySchema>
export type Markers = [Point, Point]
export interface Shot {
  page: Page
  panel: Layer
  label: string
}
export function readingShots(project: Project): Shot[] {
  return project.pages.flatMap((page, i) => {
    const layers = artworkLayers(page.layers, 'final')
    const panels = orderedLayers(layers).filter((l) => {
      if (l.kind !== 'panel' || !isLayerVisible(layers, l)) return false
      for (
        let ancestor: Layer | undefined = l;
        ancestor;
        ancestor = layers.find((p) => p.id === ancestor?.folderId)
      )
        if (ancestor.opacity === 0) return false
      return true
    })
    return panels
      .sort((a, b) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501))
      .map((panel, j) => ({ page, panel, label: `第 ${i + 1} 页 · ${j + 1} · ${panel.name}` }))
  })
}

// A two-point similarity transform retains the drawing's proportions and handedness.
export function alignShots(
  source: Markers,
  target: Markers,
  from: { width: number; height: number },
  to: { width: number; height: number },
) {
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
