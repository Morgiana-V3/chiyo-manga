/** 汇总底稿层标识并逐级检查父文件夹的可见状态，供图层与气泡锚点共用。 */
import type { Layer } from '@/shared/schema/project'

/**
 * 收集草稿以及递归依附于草稿的目录和裁切图层。
 * @example const drafts = draftLayerIds(page.layers)
 */
export const draftLayerIds = (layers: Layer[]): Set<string> => {
  const ids = new Set(layers.filter((layer) => layer.draft).map((layer) => layer.id))
  if (!ids.size) return ids
  const children = new Map<string, string[]>()
  for (const layer of layers) {
    for (const parent of [layer.folderId, layer.parentId]) {
      if (!parent) {
        continue
      }
      const entries = children.get(parent)
      if (entries) {
        entries.push(layer.id)
      } else {
        children.set(parent, [layer.id])
      }
    }
  }
  // 遍历集合时新加入的子项也会被访问，每个编号只展开一次。
  for (const id of ids) {
    for (const child of children.get(id) ?? []) {
      ids.add(child)
    }
  }
  return ids
}

/**
 * 判断图层本身及其上级目录是否均可见。
 * @example isLayerVisible(page.layers, layer)
 */
export const isLayerVisible = (layers: Layer[], layer: Layer): boolean => {
  if (!layer.visible) {
    return false
  }
  const folder = layers.find((entry) => entry.id === layer.folderId)
  return folder ? isLayerVisible(layers, folder) : true
}
