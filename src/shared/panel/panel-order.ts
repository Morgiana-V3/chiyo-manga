/** 根据格框的空间关系和阅读方向计算画格读序，保留作者明确指定的顺序。 */
import type { Layer, Page } from '@/shared/schema/project'
import { visiblePrintLayers } from '@/shared/asset/design-features'

import { layerPaperPoint, panelVertices } from './panel-geometry'

export type Direction = 'rtl' | 'ltr'

/**
 * 将画格轮廓投影到页面并计算包围框。
 * @example panelBounds(panel)
 */
export const panelBounds = (panel: Layer) => {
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

// 先按连续的水平格缝分行，再拆分列，让通栏高格与旁边的上下分格保持在同一区域。
const partitions = (items: Bounds[], start: 'left' | 'top', end: 'right' | 'bottom') => {
  const sorted = [...items].sort((a, b) => a[start] - b[start])
  const parts: Bounds[][] = []
  let limit = -Infinity
  for (const item of sorted) {
    if (item[start] >= limit - 0.5) {
      parts.push([])
    }
    parts.at(-1)!.push(item)
    limit = Math.max(limit, item[end])
  }
  return parts
}
const arrange = (items: Bounds[], direction: Direction): Layer[] => {
  if (items.length < 2) return items.map(({ panel }) => panel)
  const rows = partitions(items, 'top', 'bottom')
  if (rows.length > 1) return rows.flatMap((row) => arrange(row, direction))
  const columns = partitions(items, 'left', 'right')
  if (columns.length > 1) {
    if (direction === 'rtl') {
      columns.reverse()
    }
    return columns.flatMap((column) => arrange(column, direction))
  }
  // 重叠格和插格之间没有连续格缝。以每层第一条上边为准，防止手绘微小误差颠倒行内顺序。
  const tiers: Bounds[][] = []
  for (const item of items.sort((a, b) => a.top - b.top)) {
    const tier = tiers.at(-1)
    const first = tier?.[0]
    if (
      tier &&
      first &&
      item.top - first.top < Math.min(first.bottom - first.top, item.bottom - item.top) * 0.2
    ) {
      tier.push(item)
    } else {
      tiers.push([item])
    }
  }
  return tiers.flatMap((tier) =>
    tier
      .sort((a, b) => (direction === 'rtl' ? b.left - a.left : a.left - b.left))
      .map(({ panel }) => panel),
  )
}

/**
 * 按阅读方向排列画格，可选择仅按几何布局排序。
 * @example panelReadingOrder({ panels, direction: 'rtl', isByLayout: true })
 */
export const panelReadingOrder = ({
  panels,
  direction,
  isByLayout = false,
}: {
  panels: Layer[]
  direction: Direction
  isByLayout?: boolean
}) => {
  const geometric = arrange(panels.map(panelBounds), direction)
  if (isByLayout) return geometric
  return geometric.sort((a, b) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501))
}

/**
 * 按指定方向取得页面中可阅读的画格。
 * @example const panels = readingPanels(page, 'rtl')
 */
export const readingPanels = (page: Page, direction: Direction) => {
  const panels = visiblePrintLayers(page).filter((layer) => {
    if (layer.kind !== 'panel') return false
    const { top, left, bottom, right } = panelBounds(layer)
    return right > 0 && bottom > 0 && top < page.height && left < page.width
  })
  return panelReadingOrder({ panels, direction })
}

// 与试读使用相同的停留位置。没有格框的插画页也占一次翻页，避免夹在对白页之间时被跳过。
type ReadingPage = { page: Page; start: number; end: number }

/**
 * 取得当前画格及相邻的阅读上下文，支持跨页衔接。
 * @example readingWindow({ pages, pageId, frameId, direction })
 */
export const readingWindow = ({
  pages,
  pageId,
  frameId,
  direction,
}: {
  pages: readonly ReadingPage[]
  pageId: string
  frameId: string | undefined
  direction: Direction
}) => {
  const index = pages.findIndex(({ page }) => page.id === pageId)
  if (index === -1) return
  const frames = readingPanels(pages[index].page, direction)
  const at = frameId ? frames.findIndex((frame) => frame.id === frameId) : 0
  if (at === -1) return
  const stop = (page: ReadingPage, panels: Layer[], position: number) => {
    return { ...page, panel: panels[position] as Layer | undefined, position }
  }
  const beside = (step: -1 | 1) => {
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
