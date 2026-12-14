import { fitAspect, generatedCardHeight } from '../../../shared/board'
import { fitPortalBounds } from '../../../shared/board-portals'
import { outputAsset } from './nai-v5'
import { shallowReactive } from 'vue'
import { execute } from '../editor'
import type { CanvasItem, BoardItems } from './board-items'
import type { BoardBox as Bounds } from './geometry'

export function useBoardLayout(model: BoardItems) {
  const preview = shallowReactive(new Map<string, Bounds>())
  const pendingBounds = shallowReactive(new Map<string, Bounds>())
  function itemBounds(item: CanvasItem): Bounds {
    const pending = preview.get(item.id) ?? pendingBounds.get(item.id)
    if (pending) {
      return pending
    }
    if ('recipe' in item) {
      const id = outputAsset(item)
      const image = id && model.assetById(id)
      if (image) {
        // Older saved cards and undo snapshots can still carry the pre-generation height.
        return { ...item, height: generatedCardHeight(item.width, image) }
      }
    }
    return item
  }
  function displayBounds(item: CanvasItem, bounds = itemBounds(item)) {
    const source = model.mediaSource(item)
    if (!source) {
      return bounds
    }
    if (item.kind === 'portal') return fitPortalBounds(bounds, source)
    // Fitted images can have a rounded or clamped height. Preserve the stored card width.
    if (item.kind === 'image' && bounds.height === generatedCardHeight(bounds.width, source)) {
      return bounds
    }
    return fitAspect(bounds, source.width / source.height)
  }

  async function commit(starts: ReadonlyMap<string, Bounds>): Promise<void> {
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
      await execute({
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
