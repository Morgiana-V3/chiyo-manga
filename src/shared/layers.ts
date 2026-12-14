import { anchoredLayer } from './tail-anchor'
import type { Layer, Asset, Page } from './model'

export type ArtworkView = 'final' | 'visible' | 'draft' | 'sample-art' | 'sample-final'

export function draftLayerIds(layers: Layer[]): Set<string> {
  const ids = new Set(layers.filter((layer) => layer.draft).map((layer) => layer.id))
  if (!ids.size) return ids
  const children = new Map<string, string[]>()
  for (const layer of layers) {
    for (const parent of [layer.folderId, layer.parentId]) {
      if (!parent) continue
      const entries = children.get(parent)
      if (entries) entries.push(layer.id)
      else children.set(parent, [layer.id])
    }
  }
  // A Set iterator also visits newly added descendants, once per id.
  for (const id of ids) {
    for (const child of children.get(id) ?? []) ids.add(child)
  }
  return ids
}

export function artworkLayers(layers: Layer[], view: ArtworkView): Layer[] {
  if (view === 'visible') return layers
  const drafts = draftLayerIds(layers)
  if (view === 'draft')
    return layers.filter((layer) => layer.kind === 'group' || drafts.has(layer.id))
  if (view === 'sample-art')
    return layers
      .filter((l) => !drafts.has(l.id) && l.kind !== 'text' && l.kind !== 'balloon')
      .map((l) => (l.surfaceText ? { ...l, surfaceText: null } : l))
  return drafts.size ? layers.filter((layer) => !drafts.has(layer.id)) : layers
}

// Canvas hit testing, snapping, reading and preflight must all see the same
// printable layers, including visibility inherited from nested folders.
export function visiblePrintLayers(page: Pick<Page, 'layers'>) {
  const final = artworkLayers(page.layers, 'final')
  const byId = new Map(final.map((l) => [l.id, l]))
  return final.filter((l) => {
    let node: Layer | undefined = l
    while (node) {
      if (!node.visible || node.opacity === 0) return false
      node = node.folderId ? byId.get(node.folderId) : undefined
    }
    return true
  })
}

export function insertPanelArtwork(layers: Layer[], panel: Layer, image: Layer): void {
  const index = layers.reduce(
    (last, entry, i) =>
      entry.parentId === panel.id &&
      entry.kind === 'image' &&
      (entry.folderId ?? null) === (panel.folderId ?? null)
        ? Math.max(last, i)
        : last,
    layers.indexOf(panel),
  )
  layers.splice(index + 1, 0, image)
}

export function childrenOf(layers: Layer[], folderId: string | null = null): Layer[] {
  return layers.filter((layer) => (layer.folderId ?? null) === folderId)
}

export function isLayerLocked(layers: Layer[], layer: Layer): boolean {
  if (layer.locked) {
    return true
  }
  const folder = layers.find((entry) => entry.id === layer.folderId)
  return folder ? isLayerLocked(layers, folder) : false
}

export function isLayerVisible(layers: Layer[], layer: Layer): boolean {
  if (!layer.visible) {
    return false
  }
  const folder = layers.find((entry) => entry.id === layer.folderId)
  return folder ? isLayerVisible(layers, folder) : true
}

export function subtreeIds(layers: Layer[], id: string): Set<string> {
  const ids = new Set([id])
  for (const child of childrenOf(layers, id)) {
    for (const childId of subtreeIds(layers, child.id)) {
      ids.add(childId)
    }
  }
  return ids
}

// Both clipping and folders use absolute paper coordinates. Follow both links once,
// even when the same image is inside a folder and clipped to a panel in that folder.
export function alignedPatches(layers: Layer[], source: Layer) {
  if (source.kind !== 'image' || source.imageMask) return []
  return layers.filter(
    (layer) =>
      layer.kind === 'image' &&
      layer.imageMask &&
      layer.patchSourceId === source.id &&
      layer.parentId === source.parentId &&
      layer.folderId === source.folderId &&
      (['x', 'y', 'width', 'height', 'rotation'] as const).every(
        (key) => layer[key] === source[key],
      ) &&
      JSON.stringify(layer.sourceCrop) === JSON.stringify(source.sourceCrop),
  )
}

export function linkedOriginal(layers: Layer[], patch: Layer) {
  if (!patch.patchSourceId || !patch.imageMask) return
  const source = layers.find((l) => l.id === patch.patchSourceId)
  return source && alignedPatches(layers, source).some((l) => l.id === patch.id)
    ? source
    : undefined
}

