/** 在整册出稿前核对页序、画稿及版本状态，将需要检查的事项关联到具体页面。 */
import polygonClipping, { type MultiPolygon } from 'polygon-clipping'

import type { Layer, Page, Project } from '@/shared/schema/project'
import { area, type Point } from '@/shared/polygon'
import { paperPolygon } from '@/shared/artwork/breakout'
import { visiblePrintLayers } from '@/shared/asset/design-features'
import { isLayerVisible, resolvedArtwork } from '@/shared/layer/layers'
import { letteringParts } from '@/shared/lettering/dialogue'
import { publicationPages } from '@/shared/model'
import { panelVertices } from '@/shared/panel/panel-geometry'
import type { PressGeometry } from '@/shared/export/print-edition'
import { imageViewport } from '@/shared/artwork/regions'
import { scriptIndex } from '@/shared/script/script-entries'
import { linkedScriptPosition } from '@/shared/script/story-links'
import { layoutText } from '@/shared/lettering/text-layout'

import { folioLabel } from './book-spreads'
import { glyphFootprint, preflight, type PreflightIssue } from './preflight'

export type BookCheck = {
  /** 检查项所属的制作环节。 */
  group: '文字' | '画格' | '装订' | '剧本' | '批注' | '出稿' | '定稿'
  /** 供作者识别书稿位置的页码标签。 */
  folio: string
  /** 需要作者核对的具体内容。 */
  label: string
  /** 关联图层标识，整页问题可省略。 */
  layerId?: string
  /** 需要定位的页面标识。 */
  pageId: string
  /** 关联批注的标识，无关联时省略。 */
  annotationId?: string
}
const groups: Record<PreflightIssue['kind'], BookCheck['group']> = {
  overflow: '文字',
  'balloon-overlap': '文字',
  'balloon-tangent': '文字',
  'empty-panel': '画格',
  gutter: '装订',
  story: '剧本',
  review: '定稿',
  annotation: '批注',
}

const outsidePaper = (ink: MultiPolygon, width: number, height: number) => {
  return ink.some(([ring]) =>
    ring.some(([x, y]) => x < -0.5 || x > width + 0.5 || y < -0.5 || y > height + 0.5),
  )
}

const clippedByPanel = (ink: MultiPolygon, clip: Point[]) => {
  return ink.some(([ring]) =>
    polygonClipping.difference([ring], [clip]).some(([outer]) => Math.abs(area(outer)) > 1),
  )
}

const clippedByTrim = (ink: MultiPolygon, geometry: PressGeometry) => {
  const g = geometry
  const scale = 25.4 / g.effectiveDpi
  return ink.some(([ring]) =>
    ring.some(([x, y]) => {
      const px = g.x + x * scale - g.trimX
      const py = g.y + y * scale - g.trimX
      return px < -0.01 || py < -0.01 || px > g.trimW + 0.01 || py > g.trimH + 0.01
    }),
  )
}

// 只检查已经使用剧本排字的页面。单纯的参考故事或画面分镜并不要求印出所有引语。
const checkUnplacedLines = (page: Page, visible: Layer[]) => {
  const links = page.storyLinks?.filter((link) => link.mode !== 'visual')
  if (!links?.some((link) => link.scriptSpeaker !== undefined)) return
  const offsets = new Set(links.map((link) => linkedScriptPosition(page, link)))
  // 改写台词的来源尚未匹配时优先提示锚点问题，确认后再统计。
  if (offsets.has(-1)) return
  const rows = scriptIndex(page).rows.filter((row) => !offsets.has(row.from))
  if (!rows.length) return

  // 手工排字按实际印出的次数逐一抵扣，同一处只计一次。
  const targets = new Set(links.map((link) => link.targetId))
  const manual = new Map<string, number>()
  const normalize = (text: string) => text.replace(/[\r\n]/gu, '').trim()
  for (const layer of visible) {
    if (targets.has(layer.id) || (layer.kind !== 'text' && layer.kind !== 'balloon')) {
      continue
    }
    for (const part of letteringParts(layer)) {
      const key = normalize(part)
      manual.set(key, (manual.get(key) ?? 0) + 1)
    }
  }
  const pending = rows.filter((row) => {
    const key = normalize(row.text)
    const n = manual.get(key) ?? 0
    if (!n) return true
    manual.set(key, n - 1)
    return false
  })
  if (!pending.length) return
  const text = Array.from(normalize(pending[0].text))
  const excerpt = text.slice(0, 16).join('') + (text.length > 16 ? '…' : '')
  return `有 ${pending.length} 句剧本可能未上页 · 「${excerpt}」`
}

