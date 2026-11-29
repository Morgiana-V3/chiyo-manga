import { fitAspect, generatedCardHeight, isGenerationCard, outputAsset } from './board'
import { adoptedPages, type BoardElement, type Page, type Project } from './model'

type BookBinding = NonNullable<Project['binding']>
export const defaultBinding: BookBinding = { direction: 'rtl', firstPageSingle: true }

// Slots index the original project.pages. A numeric input describes an already filtered sequence.
export function bookSpreads(
  source: Project | number,
  binding = (typeof source === 'number' ? undefined : source.binding) ?? defaultBinding,
): [number | null, number | null][] {
  const indices =
    typeof source === 'number'
      ? Array.from({ length: source }, (_, i) => i)
      : adoptedPages(source).map((p) => source.pages.indexOf(p))
  const spreads: [number | null, number | null][] = []
  let index = 0
  function pair(first: number | null, second: number | null) {
    spreads.push(binding.direction === 'rtl' ? [second, first] : [first, second])
  }
  if (indices.length && binding.firstPageSingle) {
    pair(null, indices[index++])
  }
  while (index < indices.length) {
    const first = indices[index++]
    pair(first, indices[index++] ?? null)
  }
  return spreads
}

// Paper coordinates include the 3 mm bleed outside the trim line.
export function bindingSafetyWidth(page: Page) {
  const trim = Math.round((3 * page.dpi) / 25.4)
  return Math.min(page.width / 2, trim + (6 * page.dpi) / 25.4)
}
export function bindingEdge(project: Project, pageId: string) {
  const index = project.pages.findIndex((page) => page.id === pageId)
  const spread = bookSpreads(project).find((slots) => slots.includes(index))
  if (spread) return spread[0] === index ? 'right' : 'left'
}

export function pageCardSize(page: Page) {
  const scale = Math.max(
    360 / Math.max(page.width, page.height),
    80 / Math.min(page.width, page.height),
  )
  return { width: Math.max(80, page.width * scale), height: Math.max(80, page.height * scale) }
}

// Compute on the transaction's private board. Existing cards keep their IDs and custom sizes.
export function placeSpread(
  project: Project,
  items: BoardElement[],
  pageIds: [string, string],
  newIds: [string, string],
) {
  const slots = bookSpreads(project).find(
    ([left, right]) =>
      left !== null &&
      right !== null &&
      project.pages[left].id === pageIds[0] &&
      project.pages[right].id === pageIds[1],
  )
  if (!slots) throw new Error('书稿对页已变化，请重新选择')
  const cards = pageIds.map((pageId, i) => {
    const existing = items.find((item) => item.kind === 'page' && item.pageId === pageId)
    if (existing) return existing
    const page = project.pages[slots[i]!]
    return { kind: 'page' as const, pageId, id: newIds[i], ...pageCardSize(page), x: 0, y: 0, z: 0 }
  })
  const footprints = cards.map((card, i) => {
    const page = project.pages[slots[i]!]
    return fitAspect(card, page.width / page.height)
  })
  const others = items
    .filter((item) => !cards.includes(item))
    .map((item) => {
      // Archived generation cards can display a taller result than their stored bounds.
      const result =
        isGenerationCard(item) && project.assets.find((asset) => asset.id === outputAsset(item))
      return result ? { ...item, height: generatedCardHeight(item.width, result) } : item
    })
  const width = footprints[0].width + footprints[1].width
  const height = Math.max(footprints[0].height, footprints[1].height)
  const gap = 48
  // Prefer the current row near the origin. Search around obstacles if the right edge is full.
  const rows = [80, ...others.map((item) => item.y + item.height + gap), -50000]
  for (const y of rows) {
    if (y + height > 50000) continue
    const row = others
      .filter((item) => item.y < y + height + gap && item.y + item.height + gap > y)
      .sort((a, b) => a.x - b.x)
    for (let x of [48, -50000]) {
      for (const item of row) {
        if (x + width + gap <= item.x) break
        x = Math.max(x, item.x + item.width + gap)
      }
      if (x + width > 50000) continue
      for (const [i, card] of cards.entries()) {
        card.x = x
        card.y = y
        if (!items.includes(card)) items.push(card)
        x += footprints[i].width
      }
      return
    }
  }
  throw new Error('当前画布没有足够的连续空白区域')
}
