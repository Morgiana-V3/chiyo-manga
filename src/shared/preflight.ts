import polygonClipping, { type MultiPolygon } from 'polygon-clipping'
import { adoptedPages, type Project, type Layer, type Page } from './model'
import { bindingEdge, bindingSafetyWidth } from './book-spreads'
import { visiblePrintLayers } from './design-features'
import { paperPolygon } from './breakout'
import { panelVertices, type Point } from './panel-geometry'
import { balloonPolygons } from './balloon-geometry'
import { soundGlyphs } from './sound-lettering'
import { balloonOverflows, layoutText } from './text-layout'
import { anchoredLayer } from './tail-anchor'
import { storyLinkIssue } from './story-links'

export interface PreflightIssue {
  kind: 'overflow' | 'annotation' | 'empty-panel' | 'gutter' | 'story'
  pageId: string
  layerId?: string
  annotationId?: string
  label: string
}
const box: Point[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]
export function panelProgress(page: Page) {
  const panels = visiblePrintLayers(page).filter((l) => l.kind === 'panel')
  const done = panels.filter(
    (l) => l.panelStatus?.layout && l.panelStatus.art && l.panelStatus.lettering,
  )
  return `${done.length}/${panels.length} 格定稿`
}
// A wide text box may reach the fold even when every printed glyph is safe.
function letteringFootprint(l: Layer, layout: typeof layoutText): MultiPolygon {
  if (l.kind === 'balloon')
    return balloonPolygons(l).map((poly) => poly.map((ring) => paperPolygon(l, ring)))
  const rect = (x: number, y: number, w: number, h: number): Point[] => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
  if (l.soundCurve)
    return soundGlyphs(l, l.soundCurve).map((g) => {
      const half = g.size / 2 + l.soundCurve!.outline
      const a = (g.angle * Math.PI) / 180
      const ring = rect(-half, -half, 2 * half, 2 * half).map(([x, y]): Point => [
        (g.x + x * Math.cos(a) - y * Math.sin(a)) / l.width,
        (g.y + x * Math.sin(a) + y * Math.cos(a)) / l.height,
      ])
      return [paperPolygon(l, ring)]
    })
  const b = layout(l)
  return b.extents.flatMap((extent, i) => {
    if (!extent) return []
    const ring = l.vertical
      ? rect(b.width - b.left - b.size - i * b.lineHeight, b.top, b.size, extent)
      : rect(b.left, b.top + (i + 0.8) * b.lineHeight - b.size, extent, b.size)
    return [
      [
        paperPolygon(
          l,
          ring.map(([x, y]) => [x / l.width, y / l.height]),
        ),
      ],
    ]
  })
}
export function preflight(
  project: Project,
  layout: typeof layoutText = layoutText,
): PreflightIssue[] {
  const issues: PreflightIssue[] = []
  for (const page of adoptedPages(project)) {
    const layers = visiblePrintLayers(page)
    const edge = bindingEdge(project, page.id)
    const band = bindingSafetyWidth(page)
    const left = edge === 'left' ? 0 : page.width - band
    const gutter: Point[] = [
      [left, 0],
      [left + band, 0],
      [left + band, page.height],
      [left, page.height],
    ]
    const panels = page.layers.filter((l) => l.kind === 'panel')
    for (const [index, l] of layers.entries()) {
      const report = (kind: PreflightIssue['kind'], message: string) =>
        issues.push({
          kind,
          pageId: page.id,
          layerId: l.id,
          label: page.name + ' · ' + l.name + ' · ' + message,
        })
      if (l.kind === 'panel' && !l.sceneCamera) {
        const polygon = paperPolygon(l, panelVertices(l))
        const ink = layers.some((art, i) => {
          if (
            (art.parentId && art.parentId !== l.id) ||
            (i < index && l.fill !== 'none' && l.opacity === 1)
          )
            return false
          if (!(
            (art.kind === 'image' && art.assetId) ||
            (art.kind === 'stroke' && art.points.length > 1) ||
            art.kind === 'effect'
          ))
            return false
          if (art.kind === 'stroke') {
            const xs = art.points.map((p) => p[0])
            const ys = art.points.map((p) => p[1])
            const r = art.strokeWidth / 2
            const xs0 = Math.min(...xs) - r
            const xs1 = Math.max(...xs) + r
            const ys0 = Math.min(...ys) - r
            const ys1 = Math.max(...ys) + r
            const rect: Point[] = [
              [xs0, ys0],
              [xs1, ys0],
              [xs1, ys1],
              [xs0, ys1],
            ]
            return (
              polygonClipping.intersection(
                [polygon],
                [
                  paperPolygon(
                    art,
                    rect.map(([x, y]) => [x / art.width, y / art.height]),
                  ),
                ],
              ).length > 0
            )
          }
          return polygonClipping.intersection([polygon], [paperPolygon(art, box)]).length > 0
        })
        if (!ink) report('empty-panel', '漫画格缺少画稿或底图')
      }
      if (l.kind !== 'text' && l.kind !== 'balloon') continue
      if (l.kind === 'balloon' && balloonOverflows(l, layout)) report('overflow', '对白溢出')
      if (l.kind === 'text' && !l.text.trim()) continue
      const layer = anchoredLayer(page, project.assets, l)
      let footprint = letteringFootprint(layer, layout)
      const parent = panels.find((p) => p.id === layer.parentId)
      if (parent && !layer.breakout)
        footprint = polygonClipping.intersection(footprint, [
          paperPolygon(parent, panelVertices(parent)),
        ])
      if (polygonClipping.intersection(footprint, [gutter]).length)
        report('gutter', '进入装订侧 6 mm 安全带')
    }
    for (const link of page.storyLinks ?? []) {
      const issue = storyLinkIssue(page, link)
      if (issue) {
        issues.push({
          kind: 'story',
          pageId: page.id,
          layerId: link.targetId,
          label: page.name + ' · ' + issue,
        })
      }
    }
    for (const a of page.annotations ?? [])
      if (a.status !== 'adopted')
        issues.push({
          kind: 'annotation',
          pageId: page.id,
          annotationId: a.id,
          label:
            page.name +
            ` · 批注 ${a.index} · ` +
            { draft: '未处理', queued: '排队中', running: '处理中', ready: '待审', failed: '失败' }[
              a.status
            ],
        })
  }
  return issues
}
