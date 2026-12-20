/** 将助手回复和资料文本解析为可渲染的段落、列表与行内标记。 */
export type MarkdownInline =
  | {
      /** 区分普通文本和行内代码。 */
      type: 'text' | 'code'
      /** 不含分隔符的正文。 */
      text: string
    }
  | {
      /** 任务复选框标记。 */
      type: 'checkbox'
      /** 任务是否已勾选。 */
      checked: boolean
    }
  | {
      /** 加粗、强调或删除线样式。 */
      type: 'strong' | 'em' | 'del'
      /** 嵌套的行内内容。 */
      children: MarkdownInline[]
    }

export type MarkdownBlock =
  | {
      /** 标题块标记。 */
      type: 'heading'
      /** 从一开始的标题层级。 */
      level: number
      /** 带行内样式的标题内容。 */
      content: MarkdownInline[]
    }
  | {
      /** 普通段落标记。 */
      type: 'paragraph'
      /** 带行内样式的段落内容。 */
      content: MarkdownInline[]
    }
  | {
      /** 独立代码块标记。 */
      type: 'code'
      /** 代码围栏声明的语言，未指定时为空。 */
      language: string
      /** 保留换行的代码正文。 */
      text: string
    }
  | {
      /** 列表块标记。 */
      type: 'list'
      /** 是否按数字排序。 */
      ordered: boolean
      /** 有序列表的首项编号。 */
      start: number
      /** 按列表项拆分的行内内容。 */
      items: MarkdownInline[][]
    }
  | {
      /** 表格块标记。 */
      type: 'table'
      /** 按列排列的表头内容。 */
      headers: MarkdownInline[][]
      /** 各列文本的对齐方向。 */
      align: ('left' | 'center' | 'right')[]
      /** 按行、列和行内片段组织的单元格。 */
      rows: MarkdownInline[][][]
    }
  | {
      /** 引用块标记。 */
      type: 'quote'
      /** 引用内部的嵌套块。 */
      blocks: MarkdownBlock[]
    }
  | {
      /** 水平分隔线标记。 */
      type: 'rule'
    }

const heading = /^ {0,3}(#{1,6})[ \t]+(.+)$/
const fence = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^\n]*$/
const quote = /^ {0,3}>[ \t]?(.*)$/
const rule = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/
const listItem = /^ {0,3}(?:(\d{1,9})[.)]|[-+*])[ \t]+(.*)$/

const listContent = (source: string): MarkdownInline[] => {
  const task = /^\[([ xX])\]\s+/.exec(source)
  if (!task) return parseMarkdownInline(source)
  return [
    { type: 'checkbox', checked: task[1] !== ' ' },
    ...parseMarkdownInline(source.slice(task[0].length)),
  ]
}

const tableCells = (line: string) => {
  const cells = ['']
  const row = line.trim()
  for (let i = 0; i < row.length; i++) {
    const c = row[i]
    if (c === '|') {
      cells.push('')
    } else if (c === '\\' && i + 1 < row.length) {
      const next = row[++i]
      cells[cells.length - 1] += next === '|' ? next : c + next
    } else {
      cells[cells.length - 1] += c
    }
  }
  if (cells[0] === '') {
    cells.shift()
  }
  if (cells.at(-1) === '') {
    cells.pop()
  }
  return cells.map((cell) => cell.trim())
}

const tableHeader = (line: string, divider?: string) => {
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

/**
 * 解析受支持的行内标记并限制递归层数。
 * @example parseMarkdownInline(source, depth)
 */
export const parseMarkdownInline = (source: string, depth = 0): MarkdownInline[] => {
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

const parseBlocks = (lines: string[], depth = 0): MarkdownBlock[] => {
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
      const isOrdered = Boolean(item[1])
      const items = [listContent(item[2])]
      while (index < lines.length && !rule.test(lines[index])) {
        const next = listItem.exec(lines[index])
        if (!next || Boolean(next[1]) !== isOrdered) {
          break
        }
        items.push(listContent(next[2]))
        index++
      }
      blocks.push({
        type: 'list',
        ordered: isOrdered,
        start: isOrdered ? Number(item[1]) : 1,
        items,
      })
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

/**
 * 将画布说明文字解析为可显示的 Markdown 内容块。
 * @example parseBoardMarkdown('**第二格** 拉近镜头')
 */
export const parseBoardMarkdown = (source: string): MarkdownBlock[] => {
  return parseBlocks(source.replace(/\r\n?/g, '\n').split('\n'))
}
