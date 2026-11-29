import type { Layer } from './model'

const open = /^[「『（【《〈“‘(]$/u
const close = /^[」』）】》〉”’)，。、．；：？！!?.,]$/u
const brackets: Record<string, string> = {
  '「': '﹁',
  '」': '﹂',
  '『': '﹃',
  '』': '﹄',
  '（': '︵',
  '）': '︶',
}
export interface TextUnit {
  text: string
  display: string
  cells: number
  kind: 'glyph' | 'pair' | 'combined'
}

export function textUnits(text: string, vertical: boolean, combine: boolean): TextUnit[] {
  const chars = Array.from(text)
  const result: TextUnit[] = []
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    const next = chars[i + 1] ?? ''
    if (vertical && next && (c === '—' || c === '…') && c === next) {
      result.push({ text: c + next, display: c + next, cells: 2, kind: 'pair' })
      i++
    } else if (vertical && combine && /^[!?！？]{2}$/u.test(c + next)) {
      result.push({ text: c + next, display: c + next, cells: 1, kind: 'combined' })
      i++
    } else
      result.push({ text: c, display: (vertical && brackets[c]) || c, cells: 1, kind: 'glyph' })
  }
  return result
}

export function layoutText(
  layer: Layer,
  width = layer.width,
  height = layer.height,
  text = layer.text,
  measure = (s: string, size: number) => Array.from(s).length * size,
) {
  const balloon = layer.kind === 'balloon'
  const inset = balloon && layer.balloonStyle !== 'caption' && layer.balloonStyle ? 0.15 : 0
  const padding = layer.textPadding ?? (balloon ? 14 : Math.min(12, layer.fontSize * 0.25))
  const usableWidth = Math.max(1, width * (1 - 2 * inset) - 2 * padding)
  const usableHeight = Math.max(1, height * (1 - 2 * inset) - 2 * padding)
  const vertical = layer.vertical
  const max = vertical ? usableHeight : usableWidth
  const spacing = layer.letterSpacing ?? 0
  const paragraphs = text.split('\n').map((p) => {
    const groups: TextUnit[][] = []
    for (const unit of textUnits(p, vertical, !!layer.tateChuYoko)) {
      const prev = groups.at(-1)
      if (vertical && prev && (open.test(prev.at(-1)!.text) || close.test(unit.text[0])))
        prev.push(unit)
      else groups.push([unit])
    }
    return groups
  })
  function wrap(size: number) {
    const lineHeight = size * (layer.lineHeight ?? (layer.balloonStyle ? 1.35 : 1.4))
    const advance = size + spacing
    const lines: TextUnit[][] = []
    const extents: number[] = []
    let overflow = false
    for (const groups of paragraphs) {
      let line: TextUnit[] = []
      let length = 0
      let raw = ''
      for (const group of groups) {
        const str = group.map((u) => u.text).join('')
        const extent = group.reduce((n, u) => n + u.cells * advance, 0)
        const horizontal = (value: string) =>
          measure(value, size) + Math.max(0, Array.from(value).length - 1) * spacing
        let total = vertical ? length + extent : horizontal(raw + str)
        if (line.length && total > max) {
          lines.push(line)
          extents.push(length)
          line = []
          raw = ''
          total = vertical ? extent : horizontal(str)
        }
        line.push(...group)
        raw += str
        length = total
        if (total > max) overflow = true
      }
      lines.push(line)
      extents.push(length)
    }
    overflow ||= !!text && lines.length * lineHeight > (vertical ? usableWidth : usableHeight)
    return {
      lines,
      extents,
      size,
      lineHeight,
      advance,
      overflow,
      width,
      height,
      left: (width - usableWidth) / 2,
      top: (height - usableHeight) / 2,
      usableWidth,
      usableHeight,
    }
  }
  let result = wrap(layer.fontSize)
  if (balloon && layer.balloonStyle && layer.autoFit !== false && result.overflow) {
    let low = 8
    let high = Math.floor(layer.fontSize)
    result = wrap(8)
    while (low <= high) {
      const mid = Math.floor((low + high) / 2)
      const candidate = wrap(mid)
      if (candidate.overflow) high = mid - 1
      else {
        result = candidate
        low = mid + 1
      }
    }
  }
  return result
}
export function balloonOverflows(layer: Layer, layout: typeof layoutText = layoutText) {
  return (
    layout(layer).overflow ||
    !!layer.lobes?.some(
      (l) => layout(layer, l.width * layer.width, l.height * layer.height, l.text).overflow,
    )
  )
}
