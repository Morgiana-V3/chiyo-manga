import polygonClipping, { type MultiPolygon } from 'polygon-clipping'
import { adoptedPages, type Project, type Layer, type Page } from './model'
import { bindingEdge, spineGuide } from './book-spreads'
import { visiblePrintLayers } from './design-features'
import { paperPolygon } from './breakout'
import { area, panelVertices, type Point } from './panel-geometry'
import { dialoguePolygons } from './lettering'
import { soundGlyphs } from './sound-lettering'
import { balloonOverflows, layoutText } from './text-layout'
import { anchoredLayer } from './tail-anchor'
import { storyLinkIssue } from './story-links'

export interface PreflightIssue {
  kind:
    | 'overflow'
    | 'annotation'
    | 'empty-panel'
    | 'gutter'
    | 'story'
    | 'balloon-tangent'
    | 'balloon-overlap'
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
  if (l.kind === 'balloon' && l.balloonStyle !== 'borderless') {
    return dialoguePolygons(l).map((poly) => poly.map((ring) => paperPolygon(l, ring)))
  }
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
  const balloon = l.kind === 'balloon'
  const blocks = [{ x: 0, y: 0, width: 1, height: 1, text: l.text }, ...(l.lobes ?? [])]
  return blocks.flatMap((block) => {
    const b = layout(l, block.width * l.width, block.height * l.height, block.text)
    return b.extents.flatMap((extent, index) => {
      if (!extent) {
        return []
      }
      const x = balloon ? (b.width - extent) / 2 : b.left
      const y = balloon ? (b.height - b.lines.length * b.lineHeight) / 2 : b.top
      const column = balloon
        ? (b.width - b.size) / 2 + ((b.lines.length - 1) * b.lineHeight) / 2
        : b.width - b.left - b.size
      const ring = l.vertical
        ? rect(column - index * b.lineHeight, b.top, b.size, extent)
        : rect(x, y + (index + 0.8) * b.lineHeight - b.size, extent, b.size)
      return [
        [
          paperPolygon(
            l,
            ring.map(([px, py]) => [block.x + px / l.width, block.y + py / l.height]),
          ),
        ],
      ]
    })
  })
}
function nearFrame(footprint: MultiPolygon, panel: Layer, page: Page, clearance: number) {
  const frame = paperPolygon(panel, panelVertices(panel))
  return frame.some(([x, y], index) => {
    const [ex, ey] = frame[(index + 1) % frame.length]
    // A frame intentionally running along the paper edge has no adjoining gutter.
    if (
      [0, page.width].some((edge) => Math.abs(x - edge) < 0.01 && Math.abs(ex - edge) < 0.01) ||
      [0, page.height].some((edge) => Math.abs(y - edge) < 0.01 && Math.abs(ey - edge) < 0.01)
    ) {
      return false
    }
    const length = Math.hypot(ex - x, ey - y)
    if (!length) {
      return false
    }
    const dx = (ex - x) / length
    const dy = (ey - y) / length
    return footprint.some(([ring]) => {
      let min = Infinity
      let max = -Infinity
      let nearSegment = false
      for (const [px, py] of ring) {
        const distance = (px - x) * dy - (py - y) * dx
        min = Math.min(min, distance)
        max = Math.max(max, distance)
        const along = (px - x) * dx + (py - y) * dy
        if (Math.hypot(distance, Math.max(0, -along, along - length)) <= clearance) {
          nearSegment = true
        }
      }
      return nearSegment && (Math.abs(min) <= clearance || Math.abs(max) <= clearance)
    })
  })
}

function inkArea(polygons: MultiPolygon) {
  return polygons.reduce(
    (sum, [outer, ...holes]) =>
      sum + area(outer) - holes.reduce((cut, ring) => cut + area(ring), 0),
    0,
  )
}

function printedBalloon(layer: Layer, footprint: MultiPolygon) {
  const points = footprint.flatMap(([outer]) => outer)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return {
    layer,
    footprint,
    size: inkArea(footprint),
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  }
}

export function preflight(
  project: Project,
  layout: typeof layoutText = layoutText,
): PreflightIssue[] {
  const issues: PreflightIssue[] = []
  for (const page of adoptedPages(project)) {
    const layers = visiblePrintLayers(page)
    const edge = bindingEdge(project, page.id)
    const { x: left, width: band } = spineGuide(page, edge)!
    const gutter: Point[] = [
      [left, 0],
      [left + band, 0],
      [left + band, page.height],
      [left, page.height],
    ]
    const balloons: ReturnType<typeof printedBalloon>[] = []
    const paper: Point[] = box.map(([x, y]) => [x * page.width, y * page.height])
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
      if (
        layer.kind === 'balloon' &&
        layer.balloonStyle !== 'borderless' &&
        parent &&
        !layer.breakout &&
        parent.stroke !== 'none' &&
        parent.strokeWidth > 0 &&
        layers.includes(parent) &&
        nearFrame(footprint, parent, page, (parent.strokeWidth + layer.strokeWidth) / 2 + 2)
      ) {
        report('balloon-tangent', '气泡轮廓与格框擦边')
      }
      if (parent && !layer.breakout)
        footprint = polygonClipping.intersection(footprint, [
          paperPolygon(parent, panelVertices(parent)),
        ])
      if (layer.kind === 'balloon' && !layer.lobes?.length && footprint.length) {
        const current = printedBalloon(layer, polygonClipping.intersection(footprint, [paper]))
        const overlaps = balloons.filter((other) => {
          if (
            other.right <= current.left ||
            current.right <= other.left ||
            other.bottom <= current.top ||
            current.bottom <= other.top
          ) {
            return false
          }
          const overlap = inkArea(polygonClipping.intersection(current.footprint, other.footprint))
          return overlap >= Math.max(4, Math.min(current.size, other.size) * 0.1)
        })
        if (overlaps.length) {
          report(
            'balloon-overlap',
            '气泡重叠遮挡 · ' +
              overlaps.map(({ layer }) => layer.text.slice(0, 12) || layer.name).join('、'),
          )
        }
        balloons.push(current)
      }
      if (polygonClipping.intersection(footprint, [gutter]).length) {
        report('gutter', page.spread ? '进入跨页中缝 6 mm 安全带' : '进入装订侧 6 mm 安全带')
      }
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
