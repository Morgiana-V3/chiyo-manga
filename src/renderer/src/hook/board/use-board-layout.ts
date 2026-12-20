/** 计算节点外框、分组边界和连线路径，为画布渲染与命中测试提供几何信息。 */
import { shallowReactive } from 'vue'

import { fitAspect, generatedCardHeight } from '@/shared/board/element'
import { fitPortalBounds } from '@/shared/board/board-portals'
import { commandService } from '@/renderer/src/service/editor'
import { outputAsset } from '@/renderer/src/service/agent'
import type { BoardBox as Bounds } from '@/renderer/src/service/board'

import type { CanvasItem, BoardItems } from './board-items'

/**
 * 根据节点内容计算画布布局和占位范围。
 * @example useBoardLayout(model)
 */
export const useBoardLayout = (model: BoardItems) => {
  const preview = shallowReactive(new Map<string, Bounds>())
  const pendingBounds = shallowReactive(new Map<string, Bounds>())
  const itemBounds = (item: CanvasItem): Bounds => {
    const pending = preview.get(item.id) ?? pendingBounds.get(item.id)
    if (pending) {
      return pending
    }
    if ('recipe' in item) {
      const id = outputAsset(item)
      const image = id && model.assetById(id)
      if (image) {
        // 旧卡片和撤销快照中可能仍是生图之前的高度。
        return { ...item, height: generatedCardHeight(item.width, image) }
      }
    }
    return item
  }
  const displayBounds = (item: CanvasItem, bounds = itemBounds(item)) => {
    const source = model.mediaSource(item)
    if (!source) {
      return bounds
    }
    if (item.kind === 'portal') return fitPortalBounds(bounds, source)
    // 适配后的图像高度可能已取整或受限，卡片宽度以存档值为准。
    if (item.kind === 'image' && bounds.height === generatedCardHeight(bounds.width, source)) {
      return bounds
    }
    return fitAspect(bounds, source.width / source.height)
  }

  const commit = async (starts: ReadonlyMap<string, Bounds>): Promise<void> => {
    const changed = new Map<string, Bounds>()
    for (const [id, bounds] of preview) {
      const start = starts.get(id)!
      if (
        bounds.x !== start.x ||
        bounds.y !== start.y ||
        bounds.width !== start.width ||
        bounds.height !== start.height
      ) {
        changed.set(id, bounds)
        pendingBounds.set(id, bounds)
      }
    }
    preview.clear()
    if (!changed.size) {
      return
    }
    try {
      await commandService.execute({
        type: 'board.edit',
        boardId: model.boardId,
        actions: [...changed].map(([id, patch]) => ({ type: 'board.item.update', id, patch })),
      })
    } finally {
      for (const [id, bounds] of changed) {
        if (pendingBounds.get(id) === bounds) {
          pendingBounds.delete(id)
        }
      }
    }
  }

  return { preview, displayBounds, itemBounds, commit }
}

export type BoardLayout = ReturnType<typeof useBoardLayout>
