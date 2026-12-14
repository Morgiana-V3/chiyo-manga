import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { isLayerLocked, isLayerVisible, orderedLayers, subtreeIds } from './layers'
import type { Layer, Page } from './model'
import { paperPoint } from './tail-anchor'
import { localPoint, panelVertices, type Point } from './panel-geometry'

// This check reserves a safe insertion slot in the layer stack. An empty
// stroke layer can receive ink later, so include its entire editable bounds.
function touchesPanel(layer: Layer, panel: Layer) {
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

function panelInk(page: Page, panel: Layer) {
  const ordered = orderedLayers(page.layers)
  const byId = new Map(ordered.map((l) => [l.id, l]))
  function inScope(layer: Layer): boolean {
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

export function annotationRevisionSlot(page: Page, panel: Layer) {
  const { ordered, ink } = panelInk(page, panel)
  return revisionSlot(ordered, ink, panel)
}

export function canvasPanelSource(page: Page, panel: Layer) {
  if (
    panel.kind !== 'panel' ||
    !isLayerVisible(page.layers, panel) ||
    isLayerLocked(page.layers, panel)
  )
    throw new Error('请选择可见且未锁定的格框')
  const { ordered, ink, byId } = panelInk(page, panel)
  const ids = new Set([panel.id, ...ink.map((l) => l.id)])
  for (const id of ids) {
    const folder = byId.get(id)?.folderId
    if (folder) ids.add(folder)
  }
  // The frame remains editable; its border must not be baked into the generated ink.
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
  // Metadata such as the edit brief or a renamed layer does not change the ink submitted for editing.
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

// Place a sibling of the target frame above its ink. A transparent crop frame
// can sit above existing text; its revision belongs down beside the source scan.
function revisionSlot(ordered: Layer[], ink: Layer[], panel: Layer): string {
  const sources = new Set(ink.map((l) => l.id))
  const bases = ordered.filter((l) => sources.has(l.id) || (l.id === panel.id && panel.opacity > 0))
  let top = bases.at(-1) ?? panel
  const first = ordered.indexOf(bases[0] ?? panel)
  while ((top.folderId ?? null) !== (panel.folderId ?? null)) {
    const folder = ordered.find((l) => l.id === top.folderId)
    // A source underneath a nested transparent frame can be sampled from a different branch.
    if (!folder && ordered.indexOf(top) < ordered.indexOf(panel)) {
      top = panel
      break
    }
    if (!folder) throw new Error('上方墨稿与格框分属不同文件夹，请将它们放到同一文件夹再修订')
    top = folder
  }
  const subtree = subtreeIds(ordered, top.id)
  const lastIndex = ordered.reduce(
    (last, l, i) => (subtree.has(l.id) ? i : last),
    ordered.indexOf(top),
  )
  const conflicts = ordered.slice(first, lastIndex + 1).some(
    (l) =>
      l.id !== panel.id &&
      l.kind !== 'group' &&
      !sources.has(l.id) &&
      l.opacity > 0 &&
      isLayerVisible(ordered, l) &&
      // Lettering can extend beyond the layer rectangle (tails, lobes and curved type).
      (l.kind === 'balloon' || l.kind === 'text'
        ? !l.parentId || l.parentId === panel.id || touchesPanel(l, panel)
        : touchesPanel(l, panel)),
  )
  if (conflicts) throw new Error('正文或相邻画格夹在来源墨稿之间，请将需保留的前景移到墨稿上方')
  return top.id
}
