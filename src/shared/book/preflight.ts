/** 按文字、画格、画稿和审阅状态检查单页输出风险，生成可定位的出稿提示。 */
import polygonClipping, { type MultiPolygon } from 'polygon-clipping'

import type { Project, Layer, Page } from '@/shared/schema/project'
import { area, type Point } from '@/shared/polygon'
import { adoptedPages } from '@/shared/model'
import { visiblePrintLayers } from '@/shared/asset/design-features'
import { paperPolygon } from '@/shared/artwork/breakout'
import { panelVertices } from '@/shared/panel/panel-geometry'
import { dialoguePolygons } from '@/shared/lettering/dialogue'
import { soundCorners, soundGlyphs } from '@/shared/lettering/sound-lettering'
import { balloonOverflows, layoutText } from '@/shared/lettering/text-layout'
import { anchoredLayer } from '@/shared/lettering/tail-anchor'
import { storyLinkIssue } from '@/shared/script/story-links'
import { pendingReview, reviewParts } from '@/shared/review/panel-review'
import { strokeTouchesPanel } from '@/shared/artwork/ink-path'

import { bindingEdge, spineGuide } from './book-spreads'

export type PreflightIssue = {
  /** 用于决定检查方式及定位目标的问题类别。 */
  kind:
    | 'overflow'
    | 'annotation'
    | 'empty-panel'
    | 'gutter'
    | 'story'
    | 'review'
    | 'balloon-tangent'
    | 'balloon-overlap'
  /** 导出检查项所属的页面标识。 */
  pageId: string
  /** 问题图层标识，影响整页时可省略。 */
  layerId?: string
  /** 需要继续处理的批注标识，无关联时省略。 */
  annotationId?: string
  /** 向作者展示的检查提示。 */
  label: string
}
const box: Point[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]

/**
 * 汇总当前页的画格复核进度。
 * @example panelReviewProgress(page)
 */
export const panelReviewProgress = (page: Page) => {
  const visible = visiblePrintLayers(page)
  const panels = visible.filter((l) => l.kind === 'panel')
  const pending = panels.filter((l) => pendingReview(l).length)
  const done = panels.filter(
    (l) => l.panelStatus?.layout && l.panelStatus.art && l.panelStatus.lettering,
  )
  let label = `${done.length}/${panels.length} 格定稿`
  if (!panels.length) {
    if (visible.some((l) => l.kind !== 'group')) {
      label = '整页画稿'
    } else {
      label = page.story ? '剧本待分镜' : '无正稿画格'
    }
  }
  return { label, first: pending[0], count: pending.length }
}

/**
 * 统计页面中各画格的制作完成情况。
 * @example panelProgress(page)
 */
export const panelProgress = (page: Page) => {
  const { label, count } = panelReviewProgress(page)
  return label + (count ? ' · ' + count + ' 格待核' : '')
}
// 宽文字框即使靠近装订线，也可能所有实际字形都处于安全区。
const letteringFootprint = (l: Layer, layout: typeof layoutText): MultiPolygon => {
  if (l.kind === 'balloon' && l.balloonStyle !== 'borderless') {
    return dialoguePolygons({ layer: l }).map((poly) => poly.map((ring) => paperPolygon(l, ring)))
  }
  return glyphFootprint(l, layout)
}

// 台词字形和气泡轮廓分开计算。允许轮廓有意出框，同时保证每行台词完整可见。
/**
 * 根据排版结果计算文字或音效字在图层内占用的轮廓。
 * @example glyphFootprint(l, layout)
 */
