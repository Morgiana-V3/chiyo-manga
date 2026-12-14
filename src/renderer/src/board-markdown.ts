export type MarkdownInline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'checkbox'; checked: boolean }
  | { type: 'strong' | 'em' | 'del'; children: MarkdownInline[] }

export type MarkdownBlock =
  | { type: 'heading'; level: number; content: MarkdownInline[] }
  | { type: 'paragraph'; content: MarkdownInline[] }
  | { type: 'code'; language: string; text: string }
  | { type: 'list'; ordered: boolean; start: number; items: MarkdownInline[][] }
  | {
      type: 'table'
      headers: MarkdownInline[][]
      align: ('left' | 'center' | 'right')[]
      rows: MarkdownInline[][][]
    }
  | { type: 'quote'; blocks: MarkdownBlock[] }
  | { type: 'rule' }

const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/
const fence = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^\n]*$/
const quote = /^ {0,3}>[ \t]?(.*)$/
const rule = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/
const listItem = /^ {0,3}(?:(\d{1,9})[.)]|[-+*])[ \t]+(.*)$/

function listContent(source: string): MarkdownInline[] {
  const task = /^\[([ xX])\]\s+/.exec(source)
  if (!task) return parseMarkdownInline(source)
  return [
    { type: 'checkbox', checked: task[1] !== ' ' },
    ...parseMarkdownInline(source.slice(task[0].length)),
  ]
}

function tableCells(line: string) {
  const cells = ['']
  const row = line.trim()
  for (let i = 0; i < row.length; i++) {
    const c = row[i]
    if (c === '|') cells.push('')
    else if (c === '\\' && i + 1 < row.length) {
      const next = row[++i]
      cells[cells.length - 1] += next === '|' ? next : c + next
    } else cells[cells.length - 1] += c
  }
  if (cells[0] === '') cells.shift()
  if (cells.at(-1) === '') cells.pop()
  return cells.map((cell) => cell.trim())
}

function tableHeader(line: string, divider?: string) {
  if (!divider || !line.includes('|') || !/^[\s|:-]+$/.test(divider)) return
  const headers = tableCells(line)
  const columns = tableCells(divider)
  if (
    !headers.length ||
    headers.length !== columns.length ||
    !columns.every((c) => /^:?-+:?$/.test(c))
  )
    return
  const align = columns.map((c) => {
    if (c.startsWith(':') && c.endsWith(':')) return 'center' as const
    return c.endsWith(':') ? ('right' as const) : ('left' as const)
  })
  return { headers: headers.map((cell) => parseMarkdownInline(cell)), align }
}

export function parseMarkdownInline(source: string, depth = 0): MarkdownInline[] {
  if (depth >= 8) {
    return [{ type: 'text', text: source }]
  }
  const tokens: MarkdownInline[] = []
  const formatting =
    /\\([\\`*_~])|(`+)([^`\n]+)\2(?!`)|(\*\*\*|___)(?=\S)(.+?\S|\S)\4|(\*\*|__|~~|\*|_)(?=\S)([^\n]+?)\6(?![*_~])/g
  let position = 0
  for (const match of source.matchAll(formatting)) {
    const [value, escaped, codeFence, code, combined, combinedText, marker, formatted] = match
    if (match.index > position) {
      tokens.push({ type: 'text', text: source.slice(position, match.index) })
    }
    if (escaped) {
      tokens.push({ type: 'text', text: escaped })
    } else if (codeFence) {
      tokens.push({ type: 'code', text: code })
    } else if (combined) {
      const children = parseMarkdownInline(combinedText, depth + 1)
      tokens.push({ type: 'strong', children: [{ type: 'em', children }] })
    } else if (
      formatted.trim() !== formatted ||
      (marker.length === 1 && formatted.startsWith(marker))
    ) {
      tokens.push({ type: 'text', text: value })
    } else {
      let type: 'del' | 'strong' | 'em' = 'em'
      if (marker === '~~') {
        type = 'del'
      } else if (marker.length === 2) {
        type = 'strong'
      }
      tokens.push({ type, children: parseMarkdownInline(formatted, depth + 1) })
    }
    position = match.index + value.length
  }
  if (position < source.length) {
    tokens.push({ type: 'text', text: source.slice(position) })
  }
  return tokens
}

function parseBlocks(lines: string[], depth = 0): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index++]
    if (!line.trim()) {
      continue
    }
    const code = fence.exec(line)
    if (code) {
      const end = new RegExp(`^ {0,3}${code[1][0]}{${code[1].length},}\\s*$`)
      const content: string[] = []
      while (index < lines.length && !end.test(lines[index])) {
        content.push(lines[index++])
      }
      if (index < lines.length) {
        index++
      }
      blocks.push({ type: 'code', language: code[2], text: content.join('\n') })
      continue
    }
    const table = tableHeader(line, lines[index])
    if (table) {
      index++
      const rows: MarkdownInline[][][] = []
      while (
        index < lines.length &&
        lines[index].includes('|') &&
        !heading.test(lines[index]) &&
        !fence.test(lines[index]) &&
        !listItem.test(lines[index]) &&
        !quote.test(lines[index])
      ) {
        const cells = tableCells(lines[index++])
        rows.push(table.headers.map((_, col) => parseMarkdownInline(cells[col] ?? '')))
      }
      blocks.push({ type: 'table', ...table, rows })
      continue
    }
    const title = heading.exec(line)
    if (title) {
      blocks.push({
        type: 'heading',
        level: title[1].length,
        content: parseMarkdownInline(title[2].replace(/[ \t]+#+[ \t]*$/, '')),
      })
      continue
    }
    if (rule.test(line)) {
      blocks.push({ type: 'rule' })
      continue
    }
    const quoted = quote.exec(line)
    if (quoted && depth < 12) {
      const content = [quoted[1]]
      while (index < lines.length) {
        const next = quote.exec(lines[index])
        if (!next) {
          break
        }
        content.push(next[1])
        index++
      }
      blocks.push({ type: 'quote', blocks: parseBlocks(content, depth + 1) })
      continue
    }
    const item = listItem.exec(line)
    if (item) {
      const ordered = Boolean(item[1])
      const items = [listContent(item[2])]
      while (index < lines.length && !rule.test(lines[index])) {
        const next = listItem.exec(lines[index])
        if (!next || Boolean(next[1]) !== ordered) {
          break
        }
        items.push(listContent(next[2]))
        index++
      }
      blocks.push({ type: 'list', ordered, start: ordered ? Number(item[1]) : 1, items })
      continue
    }
    const paragraph = [line]
    while (index < lines.length) {
      const next = lines[index]
      if (
        !next.trim() ||
        heading.test(next) ||
        fence.test(next) ||
        rule.test(next) ||
        (depth < 12 && quote.test(next)) ||
        listItem.test(next) ||
        tableHeader(next, lines[index + 1])
      ) {
        break
      }
      paragraph.push(next)
      index++
    }
    blocks.push({ type: 'paragraph', content: parseMarkdownInline(paragraph.join('\n')) })
  }
  return blocks
}

export function parseBoardMarkdown(source: string): MarkdownBlock[] {
  return parseBlocks(source.replace(/\r\n?/g, '\n').split('\n'))
}
