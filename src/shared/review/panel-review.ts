/** 核对画格各环节的审核状态，在相关内容变化时标出需要再次确认的画格。 */
import type { Layer, Page, Project } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { storyboardView } from '@/shared/board/element'
import { orderedLayers, visiblePrintLayers } from '@/shared/layer/layers'
import { panelVertices, layerPaperPoint } from '@/shared/panel/panel-geometry'
import { readingPanels } from '@/shared/panel/panel-order'
import { speakerName } from '@/shared/lettering/dialogue'
import { paperPolygon } from '@/shared/artwork/breakout'
import { strokeTouchesPanel } from '@/shared/artwork/ink-path'

export const reviewParts = { layout: '分镜', art: '画稿', lettering: '嵌字' } as const
type Part = keyof typeof reviewParts
const parts = Object.keys(reviewParts) as Part[]

/**
 * 列出画格中标记为待复核且尚未确认的项目。
 * @example pendingReview(panel)
 */
export const pendingReview = (panel: Layer) => {
  const status = panel.panelStatus
  return status?.pending?.filter((k) => !status[k]) ?? []
}

/**
 * 切换一项画格完成状态并同步待复核清单。
 * @example nextPanelStatus(panel, key)
 */
export const nextPanelStatus = (panel: Layer, key: Part) => {
  const status = { ...panel.panelStatus, [key]: !panel.panelStatus?.[key] }
  const pending = pendingReview(panel).filter((k) => k !== key)
  if (pending.length) {
    status.pending = pending
  } else {
    delete status.pending
  }
  return status
}

// 两侧轮廓均为凸形，只有共边不算侵入邻格。笔迹取实际墨线范围，不能使用整张纸的范围。
const separated = (a: Point[], b: Point[]) => {
  return a.some(([x, y], i) => {
    const [u, v] = a[(i + 1) % a.length]
    const project = ([px, py]: Point) => (u - x) * (py - y) - (v - y) * (px - x)
    const one = a.map(project)
    const other = b.map(project)
    return Math.max(...one) <= Math.min(...other) || Math.max(...other) <= Math.min(...one)
  })
}
const bounds = (layer: Layer) => {
  let x = 0
  let y = 0
  let right = layer.width
  let bottom = layer.height
  if (layer.kind === 'stroke' && layer.points.length) {
    const pad = layer.strokeWidth / 2
    const xs = layer.points.map((p) => p[0])
    const ys = layer.points.map((p) => p[1])
    x = Math.min(...xs) - pad
    y = Math.min(...ys) - pad
    right = Math.max(...xs) + pad
    bottom = Math.max(...ys) + pad
  }
  return [
    [x, y],
    [right, y],
    [right, bottom],
    [x, bottom],
  ].map(([a, b]) => layerPaperPoint(layer, [a, b]))
}

const members = (page: Page) => {
  const layers = orderedLayers(visiblePrintLayers(page))
  const byId = new Map(layers.map((l) => [l.id, l]))
  const result = layers.flatMap((layer, index) => {
    if (layer.kind === 'group' || layer.kind === 'panel') return []
    const isLettering = layer.kind === 'balloon' || layer.kind === 'text'
    let owner = layer.parentId
    let opacity = layer.opacity
    let folder = byId.get(layer.folderId ?? '')
    while (folder) {
      owner ??= folder.parentId
      opacity *= folder.opacity
      folder = byId.get(folder.folderId ?? '')
    }
    // 图层改名、锁定或关联原句不会改变印刷画面，计算画面状态时排除这些管理字段。
    const visual = JSON.stringify({
      ...layer,
      x: undefined,
      y: undefined,
      opacity,
      folderId: undefined,
      locked: undefined,
      name: undefined,
      notes: undefined,
      prompt: undefined,
      editBrief: undefined,
      referenceIds: undefined,
      imageVersions: undefined,
      regions: undefined,
      continuityReview: undefined,
      panelStatus: undefined,
      speaker: isLettering ? speakerName(layer) : undefined,
    })
    return [{ layer, index, owner, lettering: isLettering, visual, box: bounds(layer) }]
  })
  return { layers, result }
}

