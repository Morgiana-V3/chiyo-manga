import {
  moveDivider,
  type LayoutDivider,
  type LayoutHandle,
} from '../../../shared/storyboard-layout'
import type { Point } from '../../../shared/panel-geometry'
import type { Layer } from '../../../shared/model'

export interface LayoutDrag {
  divider: LayoutDivider
  handle: LayoutHandle
  panelId: string
  edge: number
  solo: boolean
  delta: Point
}

// Alt targets the selected panel if it touches this line. Otherwise pick
// the closest actual segment, including at a junction with two short edges.
export function layoutDrag(
  divider: LayoutDivider,
  handle: LayoutHandle,
  point: Point,
  solo: boolean,
  selectedId?: string | null,
): LayoutDrag {
  let nearest = divider.edges[0]
  let closest = Infinity
  for (const edge of divider.edges) {
    if (selectedId === edge.panelId) {
      nearest = edge
      break
    }
    const [x, y] = edge.start
    const u = edge.end[0] - x
    const v = edge.end[1] - y
    const t = Math.max(0, Math.min(1, ((point[0] - x) * u + (point[1] - y) * v) / (u * u + v * v)))
    const distance = Math.hypot(point[0] - x - t * u, point[1] - y - t * v)
    if (distance < closest) {
      closest = distance
      nearest = edge
    }
  }
  return { divider, handle, panelId: nearest.panelId, edge: nearest.index, solo, delta: [0, 0] }
}

export function previewLayout(layers: Layer[], drag: LayoutDrag, delta: Point) {
  const updated = moveDivider(
    layers,
    drag.divider,
    drag.handle,
    delta,
    drag.solo ? drag.panelId : undefined,
  )
  drag.delta = updated.some((l, i) => l !== layers[i]) ? delta : [0, 0]
  return updated
}
