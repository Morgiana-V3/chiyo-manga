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
    return layers.filter((l) => !drafts.has(l.id) && l.kind !== 'text' && l.kind !== 'balloon')
  return drafts.size ? layers.filter((layer) => !drafts.has(layer.id)) : layers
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