export const glyphFootprint = (l: Layer, layout: typeof layoutText): MultiPolygon => {
  const rect = ({
    x,
    y,
    width: w,
    height: h,
  }: {
    x: number
    y: number
    width: number
    height: number
  }): Point[] => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
  const curve = l.soundCurve
  if (curve)
    return soundGlyphs(l, curve).map((g) => {
      const ring = soundCorners(g, curve).map(([x, y]): Point => [x / l.width, y / l.height])
      return [paperPolygon(l, ring)]
    })
  const isBalloon = l.kind === 'balloon'
  const blocks = [{ x: 0, y: 0, width: 1, height: 1, text: l.text }, ...(l.lobes ?? [])]
  return blocks.flatMap((block) => {
    const b = layout({
      layer: l,
      width: block.width * l.width,
      height: block.height * l.height,
      text: block.text,
    })
    return b.extents.flatMap((extent, index) => {
      if (!extent) {
        return []
      }
      const x = isBalloon ? (b.width - extent) / 2 : b.left
      const y = isBalloon ? (b.height - b.lines.length * b.lineHeight) / 2 : b.top
      const column = isBalloon
        ? (b.width - b.size) / 2 + ((b.lines.length - 1) * b.lineHeight) / 2
        : b.width - b.left - b.size
      const ring = l.vertical
        ? rect({
            x: column - index * b.lineHeight,
            y: b.columnTops[index],
            width: b.size,
            height: extent,
          })
        : rect({ x, y: y + (index + 0.8) * b.lineHeight - b.size, width: extent, height: b.size })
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
const nearFrame = ({
  footprint,
  panel,
  page,
  clearance,
}: {
  footprint: MultiPolygon
  panel: Layer
  page: Page
  clearance: number
}) => {
  const frame = paperPolygon(panel, panelVertices(panel))
  return frame.some(([x, y], index) => {
    const [ex, ey] = frame[(index + 1) % frame.length]
    // 沿纸边延伸的画格在该侧没有相邻格缝。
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
      let isNearSegment = false
      for (const [px, py] of ring) {
        const distance = (px - x) * dy - (py - y) * dx
        min = Math.min(min, distance)
        max = Math.max(max, distance)
        const along = (px - x) * dx + (py - y) * dy
        if (Math.hypot(distance, Math.max(0, -along, along - length)) <= clearance) {
          isNearSegment = true
        }
      }
      return isNearSegment && (Math.abs(min) <= clearance || Math.abs(max) <= clearance)
    })
  })
}

const inkArea = (polygons: MultiPolygon) => {
  return polygons.reduce(
    (sum, [outer, ...holes]) =>
      sum + area(outer) - holes.reduce((cut, ring) => cut + area(ring), 0),
    0,
  )
}

const printedBalloon = (layer: Layer, footprint: MultiPolygon) => {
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

/**
 * 对选定页面执行导出前检查，找出画面、边界及排字问题。
 * @example preflight(project, layout, included)
 */
export const preflight = (
  project: Project,
  layout: typeof layoutText = layoutText,
  included?: ReadonlySet<string>,
): PreflightIssue[] => {
  const issues: PreflightIssue[] = []
  for (const page of adoptedPages(project)) {
    if (included && !included.has(page.id)) {
      continue
    }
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
      if (l.kind === 'panel') {
        const pending = pendingReview(l)
        if (pending.length) {
          report('review', pending.map((part) => reviewParts[part]).join('、') + '有改动，待复核')
        }
      }
      if (l.kind === 'panel' && !l.sceneCamera) {
        const polygon = paperPolygon(l, panelVertices(l))
        const isInk = layers.some((art, i) => {
          if (
            (art.parentId && art.parentId !== l.id) ||
            (i < index && l.fill !== 'none' && l.opacity === 1)
          )
            return false
          if (!(
            (art.kind === 'image' && art.assetId) ||
            (art.kind === 'stroke' && art.strokeWidth > 0 && art.points.length > 0) ||
            art.kind === 'effect'
          ))
            return false
          if (art.kind === 'stroke') return strokeTouchesPanel(art, l)
          return polygonClipping.intersection([polygon], [paperPolygon(art, box)]).length > 0
        })
        if (!isInk) {
          report('empty-panel', '漫画格缺少画稿或底图')
        }
      }
      if (l.kind !== 'text' && l.kind !== 'balloon') {
        continue
      }
      if (l.kind === 'balloon' && balloonOverflows(l, layout)) {
        report('overflow', '对白溢出')
      }
      if (l.kind === 'text' && !l.text.trim()) {
        continue
      }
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
        nearFrame({
          footprint,
          panel: parent,
          page,
          clearance: (parent.strokeWidth + layer.strokeWidth) / 2 + 2,
        })
      ) {
        report('balloon-tangent', '气泡轮廓与格框擦边')
      }
      if (parent && !layer.breakout) {
        footprint = polygonClipping.intersection(footprint, [
          paperPolygon(parent, panelVertices(parent)),
        ])
      }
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
    for (const a of page.annotations ?? []) {
      if (a.status !== 'adopted') {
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
    }
  }
  return issues
}
