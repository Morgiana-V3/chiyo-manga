/** 根据视图与层级解析画稿的绘制顺序、锁定和可见关系，协调画格内的图层操作。 */
import type { Layer, Asset, Page } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { anchoredLayer } from '@/shared/lettering/tail-anchor'

import { draftLayerIds, isLayerVisible } from './layer-visibility'

export type ArtworkView = 'final' | 'visible' | 'draft' | 'sample-art' | 'sample-final'

/**
 * 根据查看模式筛选参与画面绘制的图层。
 * @example artworkLayers(layers, view)
 */
export const artworkLayers = (layers: Layer[], view: ArtworkView): Layer[] => {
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

// 命中、吸附、试读和预检必须看到同一组可印刷图层，包括嵌套文件夹继承的可见性。
/**
 * 取得当前页允许出现在印刷稿上的可见图层。
 * @example visiblePrintLayers(page)
 */
export const visiblePrintLayers = (page: Pick<Page, 'layers'>) => {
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

/**
 * 按画格叠放关系插入新的画稿图层。
 * @example insertPanelArtwork(layers, panel, image)
 */
export const insertPanelArtwork = (layers: Layer[], panel: Layer, image: Layer): void => {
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

/**
 * 取得指定文件夹的直接子层，省略文件夹时读取顶层。
 * @example childrenOf(layers, folderId)
 */
export const childrenOf = (layers: Layer[], folderId: string | null = null): Layer[] => {
  return layers.filter((layer) => (layer.folderId ?? null) === folderId)
}

/**
 * 检查图层或它的上级目录是否被锁定。
 * @example isLayerLocked(layers, layer)
 */
export const isLayerLocked = (layers: Layer[], layer: Layer): boolean => {
  if (layer.locked) {
    return true
  }
  const folder = layers.find((entry) => entry.id === layer.folderId)
  return folder ? isLayerLocked(layers, folder) : false
}

/**
 * 收集图层自身及全部后代的标识。
 * @example subtreeIds(layers, id)
 */
export const subtreeIds = (layers: Layer[], id: string): Set<string> => {
  const ids = new Set([id])
  for (const child of childrenOf(layers, id)) {
    for (const childId of subtreeIds(layers, child.id)) {
      ids.add(childId)
    }
  }
  return ids
}

// 裁切和文件夹都使用绝对纸面坐标。图片在同一文件夹中又被画格裁切时，两条关系各遍历一次。
/**
 * 查找仍与指定原图对齐的修订图层。
 * @example alignedPatches(layers, source)
 */
export const alignedPatches = (layers: Layer[], source: Layer) => {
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

/**
 * 查找修订图层仍然对齐的原图，关联失效时返回 undefined。
 * @example linkedOriginal(layers, patch)
 */
export const linkedOriginal = (layers: Layer[], patch: Layer) => {
  if (!patch.patchSourceId || !patch.imageMask) return
  const source = layers.find((l) => l.id === patch.patchSourceId)
  return source && alignedPatches(layers, source).some((l) => l.id === patch.id)
    ? source
    : undefined
}

/**
 * 按是否只移动格框计算需要一起平移的图层。
 * @example translationTargets({ layers, id, isFrameOnly: true })
 */
export const translationTargets = ({
  layers,
  id,
  isFrameOnly = false,
}: {
  layers: Layer[]
  id: string
  isFrameOnly?: boolean
}) => {
  const root = layers.find((entry) => entry.id === id)
  if (!root || isLayerLocked(layers, root)) {
    throw new UserIssue('图层不存在或已锁定')
  }
  const ids = new Set([id])
  for (const patch of alignedPatches(layers, root)) {
    if (isLayerLocked(layers, patch)) {
      throw new UserIssue('请先解锁原稿的修稿层')
    }
    ids.add(patch.id)
  }
  if (root.kind === 'group' || (root.kind === 'panel' && !isFrameOnly)) {
    for (const parentId of ids) {
      for (const child of layers) {
        if (child.folderId !== parentId && child.parentId !== parentId) {
          continue
        }
        if (isLayerLocked(layers, child)) {
          throw new UserIssue(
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

/**
 * 将指定图层按统一的横向和纵向位移平移。
 * @example translateLayers({ layers, ids, dx: 10, dy: 0 })
 */
export const translateLayers = ({
  layers,
  ids,
  dx,
  dy,
}: {
  layers: Layer[]
  ids: Set<string>
  dx: number
  dy: number
}): Layer[] => {
  return layers.map((layer) => {
    if (!ids.has(layer.id)) return layer
    const next = { ...layer, x: layer.x + dx, y: layer.y + dy }
    if (layer.patchSourceId && !ids.has(layer.patchSourceId) && (dx || dy)) {
      delete next.patchSourceId
    }
    return next
  })
}

// 图层按从后到前的顺序存储，每个文件夹紧接在自己的子树之前。
/**
 * 按文件夹层级展开图层的排列顺序。
 * @example orderedLayers(layers, folderId)
 */
export const orderedLayers = (layers: Layer[], folderId: string | null = null): Layer[] => {
  return childrenOf(layers, folderId).flatMap((layer) => [
    layer,
    ...orderedLayers(layers, layer.id),
  ])
}

/**
 * 将指定图层移动到目标附近或目录内，校验层级是否合法。
 * @example moveLayer({ layers, id, targetId, placement })
 */
export const moveLayer = ({
  layers,
  id,
  targetId,
  placement,
}: {
  layers: Layer[]
  id: string
  targetId: string | null
  placement: 'above' | 'below' | 'inside'
}): Layer[] => {
  const layer = layers.find((entry) => entry.id === id)
  const target = layers.find((entry) => entry.id === targetId)
  if (!layer || isLayerLocked(layers, layer)) {
    throw new UserIssue('图层不存在或已被文件夹锁定')
  }
  const movingIds = subtreeIds(layers, id)
  if (targetId && (!target || movingIds.has(targetId))) {
    throw new UserIssue('不能移入自身或子文件夹')
  }
  if (target && isLayerLocked(layers, target)) {
    throw new UserIssue('目标图层或文件夹已锁定')
  }
  if (placement === 'inside' && target && target.kind !== 'group') {
    throw new UserIssue('只能拖入文件夹')
  }
  if (!target && placement !== 'inside') {
    throw new UserIssue('排序目标不存在')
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

/**
 * 判断图层是否在当前绘制阶段输出。
 * @example paintsInPass(layer, pass)
 */
export const paintsInPass = (layer: Layer, pass: ArtworkPass) => {
  if (layer.kind === 'group') return true
  if (layer.kind === 'text' || layer.kind === 'balloon') return pass === 'lettering'
  if (layer.kind === 'panel') return pass === 'base' || pass === 'frame'
  if (layer.kind === 'image' && layer.parentId && layer.breakoutMask)
    return pass === 'base' || pass === 'foreground'
  return pass === (layer.breakout ? 'foreground' : 'base')
}

/**
 * 按查看模式解析画面图层及其依附关系。
 * @example resolvedArtwork(page, assets, view)
 */
export const resolvedArtwork = (page: Page, assets: Asset[], view: ArtworkView) => {
  const resolved = artworkLayers(page.layers, view).map((l) => anchoredLayer(page, assets, l))
  const foreground = resolved
    .filter((l) => l.breakout && !l.breakoutMask)
    .map((l) => {
      if (!l.folderId) return l
      let opacity = l.opacity
      for (let folder = l.folderId; folder;) {
        const parent = page.layers.find((p) => p.id === folder)
        if (!parent) {
          break
        }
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

export { draftLayerIds, isLayerVisible }