/**
 * 检查书稿排版和待输出范围，按需追加印刷检查。
 * @example checkManuscript({ project, layout, included, press })
 */
export const checkManuscript = ({
  project,
  layout = layoutText,
  included,
  press,
}: {
  project: Project
  layout?: typeof layoutText
  included?: ReadonlySet<string>
  press?: ReadonlyMap<string, PressGeometry>
}): BookCheck[] => {
  const original = new Map<string, PreflightIssue[]>()
  for (const issue of preflight(project, layout, included)) {
    const list = original.get(issue.pageId) ?? []
    list.push(issue)
    original.set(issue.pageId, list)
  }
  const results: BookCheck[] = []
  for (const { page, start, end } of publicationPages(project)) {
    if (included && !included.has(page.id)) {
      continue
    }
    const folio = folioLabel(start, end)
    const add = ({
      group,
      label,
      layerId,
      annotationId,
    }: {
      group: BookCheck['group']
      label: string
      layerId?: string
      annotationId?: string
    }) => results.push({ group, label, layerId, annotationId, folio, pageId: page.id })
    for (const issue of original.get(page.id) ?? []) {
      const prefix = page.name + ' · '
      const label = issue.label.startsWith(prefix) ? issue.label.slice(prefix.length) : issue.label
      add({
        group: groups[issue.kind],
        label,
        layerId: issue.layerId,
        annotationId: issue.annotationId,
      })
    }

    const visible = visiblePrintLayers(page)
    const unplaced = checkUnplacedLines(page, visible)
    if (unplaced) {
      add({ group: '剧本', label: unplaced })
    }
    const geometry = press?.get(page.id)
    if (!visible.some((l) => l.kind !== 'group')) {
      add({ group: '出稿', label: '本页没有可见的正稿内容' })
    }
    const byId = new Map(page.layers.map((l) => [l.id, l]))
    for (const layer of visible) {
      if (layer.kind !== 'balloon' && layer.kind !== 'text') {
        continue
      }
      const parts = letteringParts(layer)
      const warn = (message: string) =>
        add({ group: '文字', label: layer.name + ' · ' + message, layerId: layer.id })
      if (parts.some((part) => !part.trim())) {
        warn(parts.length > 1 ? '连体气泡含空白段落' : '没有填写文字')
      }
      if (!parts.some((part) => part.trim())) {
        continue
      }
      if (layer.kind === 'text' && !layer.soundCurve && layout({ layer }).overflow) {
        warn('文字超出排字区域')
      }
      const ink = glyphFootprint(layer, layout)
      if (outsidePaper(ink, page.width, page.height)) {
        warn('文字超出纸边')
      } else if (geometry && clippedByTrim(ink, geometry)) {
        warn('净裁可能切到文字')
      }

      if (layer.breakout) {
        continue
      }
      let clipLayer: typeof layer | undefined = layer
      while (clipLayer) {
        const frame = clipLayer.parentId && byId.get(clipLayer.parentId)
        if (frame && clippedByPanel(ink, paperPolygon(frame, panelVertices(frame)))) {
          warn('文字可能被格框裁掉')
          break
        }
        clipLayer = clipLayer.folderId ? byId.get(clipLayer.folderId) : undefined
      }
    }

    if (!geometry) {
      continue
    }
    if (geometry.effectiveDpi < 300 - 0.5) {
      add({
        group: '出稿',
        label: '成品有效分辨率约 ' + Math.round(geometry.effectiveDpi) + ' DPI',
      })
    }
    for (const layer of resolvedArtwork(page, project.assets, 'final')) {
      if (layer.kind !== 'image' || !layer.opacity || !isLayerVisible(page.layers, layer)) {
        continue
      }
      const asset = project.assets.find((a) => a.id === layer.assetId)
      if (!asset) {
        continue
      }
      const viewport = imageViewport(layer, asset)
      const scale = Math.max(layer.width / viewport.width, layer.height / viewport.height)
      const dpi = Math.min(geometry.effectiveDpi, geometry.effectiveDpi / scale)
      if (dpi < 300 - 0.5 && dpi < geometry.effectiveDpi - 0.5) {
        add({
          group: '出稿',
          label: layer.name + ' · 画稿约 ' + Math.round(dpi) + ' DPI',
          layerId: layer.id,
        })
      }
    }
  }
  return results
}
