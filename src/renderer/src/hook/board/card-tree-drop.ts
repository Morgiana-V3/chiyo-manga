/** 处理画布卡片在大纲中的拖放目标与悬停反馈，按放置关系调整节点。 */
import { readonly, ref } from 'vue'

import { isLayerLocked } from '@/shared/layer/layers'
import type { Action } from '@/shared/model'
import { editorFeedback, state, commandService } from '@/renderer/src/service/editor'

import type { BoardItems, CanvasItem } from './board-items'

type InsertCard = Extract<Action, { type: 'layer.insert-card' }>
const hoveredRow = ref<{
  pageId: string
  pageItemId: string
  id: string | null
  placement: InsertCard['placement']
  x: number
  y: number
  assetId: string
  blocked: boolean
}>()

/**
 * 处理卡片在树形列表上的悬停、目标识别和放置。
 * @example useCardTreeDrop(model, isOpen, activate)
 */
export const useCardTreeDrop = (
  model: BoardItems,
  isOpen: () => boolean,
  activate: (item: CanvasItem) => Promise<void>,
) => {
  const hover = (x: number, y: number, assetId: string) => {
    const hit = isOpen() ? document.elementFromPoint(x, y) : null
    const tree = hit && hit.closest<HTMLElement>('[data-tree-page]')
    const card = tree && model.items.value.find((i) => i.id === tree.dataset.treeItem)
    if (!tree || !hit || card?.kind !== 'page' || tree.dataset.treePage !== card.pageId) {
      hoveredRow.value = undefined
      return false
    }
    const row = hit.closest<HTMLElement>('[data-layer-id]')
    const page = model.pageById(card.pageId)
    const target = page?.layers.find((l) => l.id === row?.dataset.layerId)
    let placement: InsertCard['placement'] = 'inside'
    if (row && target) {
      const rect = row.getBoundingClientRect()
      const fraction = (y - rect.top) / rect.height
      if (
        fraction < 0.25 ||
        fraction > 0.75 ||
        (target.kind !== 'panel' && target.kind !== 'group')
      ) {
        placement = fraction <= 0.5 ? 'above' : 'below'
      }
    }
    hoveredRow.value = {
      x,
      y,
      assetId,
      pageItemId: card.id,
      pageId: card.pageId,
      id: target?.id ?? null,
      placement,
      blocked: !!(
        state.value?.busy ||
        card.locked ||
        (target && page && isLayerLocked(page.layers, target))
      ),
    }
    return true
  }
  const drop = async (item: CanvasItem) => {
    const target = hoveredRow.value
    if (!target) return
    if (target.blocked) {
      editorFeedback.notify('目标不可编辑')
      return
    }
    const operationResult = await commandService.execute({
      type: 'layer.insert-card',
      boardId: model.boardId,
      pageId: target.pageId,
      pageItemId: target.pageItemId,
      sourceId: item.id,
      assetId: target.assetId,
      viewId: item.kind === 'image' ? item.viewId : undefined,
      targetId: target.id,
      placement: target.placement,
    })
    const card = model.items.value.find((i) => i.id === target.pageItemId)
    if (operationResult.success && card && state.value?.project.activePageId === target.pageId) {
      await activate(card)
    }
  }
  return {
    hover,
    drop,
    clear: () => {
      hoveredRow.value = undefined
    },
  }
}

const treeHover = readonly(hoveredRow)

export { treeHover }
