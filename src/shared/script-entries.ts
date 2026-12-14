import type { Page } from './model'
import { storyQuotations } from './story-layout'

export interface ScriptEntry {
  text: string
  from: number
  speaker: string
}

export function extractScriptEntries(source: string) {
  const rows: ScriptEntry[] = []
  const quotes = storyQuotations(source).filter((q) => q.text)
  const consumed = new Set<number>()
  for (const match of source.matchAll(/^[\t 　]*([^\r\n：:]{1,100})[：:][\t 　]*([^\r\n]+)$/gmu)) {
    const speaker = match[1].trim()
    const text = match[2].trim()
    if (!speaker || !text || (/^https?$/iu.test(speaker) && text.startsWith('//'))) continue
    const from = match.index + match[0].lastIndexOf(match[2]) + match[2].indexOf(text)
    const end = from + text.length
    const inside = quotes.filter((q) => q.start >= match.index && q.start < end)
    // An opening quote may introduce a term inside a longer sentence. Keep
    // that sentence intact, but preserve individually quoted dialogue turns.
    if (inside[0]?.start === from) {
      const firstEnd = from + inside[0].quotation.length
      const tail = source.slice(firstEnd, inside[1]?.start ?? end).trim()
      const newSpeaker = inside.length > 1 && /^[^：:]{1,100}[：:]$/u.test(tail)
      if (!/[\p{Letter}\p{Number}]/u.test(tail) || newSpeaker) continue
    }
    if (quotes.some((q) => q.start < from && q.start + q.quotation.length > from)) continue
    for (const q of inside) consumed.add(q.start)
    rows.push({ text, from, speaker })
  }
  let previous = 0
  for (const { text, quotation, start } of quotes) {
    const prefix = source.slice(Math.max(previous, source.lastIndexOf('\n', start - 1) + 1), start)
    previous = start + quotation.length
    if (consumed.has(start)) continue
    const speaker = prefix.match(/^\s*(.{1,100}?)[：:]\s*$/u)?.[1]?.trim() ?? ''
    rows.push({ text, from: start + quotation.indexOf(text, 1), speaker })
  }
  return rows.sort((a, b) => a.from - b.from)
}

// A page can have hundreds of links. Parse each revision only once while
// preflighting the page or looking up the line under a stored source range.
const parsed = new WeakMap<
  Page,
  { source: string; rows: ScriptEntry[]; byStart: Map<number, ScriptEntry> }
>()
export function scriptIndex(page: Page) {
  const source = page.story ?? ''
  const index = parsed.get(page)
  if (index?.source === source) return index
  const rows = extractScriptEntries(source)
  const next = { source, rows, byStart: new Map(rows.map((row) => [row.from, row])) }
  parsed.set(page, next)
  return next
}
