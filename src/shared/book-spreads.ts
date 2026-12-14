import { fitAspect, generatedCardHeight, isGenerationCard, outputAsset } from './board'
import { adoptedPages, publicationPages, type BoardElement, type Page, type Project } from './model'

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
  const isNative = (slot: number) => typeof source !== 'number' && source.pages[slot]?.spread
  if (indices.length && binding.firstPageSingle && !isNative(indices[0])) {
    pair(null, indices[index++])
  }
  while (index < indices.length) {
    const first = indices[index++]
    if (isNative(first) || isNative(indices[index])) {
      pair(first, null)
    } else {
      pair(first, indices[index++] ?? null)
    }
  }
  return spreads
}

export type ChapterMark = { start: number; title: string; kind: 'chapter' | 'cover' | 'start' }

// Bookmarks belong to the adopted sheet, never to a numeric page position.
// Rebuild after selection so a partial export can't disclose earlier titles.
export function bookChapters(
  sheets: ReturnType<typeof publicationPages>,
  binding = defaultBinding,
): ChapterMark[] {
  const chapters: ChapterMark[] = []
  sheets.forEach(({ page, start }, index) => {
    if (page.chapter === 'cover') {
      if (start === 1 && binding.firstPageSingle && !page.spread) {
        chapters.push({ start: index, kind: 'cover', title: '封面' })
      }
    } else if (page.chapter) {
      chapters.push({ start: index, kind: 'chapter', title: page.chapter.title })
    }
  })
  if (chapters.length && chapters[0].start > 0) {
    chapters.unshift({ start: 0, kind: 'start', title: '开头' })
  }
  return chapters
}

export function folioLabel(start: number, end = start) {
  return start === end ? `P${start}` : `P${start}–P${end}`
}

// The book uses printed page numbers. The export protocol takes one-based
// indices of original sheets, where a native spread is a single sheet.
export function manuscriptRange(
  pages: ReturnType<typeof publicationPages>,
  first: number,
  last: number,
) {
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1 ||
    first > last ||
    last > (pages.at(-1)?.end ?? 0)
  )
    return
  const from = pages.findIndex((entry) => entry.end >= first)
  const to = pages.findIndex((entry) => entry.end >= last)
  if (from < 0 || to < 0) return
  const start = pages[from].start
  const end = pages[to].end
  return {
    first: from + 1,
    last: to + 1,
    start,
    end,
    label: folioLabel(start, end),
    expanded: start !== first || end !== last,
    sheets: pages.slice(from, to + 1),
  }
}

export function bookLayout(project: Project) {
  const pages = publicationPages(project)
  const byId = new Map(pages.map((entry) => [entry.page.id, entry]))
  const spreads = bookSpreads(project).map((pair) => {
    const slots = pair.map((index) => (index === null ? null : byId.get(project.pages[index].id)!))
    const entries = slots.filter((entry) => entry !== null)
    const start = Math.min(...entries.map((entry) => entry.start))
    const end = Math.max(...entries.map((entry) => entry.end))
    const native = !!entries[0].page.spread
    return { slots: native ? entries : slots, start, end, native }
  })
  return { pages, spreads, total: pages.at(-1)?.end ?? 0 }
}

function singlePageWidth(page: Page) {
  return page.spread ? Math.max(256, Math.round(page.width / 2)) : page.width
}

export function bookPaperSize(page: Page, spread: boolean) {
  const width = singlePageWidth(page) * (spread ? 2 : 1)
  const margin = 2 * page.margin < width ? page.margin : Math.floor((width - 1) / 2)
  return { width, height: page.height, margin }
}

export function blankBookPage(paper: Page, start: number, spread: boolean): Page {
  return {
    id: crypto.randomUUID(),
    name: spread ? '跨页构图' : `第 ${start} 页`,
    ...(spread ? { spread: true } : {}),
    ...bookPaperSize(paper, spread),
    dpi: paper.dpi,
    printRenderer: 'software-v1',
    layers: [],
  }
}

// Paper coordinates include the 3 mm bleed outside the trim line.
export function bindingSafetyWidth(page: Page) {
  const trim = Math.round((3 * page.dpi) / 25.4)
  return Math.min(page.width / 2, trim + (6 * page.dpi) / 25.4)
}
export function bindingEdge(project: Project, pageId: string) {
  const index = project.pages.findIndex((page) => page.id === pageId)
  if (project.pages[index]?.spread) {
    return 'center'
  }
  const spread = bookSpreads(project).find((slots) => slots.includes(index))
  if (spread) {
    return spread[0] === index ? 'right' : 'left'
  }
}

export function spineGuide(page: Page, edge: ReturnType<typeof bindingEdge>) {
  if (edge === 'center') {
    const center = page.width / 2
    const halfWidth = Math.min(center, (6 * page.dpi) / 25.4)
    return { x: center - halfWidth, width: 2 * halfWidth, line: center }
  }
  if (edge) {
    const width = bindingSafetyWidth(page)
    const x = edge === 'left' ? 0 : page.width - width
    return { x, width, line: edge === 'left' ? width : x }
  }
}

export function pageCardSize(page: Page) {
  const baseWidth = singlePageWidth(page)
  const scale = Math.max(
    360 / Math.max(baseWidth, page.height),
    80 / Math.min(baseWidth, page.height),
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
