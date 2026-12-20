/** 按当前选区的外接框计算对齐和等距分布后的节点位置。 */
import { enclosingBox, type BoardBox } from './board-geometry'

export type LayoutAxis = 'x' | 'y'
export type LayoutMode = 'start' | 'center' | 'end' | 'distribute'
type LayoutItem = BoardBox & { id: string; locked?: boolean }
type PositionUpdate = { id: string; patch: { x?: number; y?: number } }

/**
 * 按指定轴和对齐方式计算选中节点的位置更新。
 * @example selectionLayout(items, axis, mode)
 */
export const selectionLayout = (
  items: readonly LayoutItem[],
  axis: LayoutAxis,
  mode: LayoutMode,
): PositionUpdate[] => {
  const bounds = enclosingBox(items)
  if (!bounds || items.length < 2) {
    return []
  }
  const size = axis === 'x' ? 'width' : 'height'
  const updates: PositionUpdate[] = []
  const move = (item: LayoutItem, position: number) => {
    const value = Math.max(-50000, Math.min(50000, position))
    if (!item.locked && Math.abs(item[axis] - value) > 0.000001) {
      updates.push({ id: item.id, patch: { [axis]: value } })
    }
  }

  if (mode !== 'distribute') {
    const fraction = { start: 0, center: 0.5, end: 1 }[mode]
    for (const item of items) {
      move(item, bounds[axis] + (bounds[size] - item[size]) * fraction)
    }
    return updates
  }

  // 锁定项将排列切成多个区段，每段端点固定。
  const sorted = [...items].sort((first, second) => first[axis] - second[axis])
  let start = 0
  for (let end = 1; end < sorted.length; end++) {
    if (end !== sorted.length - 1 && !sorted[end].locked) {
      continue
    }
    const span = sorted.slice(start, end)
    const occupied = span.reduce((sum, item) => sum + item[size], 0)
    const gap = (sorted[end][axis] - sorted[start][axis] - occupied) / span.length
    let cursor = sorted[start][axis]
    for (const item of span) {
      move(item, cursor)
      cursor += item[size] + gap
    }
    start = end
  }
  return updates
}