export function translationTargets(layers: Layer[], id: string, frameOnly = false) {
  const root = layers.find((entry) => entry.id === id)
  if (!root || isLayerLocked(layers, root)) throw new Error('图层不存在或已锁定')
  const ids = new Set([id])
  for (const patch of alignedPatches(layers, root)) {
    if (isLayerLocked(layers, patch)) throw new Error('请先解锁原稿的修稿层')
    ids.add(patch.id)
  }
  if (root.kind === 'group' || (root.kind === 'panel' && !frameOnly)) {
    for (const parentId of ids) {
      for (const child of layers) {
        if (child.folderId !== parentId && child.parentId !== parentId) continue
        if (isLayerLocked(layers, child)) {
          throw new Error(
            root.kind === 'panel'
              ? '格内有锁定图层。解锁后可以一起移动，按住 Alt 拖动可只移格框'
              : '文件夹内有锁定图层，请先解锁',
          )
        }
        ids.add(child.id)
      }
    }
  }
  return ids
}

export function translateLayers(
  layers: Layer[],
  ids: Set<string>,
  dx: number,
  dy: number,
): Layer[] {
  return layers.map((layer) => {
    if (!ids.has(layer.id)) return layer
    const next = { ...layer, x: layer.x + dx, y: layer.y + dy }
    if (layer.patchSourceId && !ids.has(layer.patchSourceId) && (dx || dy))
      delete next.patchSourceId
    return next
  })
}

// Storage order is back to front, with each folder immediately before its subtree.
export function orderedLayers(layers: Layer[], folderId: string | null = null): Layer[] {
  return childrenOf(layers, folderId).flatMap((layer) => [
    layer,
    ...orderedLayers(layers, layer.id),
  ])
}

export function moveLayer(
  layers: Layer[],
  id: string,
  targetId: string | null,
  placement: 'above' | 'below' | 'inside',
): Layer[] {
  const layer = layers.find((entry) => entry.id === id)
  const target = layers.find((entry) => entry.id === targetId)
  if (!layer || isLayerLocked(layers, layer)) {
    throw new Error('图层不存在或已被文件夹锁定')
  }
  const movingIds = subtreeIds(layers, id)
  if (targetId && (!target || movingIds.has(targetId))) {
    throw new Error('不能移入自身或子文件夹')
  }
  if (target && isLayerLocked(layers, target)) {
    throw new Error('目标图层或文件夹已锁定')
  }
  if (placement === 'inside' && target && target.kind !== 'group') {
    throw new Error('只能拖入文件夹')
  }
  if (!target && placement !== 'inside') {
    throw new Error('排序目标不存在')
  }
  const ordered = orderedLayers(layers)
  const moving = ordered.filter((entry) => movingIds.has(entry.id))
  const remaining = ordered.filter((entry) => !movingIds.has(entry.id))
  layer.folderId = placement === 'inside' ? targetId : (target?.folderId ?? null)
  let index = remaining.length
  if (target) {
    index = remaining.findIndex((entry) => entry.id === target.id)
    if (placement !== 'below') {
      const targetIds = subtreeIds(remaining, target.id)
      while (index < remaining.length && targetIds.has(remaining[index].id)) {
        index += 1
      }
    }
  }
  remaining.splice(index, 0, ...moving)
  return orderedLayers(remaining)
}

export const artworkPasses = ['base', 'frame', 'foreground', 'lettering'] as const
export type ArtworkPass = (typeof artworkPasses)[number]
export function paintsInPass(layer: Layer, pass: ArtworkPass) {
  if (layer.kind === 'group') return true
  if (layer.kind === 'text' || layer.kind === 'balloon') return pass === 'lettering'
  if (layer.kind === 'panel') return pass === 'base' || pass === 'frame'
  if (layer.kind === 'image' && layer.parentId && layer.breakoutMask)
    return pass === 'base' || pass === 'foreground'
  return pass === (layer.breakout ? 'foreground' : 'base')
}

export function resolvedArtwork(page: Page, assets: Asset[], view: ArtworkView) {
  const resolved = artworkLayers(page.layers, view).map((l) => anchoredLayer(page, assets, l))
  const foreground = resolved
    .filter((l) => l.breakout && !l.breakoutMask)
    .map((l) => {
      if (!l.folderId) return l
      let opacity = l.opacity
      for (let folder = l.folderId; folder;) {
        const parent = page.layers.find((p) => p.id === folder)
        if (!parent) break
        opacity *= parent.opacity
        folder = parent.folderId ?? ''
      }
      return {
        ...l,
        folderId: null,
        opacity,
        visible: isLayerVisible(page.layers, l),
        locked: isLayerLocked(page.layers, l),
      }
    })
  return [...resolved.filter((l) => !l.breakout || l.breakoutMask), ...foreground]
}
