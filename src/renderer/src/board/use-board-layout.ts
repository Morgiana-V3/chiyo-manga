import { shallowReactive } from 'vue'
import { execute } from '../editor'
import type { CanvasItem, BoardItems } from './board-items'
import { fitAspect, type BoardBox as Bounds } from './geometry'

export function useBoardLayout(model: BoardItems) {
  const preview = shallowReactive(new Map<string, Bounds>())
  const pendingBounds = shallowReactive(new Map<string, Bounds>())
  function itemBounds(item: CanvasItem): Bounds {
    return preview.get(item.id) ?? pendingBounds.get(item.id) ?? item
  }
  function displayBounds(item: CanvasItem, bounds = itemBounds(item)) {
    return fitAspect(bounds, model.mediaRatio(item))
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
