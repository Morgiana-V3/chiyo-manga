import type { Layer, Page } from './model'
import { visiblePrintLayers } from './design-features'
import { layerPaperPoint, panelVertices } from './panel-geometry'

export type Direction = 'rtl' | 'ltr'

export function panelBounds(panel: Layer) {
  const points = panelVertices(panel).map(([x, y]) =>
    layerPaperPoint(panel, [x * panel.width, y * panel.height]),
  )
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return {
    panel,
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  }
}
type Bounds = ReturnType<typeof panelBounds>

// Split on uninterrupted gaps, horizontal first. A tall side panel then
// stays together with the stacked panels in the neighbouring column.
function partitions(items: Bounds[], start: 'left' | 'top', end: 'right' | 'bottom') {
  const sorted = [...items].sort((a, b) => a[start] - b[start])
  const parts: Bounds[][] = []
  let limit = -Infinity
  for (const item of sorted) {
    if (item[start] >= limit - 0.5) parts.push([])
    parts.at(-1)!.push(item)
    limit = Math.max(limit, item[end])
  }
  return parts
}
function arrange(items: Bounds[], direction: Direction): Layer[] {
  if (items.length < 2) return items.map(({ panel }) => panel)
  const rows = partitions(items, 'top', 'bottom')
  if (rows.length > 1) return rows.flatMap((row) => arrange(row, direction))
  const columns = partitions(items, 'left', 'right')
  if (columns.length > 1) {
    if (direction === 'rtl') columns.reverse()
    return columns.flatMap((column) => arrange(column, direction))
  }
  // Overlapping panels and insets have no continuous gutter. Use the first
  // top edge of each tier, so small differences do not reverse a hand-drawn row.
  const tiers: Bounds[][] = []
  for (const item of items.sort((a, b) => a.top - b.top)) {
    const tier = tiers.at(-1)
    const first = tier?.[0]
    if (
      tier &&
      first &&
      item.top - first.top < Math.min(first.bottom - first.top, item.bottom - item.top) * 0.2
    )
      tier.push(item)
    else tiers.push([item])
  }
  return tiers.flatMap((tier) =>
    tier
      .sort((a, b) => (direction === 'rtl' ? b.left - a.left : a.left - b.left))
      .map(({ panel }) => panel),
  )
}

export function panelReadingOrder(panels: Layer[], direction: Direction, byLayout = false) {
  const geometric = arrange(panels.map(panelBounds), direction)
  if (byLayout) return geometric
  return geometric.sort((a, b) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501))
}

export function readingPanels(page: Page, direction: Direction) {
  const panels = visiblePrintLayers(page).filter((layer) => {
    if (layer.kind !== 'panel') return false
    const { top, left, bottom, right } = panelBounds(layer)
    return right > 0 && bottom > 0 && top < page.height && left < page.width
  })
  return panelReadingOrder(panels, direction)
}

// Use the same stops as the reader. A page without frames still occupies one
// stop, including a borderless illustration between two pages of dialogue.
type ReadingPage = { page: Page; start: number; end: number }
export function readingWindow(
  pages: readonly ReadingPage[],
  pageId: string,
  frameId: string | undefined,
  direction: Direction,
) {
  const index = pages.findIndex(({ page }) => page.id === pageId)
  if (index === -1) return
  const frames = readingPanels(pages[index].page, direction)
  const at = frameId ? frames.findIndex((frame) => frame.id === frameId) : 0
  if (at === -1) return
  function stop(page: ReadingPage, panels: Layer[], position: number) {
    return { ...page, panel: panels[position] as Layer | undefined, position }
  }
  function beside(step: -1 | 1) {
    if (frames[at + step]) return stop(pages[index], frames, at + step)
    const entry = pages[index + step]
    if (!entry) return
    const other = readingPanels(entry.page, direction)
    return stop(entry, other, step === 1 ? 0 : Math.max(0, other.length - 1))
  }
  return {
    previous: beside(-1),
    current: stop(pages[index], frames, at),
    next: beside(1),
  }
}