const snapshot = (project: Project, page: Page, targets: Set<string>) => {
  const direction = project.binding?.direction ?? 'rtl'
  const { layers, result } = members(page)
  const order = new Map(readingPanels(page, direction).map((p, i) => [p.id, i]))
  const panels = new Map<string, Record<Part, string[]>>()
  for (const [index, panel] of layers.entries()) {
    if (panel.kind !== 'panel' || !targets.has(panel.id)) {
      continue
    }
    const shape = panelVertices(panel)
    const footprint = paperPolygon(panel, shape)
    const clip = [panel.width, panel.height, panel.rotation, shape]
    const layout = [
      JSON.stringify([
        page.width,
        page.height,
        !!page.spread,
        panel.x,
        panel.y,
        clip,
        panel.fill,
        panel.stroke,
        panel.strokeWidth,
        panel.opacity,
        panel.readingOrder,
        order.get(panel.id),
        panel.storyboardTechniques,
        storyboardView(project, page, panel),
        panel.prompt,
        panel.sceneCamera,
      ]),
    ]
    const art: string[] = []
    const lettering: string[] = []
    const crop = JSON.stringify(clip)
    if (panel.sceneCamera) {
      art.push(crop, JSON.stringify(panel.sceneCamera))
    }
    for (const item of result) {
      const { layer, owner, box } = item
      if (owner !== panel.id) {
        if (owner && !layer.breakout && !layer.breakoutMask?.abovePanelIds?.includes(panel.id)) {
          continue
        }
        if (
          !item.lettering &&
          !layer.breakout &&
          item.index < index &&
          panel.fill !== 'none' &&
          panel.opacity === 1
        ) {
          continue
        }
        if (separated(footprint, box) || separated(box, footprint)) {
          continue
        }
        if (layer.kind === 'stroke' && !strokeTouchesPanel(layer, panel)) {
          continue
        }
      }
      // 画格和全部内容一起平移时，变化只属于版式。
      const relative = [layer.x - panel.x, layer.y - panel.y].map((n) => Math.round(n * 1e6))
      const group = item.lettering ? lettering : art
      if (!group.length) {
        group.push(crop)
      }
      group.push(relative.join(','), item.visual)
    }
    panels.set(panel.id, { layout, art, lettering })
  }
  return panels
}

const same = (a: string[], b: string[]) => {
  return a.length === b.length && a.every((part, i) => part === b[i])
}

// 只在事务完成后比较首尾状态。拖动预览、放弃操作和批量编辑中间步骤都不能取消已通过的审阅。
/**
 * 比较修改前后的画面，更新受影响画格的复核状态。
 * @example refreshPanelReviews(before, after, affected)
 */
export const refreshPanelReviews = (before: Project, after: Project, affected?: Set<string>) => {
  const previous = new Map(before.pages.map((p) => [p.id, p]))
  for (const page of after.pages) {
    if (affected && !affected.has(page.id)) {
      continue
    }
    const old = previous.get(page.id)
    if (!old) {
      continue
    }
    const approved = new Map(
      old.layers
        .filter((l) => l.kind === 'panel' && parts.some((k) => l.panelStatus?.[k]))
        .map((l) => [l.id, l.panelStatus!]),
    )
    if (!approved.size) {
      continue
    }
    const targets = new Set(approved.keys())
    const prior = snapshot(before, old, targets)
    const next = snapshot(after, page, targets)
    for (const panel of page.layers) {
      const was = approved.get(panel.id)
      const status = panel.panelStatus
      const a = prior.get(panel.id)
      const b = next.get(panel.id)
      if (!status || !was || !a || !b) {
        continue
      }
      const changed = parts.filter((k) => was[k] && status[k] && !same(a[k], b[k]))
      if (!changed.length) {
        continue
      }
      panel.panelStatus = {
        ...status,
        pending: [...new Set([...pendingReview(panel), ...changed])],
      }
      for (const k of changed) {
        panel.panelStatus[k] = false
      }
    }
  }
}
