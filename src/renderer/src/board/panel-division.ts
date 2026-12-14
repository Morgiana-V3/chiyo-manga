import type { Action, Layer, Page } from '../../../shared/model'
import { applyPanelSplit } from '../../../shared/panel-actions'
import {
  layerPaperPoint,
  localPoint,
  visibleLocalBounds,
  type Point,
} from '../../../shared/panel-geometry'

export type DivisionAxis = 'rows' | 'columns'
type SplitAction = Extract<Action, { type: 'panel.split' }>
type Direction = 'rtl' | 'ltr'

export function splitAction(
  page: Page,
  panel: Layer,
  from: Point,
  to: Point,
  gap: number,
  direction: Direction,
): SplitAction {
  // The positive side keeps the original ID. Start with the first piece in
  // reading order regardless of the direction in which the pen was dragged.
  const [ax, ay] = localPoint(panel, from)
  const [bx, by] = localPoint(panel, to)
  const horizontal = Math.abs(bx - ax) >= Math.abs(by - ay)
  const reverse = horizontal ? bx > ax : by > ay === (direction === 'rtl')
  return {
    type: 'panel.split',
    pageId: page.id,
    id: panel.id,
    newPanelId: crypto.randomUUID(),
    from: reverse ? to : from,
    to: reverse ? from : to,
    gap,
    keepLettering: true,
    childIds: Object.fromEntries(
      page.layers
        .filter((entry) => entry.parentId === panel.id)
        .map((entry) => [entry.id, crypto.randomUUID()]),
    ),
  }
}

export function planPanelDivision(
  page: Page,
  panel: Layer,
  axis: DivisionAxis,
  count: number,
  gap: number,
  direction: Direction,
) {
  if (!Number.isInteger(count) || count < 2 || count > 6) throw new Error('请选择 2 至 6 格')
  if (!Number.isFinite(gap) || gap < 0 || gap > 100) throw new Error('格距应在 0 至 100 px 之间')
  const bounds = visibleLocalBounds(panel)
  const rows = axis === 'rows'
  const extent = rows ? bounds.height : bounds.width
  const size = (extent - gap * (count - 1)) / count
  if (size < 8) throw new Error('画格太小，请减少格数或格距')
  const actions: SplitAction[] = []
  // Cut off the last strip first. All later cuts then target the original
  // panel and can reuse its exact coordinates, even for a rotated draft crop.
  for (let part = count - 1; part >= 1; part--) {
    const offset = part * size + (part - 0.5) * gap
    const x = bounds.minX + (direction === 'rtl' ? extent - offset : offset)
    const y = bounds.minY + offset
    const from = layerPaperPoint(panel, rows ? [bounds.minX, y] : [x, bounds.minY])
    const to = layerPaperPoint(panel, rows ? [bounds.maxX, y] : [x, bounds.maxY])
    const cut = splitAction(page, panel, from, to, gap, direction)
    applyPanelSplit(page, cut)
    actions.push(cut)
  }
  return { actions, layers: page.layers, size }
}
