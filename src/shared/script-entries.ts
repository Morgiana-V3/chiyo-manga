/** 提取剧本中的可定位条目，为分镜和台词来源建立索引。 */
import type { Page } from '@/shared/schema/project'

import { storyQuotations } from './story-layout'

export type ScriptEntry = {
  /** 从脚本中提取的完整台词。 */
  text: string
  /** 台词在脚本字符串中的起始偏移，从零开始，单位为 UTF-16 代码单元。 */
  from: number
  /** 脚本中标出的说话人，未指明时为空字符串。 */
  speaker: string
}

/**
 * 从脚本文本提取带原文位置的台词条目。
 * @example extractScriptEntries(source)
 */
export const extractScriptEntries = (source: string) => {
  const rows: ScriptEntry[] = []
  const quotes = storyQuotations(source).filter((q) => q.text)
  const consumed = new Set<number>()
  for (const match of source.matchAll(/^[\t 　]*([^\r\n：:]{1,100})[：:][\t 　]*([^\r\n]+)$/gmu)) {
    const speaker = match[1].trim()
    const text = match[2].trim()
    if (!speaker || !text || (/^https?$/iu.test(speaker) && text.startsWith('//'))) {
      continue
    }
    const from = match.index + match[0].lastIndexOf(match[2]) + match[2].indexOf(text)
    const end = from + text.length
    const inside = quotes.filter((q) => q.start >= match.index && q.start < end)
    // 长句中的引号可能只是术语标记，需要保留完整句子，同时分开独立引述的各轮对白。
    if (inside[0]?.start === from) {
      const firstEnd = from + inside[0].quotation.length
      const tail = source.slice(firstEnd, inside[1]?.start ?? end).trim()
      const isNewSpeaker = inside.length > 1 && /^[^：:]{1,100}[：:]$/u.test(tail)
      if (!/[\p{Letter}\p{Number}]/u.test(tail) || isNewSpeaker) {
        continue
      }
    }
    if (quotes.some((q) => q.start < from && q.start + q.quotation.length > from)) {
      continue
    }
    for (const q of inside) {
      consumed.add(q.start)
    }
    rows.push({ text, from, speaker })
  }
  let previous = 0
  for (const { text, quotation, start } of quotes) {
    const prefix = source.slice(Math.max(previous, source.lastIndexOf('\n', start - 1) + 1), start)
    previous = start + quotation.length
    if (consumed.has(start)) {
      continue
    }
    const speaker = prefix.match(/^\s*(.{1,100}?)[：:]\s*$/u)?.[1]?.trim() ?? ''
    rows.push({ text, from: start + quotation.indexOf(text, 1), speaker })
  }
  return rows.sort((a, b) => a.from - b.from)
}

// 一页可能有数百处关联。预检和按原文范围查找台词时，同一修订只解析一次。
const parsed = new WeakMap<
  Page,
  { source: string; rows: ScriptEntry[]; byStart: Map<number, ScriptEntry> }
>()

/**
 * 按脚本内容建立页内索引，原文未变化时复用缓存。
 * @example scriptIndex(page)
 */
export const scriptIndex = (page: Page) => {
  const source = page.story ?? ''
  const index = parsed.get(page)
  if (index?.source === source) return index
  const rows = extractScriptEntries(source)
  const next = { source, rows, byStart: new Map(rows.map((row) => [row.from, row])) }
  parsed.set(page, next)
  return next
}
