/** 根据装订方向、章节和跨页信息推导对开关系、书页编号和阅读顺序。 */
import type { BoardElement } from '@/shared/schema/board'
import type { Page, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import {
  fitAspect,
  generatedCardHeight,
  isGenerationCard,
  outputAsset,
} from '@/shared/board/element'

import { adoptedPages, publicationPages } from './page-order'

type BookBinding = NonNullable<Project['binding']>
export const defaultBinding: BookBinding = { direction: 'rtl', firstPageSingle: true }

// 槽位指向原始页面数组的下标，数字输入则代表已经筛选的序列。
/**
 * 按装订方向将书稿页排成对页。
 * @example bookSpreads(source, binding)
 */
export const bookSpreads = (
  source: Project | number,
  binding = (typeof source === 'number' ? undefined : source.binding) ?? defaultBinding,
): [number | null, number | null][] => {
  const indices =
    typeof source === 'number'
      ? Array.from({ length: source }, (_, i) => i)
      : adoptedPages(source).map((p) => source.pages.indexOf(p))
  const spreads: [number | null, number | null][] = []
  let index = 0
  const pair = (first: number | null, second: number | null) => {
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

type ChapterMark = { start: number; title: string; kind: 'chapter' | 'cover' | 'start' }

// 书签跟随正稿身份。筛选导出页后再建立书签，防止部分导出带出其他章节标题。
/**
 * 根据书稿页面和装订方向整理章节范围。
 * @example bookChapters(sheets, binding)
 */
export const bookChapters = (
  sheets: ReturnType<typeof publicationPages>,
  binding = defaultBinding,
): ChapterMark[] => {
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

/**
 * 将单页或跨页页码格式化为显示标签。
 * @example folioLabel(4, 5)
 */
export const folioLabel = (start: number, end = start) => {
  return start === end ? `P${start}` : `P${start}–P${end}`
}

// 书稿按印刷页码编号。导出协议从一开始计算原稿序号，原生跨页只算一张原稿。
/**
 * 按起止页码确定书稿输出范围，并处理跨页边界。
 * @example manuscriptRange(pages, first, last)
 */
export const manuscriptRange = (
  pages: ReturnType<typeof publicationPages>,
  first: number,
  last: number,
) => {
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

/**
 * 生成工程的书稿排版及页码关系。
 * @example bookLayout(project)
 */
export const bookLayout = (project: Project) => {
  const pages = publicationPages(project)
  const byId = new Map(pages.map((entry) => [entry.page.id, entry]))
  const spreads = bookSpreads(project).map((pair) => {
    const slots = pair.map((index) => (index === null ? null : byId.get(project.pages[index].id)!))
    const entries = slots.filter((entry) => entry !== null)
    const start = Math.min(...entries.map((entry) => entry.start))
    const end = Math.max(...entries.map((entry) => entry.end))
    const isNative = !!entries[0].page.spread
    return { slots: isNative ? entries : slots, start, end, native: isNative }
  })
  return { pages, spreads, total: pages.at(-1)?.end ?? 0 }
}

const singlePageWidth = (page: Page) => {
  return page.spread ? Math.max(256, Math.round(page.width / 2)) : page.width
}

/**
 * 根据纸张和跨页状态换算实际页面尺寸。
 * @example bookPaperSize({ page, isSpread })
 */
export const bookPaperSize = ({ page, isSpread }: { page: Page; isSpread: boolean }) => {
  const width = singlePageWidth(page) * (isSpread ? 2 : 1)
  const margin = 2 * page.margin < width ? page.margin : Math.floor((width - 1) / 2)
  return { width, height: page.height, margin }
}

/**
 * 按纸张设置和起始页码建立空白书稿页。
 * @example blankBookPage({ paper, start, isSpread })
 */
export const blankBookPage = ({
  paper,
  start,
  isSpread,
}: {
  paper: Page
  start: number
  isSpread: boolean
}): Page => {
  return {
    id: crypto.randomUUID(),
    name: isSpread ? '跨页构图' : `第 ${start} 页`,
    ...(isSpread ? { spread: true } : {}),
    ...bookPaperSize({ page: paper, isSpread: isSpread }),
    dpi: paper.dpi,
    printRenderer: 'software-v1',
    layers: [],
  }
}

// 纸面坐标包含裁切线外 3 毫米的出血区。
const bindingSafetyWidth = (page: Page) => {
  const trim = Math.round((3 * page.dpi) / 25.4)
  return Math.min(page.width / 2, trim + (6 * page.dpi) / 25.4)
}

/**
 * 确定指定页的装订侧，跨页返回中线位置。
 * @example bindingEdge(project, pageId)
 */
export const bindingEdge = (project: Project, pageId: string) => {
  const index = project.pages.findIndex((page) => page.id === pageId)
  if (project.pages[index]?.spread) {
    return 'center'
  }
  const spread = bookSpreads(project).find((slots) => slots.includes(index))
  if (spread) {
    return spread[0] === index ? 'right' : 'left'
  }
}

/**
 * 根据装订侧计算书脊辅助线和避让区域。
 * @example spineGuide(page, edge)
 */
export const spineGuide = (page: Page, edge: ReturnType<typeof bindingEdge>) => {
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

/**
 * 根据页面比例计算画布上的书稿节点尺寸。
 * @example pageCardSize(page)
 */
export const pageCardSize = (page: Page) => {
  const baseWidth = singlePageWidth(page)
  const scale = Math.max(
    360 / Math.max(baseWidth, page.height),
    80 / Math.min(baseWidth, page.height),
  )
  return { width: Math.max(80, page.width * scale), height: Math.max(80, page.height * scale) }
}

// 只在事务自己的画布副本上计算，保留已有卡片的编号和自定义尺寸。
/**
 * 将书稿对页排列到画布，复用已有节点并核对页面是否仍然有效。
 * @example placeSpread({ project, items, pageIds, newIds })
 */
export const placeSpread = ({
  project,
  items,
  pageIds,
  newIds,
}: {
  project: Project
  items: BoardElement[]
  pageIds: [string, string]
  newIds: [string, string]
}) => {
  const slots = bookSpreads(project).find(
    ([left, right]) =>
      left !== null &&
      right !== null &&
      project.pages[left].id === pageIds[0] &&
      project.pages[right].id === pageIds[1],
  )
  if (!slots) {
    throw new UserIssue('书稿对页已变化，请重新选择', 'PROJECT_CHANGED')
  }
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
      // 存档中的生成卡片可能因实际返图而高于原始边界。
      const result =
        isGenerationCard(item) && project.assets.find((asset) => asset.id === outputAsset(item))
      return result ? { ...item, height: generatedCardHeight(item.width, result) } : item
    })
  const width = footprints[0].width + footprints[1].width
  const height = Math.max(footprints[0].height, footprints[1].height)
  const gap = 48
  // 优先放在靠近原点的同一行，右侧已满时沿障碍物周围查找空位。
  const rows = [80, ...others.map((item) => item.y + item.height + gap), -50000]
  for (const y of rows) {
    if (y + height > 50000) {
      continue
    }
    const row = others
      .filter((item) => item.y < y + height + gap && item.y + item.height + gap > y)
      .sort((a, b) => a.x - b.x)
    for (let x of [48, -50000]) {
      for (const item of row) {
        if (x + width + gap <= item.x) {
          break
        }
        x = Math.max(x, item.x + item.width + gap)
      }
      if (x + width > 50000) {
        continue
      }
      for (const [i, card] of cards.entries()) {
        card.x = x
        card.y = y
        if (!items.includes(card)) {
          items.push(card)
        }
        x += footprints[i].width
      }
      return
    }
  }
  throw new UserIssue('当前画布没有足够的连续空白区域')
}
