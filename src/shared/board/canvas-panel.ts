/** 核对画格内可用于修订的可见画稿，并为返图确定不会遮住对白的插入位置。 */
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'

import type { Layer, Page } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'
import { isLayerLocked, isLayerVisible, orderedLayers, subtreeIds } from '@/shared/layer/layers'
import { paperPoint } from '@/shared/lettering/tail-anchor'
import { localPoint, panelVertices } from '@/shared/panel/panel-geometry'

// 为新图层预留安全层位。空笔画层仍可能继续绘制，因此按整个可编辑范围参与检查。
const touchesPanel = (layer: Layer, panel: Layer) => {
  const pad = layer.kind === 'stroke' ? layer.strokeWidth / 2 : 0
  const right = layer.width + pad
  const bottom = layer.height + pad
  const corners: Point[] = [
    [-pad, -pad],
    [right, -pad],
    [right, bottom],
    [-pad, bottom],
  ]
  const points = corners.map((p) => localPoint(panel, paperPoint(layer, p)))
  return (
    Math.max(...points.map(([x]) => x)) > 0 &&
    Math.min(...points.map(([x]) => x)) < panel.width &&
    Math.max(...points.map(([, y]) => y)) > 0 &&
    Math.min(...points.map(([, y]) => y)) < panel.height
  )
}

const panelInk = (page: Page, panel: Layer) => {
  const ordered = orderedLayers(page.layers)
  const byId = new Map(ordered.map((l) => [l.id, l]))
  const inScope = (layer: Layer): boolean => {
    let entry: Layer | undefined = layer
    while (entry) {
      if (!entry.visible || !entry.opacity || (entry.parentId && entry.parentId !== panel.id))
        return false
      entry = entry.folderId ? byId.get(entry.folderId) : undefined
    }
    return true
  }
  const ink = ordered.filter(
    (l) =>
      (l.kind === 'image' || l.kind === 'stroke' || l.kind === 'effect') &&
      inScope(l) &&
      touchesPanel(l, panel),
  )
  return { ordered, ink, byId }
}

/**
 * 为批注修订图寻找能保留画格叠放关系的插入位置。
 * @example annotationRevisionSlot(page, panel)
 */
export const annotationRevisionSlot = (page: Page, panel: Layer) => {
  const { ordered, ink } = panelInk(page, panel)
  return revisionSlot(ordered, ink, panel)
}

/**
 * 提取可用于画布取景的画格内容，拒绝不可见或锁定的格框。
 * @example canvasPanelSource(page, panel)
 */
export const canvasPanelSource = (page: Page, panel: Layer) => {
  if (
    panel.kind !== 'panel' ||
    !isLayerVisible(page.layers, panel) ||
    isLayerLocked(page.layers, panel)
  ) {
    throw new UserIssue('请选择可见且未锁定的格框')
  }
  const { ordered, ink, byId } = panelInk(page, panel)
  const ids = new Set([panel.id, ...ink.map((l) => l.id)])
  for (const id of ids) {
    const folder = byId.get(id)?.folderId
    if (folder) {
      ids.add(folder)
    }
  }
  // 画格边线仍需独立编辑，不能烘入生成的墨稿。
  const layers = ordered
    .filter((l) => ids.has(l.id))
    .map((l) => (l.id === panel.id && !l.sceneCamera ? { ...l, strokeWidth: 0 } : l))
  const sourcePage = { ...page, layers }
  const geometry = [
    page.width,
    page.height,
    page.dpi,
    page.approvedDraft?.styleId,
    page.approvedDraft?.toneLpi,
    panel.x,
    panel.y,
    panel.width,
    panel.height,
    panel.rotation,
    panelVertices(panel),
  ]
  // 修订说明和图层名等元数据不改变实际送修的画面。
  const visual = layers.map((l) => ({
    ...l,
    name: undefined,
    editBrief: undefined,
    panelStatus: undefined,
    referenceIds: undefined,
    prompt: undefined,
    readingOrder: undefined,
    regions: undefined,
    continuityReview: undefined,
  }))
  const signature = bytesToHex(sha256(JSON.stringify([geometry, visual])))
  const afterId = revisionSlot(ordered, ink, panel)
  return { sourcePage, signature, afterId }
}

// 普通返图放在目标框墨稿上方。透明裁片可能盖到现有台词，其返图应放回扫描底图附近。
const revisionSlot = (ordered: Layer[], ink: Layer[], panel: Layer): string => {
  const sources = new Set(ink.map((l) => l.id))
  const bases = ordered.filter((l) => sources.has(l.id) || (l.id === panel.id && panel.opacity > 0))
  let top = bases.at(-1) ?? panel
  const first = ordered.indexOf(bases[0] ?? panel)
  while ((top.folderId ?? null) !== (panel.folderId ?? null)) {
    const folder = ordered.find((l) => l.id === top.folderId)
    // 嵌套透明格框的底图可能来自另一支图层树。
    if (!folder && ordered.indexOf(top) < ordered.indexOf(panel)) {
      top = panel
      break
    }
    if (!folder) {
      throw new UserIssue('上方墨稿与格框分属不同文件夹，请将它们放到同一文件夹再修订')
    }
    top = folder
  }
  const subtree = subtreeIds(ordered, top.id)
  const lastIndex = ordered.reduce(
    (last, l, i) => (subtree.has(l.id) ? i : last),
    ordered.indexOf(top),
  )
  const isConflicts = ordered.slice(first, lastIndex + 1).some(
    (l) =>
      l.id !== panel.id &&
      l.kind !== 'group' &&
      !sources.has(l.id) &&
      l.opacity > 0 &&
      isLayerVisible(ordered, l) &&
      // 尾巴、连体气泡和曲线文字可能超出文字图层的矩形范围。
      (l.kind === 'balloon' || l.kind === 'text'
        ? !l.parentId || l.parentId === panel.id || touchesPanel(l, panel)
        : touchesPanel(l, panel)),
  )
  if (isConflicts) {
    throw new UserIssue('正文或相邻画格夹在来源墨稿之间，请将需保留的前景移到墨稿上方')
  }
  return top.id
}
