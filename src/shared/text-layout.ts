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
  '《': '︽',
  '》': '︾',
  '〈': '︿',
  '〉': '﹀',
  '【': '︻',
  '】': '︼',
  '〔': '︹',
  '〕': '︺',
  '［': '﹇',
  '］': '﹈',
  '｛': '︷',
  '｝': '︸',
  '“': '﹃',
  '”': '﹄',
  '‘': '﹁',
  '’': '﹂',
  '—': '︱',
  '…': '︙',
  '，': '︐',
  '、': '︑',
  '。': '︒',
  '！': '︕',
  '？': '︖',
  '：': '︓',
  '；': '︔',
}
export interface TextUnit {
  text: string
  display: string
  cells: number
  kind: 'glyph' | 'pair' | 'combined' | 'ruby'
  rotate?: boolean
  reading?: string
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const ascii = /^[A-Za-z0-9]$/u
const extendedClosing = '］｝〕〗〙〛】〉》ー〜～‼⁇⁈⁉・｡､'
const extendedOpening = '［｛〔〖〘〚【〈《'
const japaneseClosing = 'ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々ゝゞヽヾ〻'

export function textUnits(
  text: string,
  vertical: boolean,
  combine: boolean,
  ruby = false,
  compact = false,
): TextUnit[] {
  if (vertical && ruby) {
    const result: TextUnit[] = []
    let end = 0
    for (const match of text.matchAll(/｜([^｜《》\n]{1,24})《([^｜《》\n]{1,48})》/gu)) {
      result.push(...textUnits(text.slice(end, match.index), vertical, combine, false, compact))
      const base = match[1]
      const reading = match[2]
      const baseCount = [...graphemes.segment(base)].length
      const readingCount = [...graphemes.segment(reading)].length
      result.push({
        text: match[0],
        display: base,
        cells: Math.max(baseCount, Math.ceil(readingCount * 0.44)),
        kind: 'ruby',
        reading,
      })
      end = match.index + match[0].length
    }
    result.push(...textUnits(text.slice(end), vertical, combine, false, compact))
    return result
  }
  const chars = [...graphemes.segment(text)].map(({ segment }) => segment)
  const result: TextUnit[] = []
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    const next = chars[i + 1] ?? ''
    if (vertical && next && (c === '—' || c === '…') && c === next) {
      result.push({ text: c + next, display: c + next, cells: 2, kind: 'pair', rotate: true })
      i++
    } else if (vertical && combine && /^[!?！？]{2}$/u.test(c + next)) {
      result.push({ text: c + next, display: c + next, cells: 1, kind: 'combined' })
      i++
    } else if (vertical && combine && ascii.test(c) && !ascii.test(chars[i - 1] ?? '')) {
      const run =
        chars
          .slice(i, i + 5)
          .join('')
          .match(/^[a-z0-9]+/iu)?.[0] ?? c
      if (/^([0-9]{1,2}|[A-Za-z][A-Za-z0-9]{0,2})$/u.test(run)) {
        result.push({ text: run, display: run, cells: 1, kind: 'combined' })
        i += run.length - 1
      } else {
        result.push({ text: c, display: c, cells: 1, kind: 'glyph' })
      }
    } else {
      result.push({
        text: c,
        display: (vertical && brackets[c]) || c,
        cells: vertical && compact && '，。、'.includes(c) ? 0.75 : 1,
        kind: 'glyph',
        rotate: vertical && (c === '～' || c === '〜'),
      })
    }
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
  const language = layer.verticalLanguage ?? 'basic'
  const paragraphs = text.split('\n').map((p) => {
    const groups: TextUnit[][] = []
    for (const unit of textUnits(
      p,
      vertical,
      !!layer.tateChuYoko,
      !!layer.verticalRuby,
      !!layer.compactPunctuation,
    )) {
      const prev = groups.at(-1)
      const last = prev?.at(-1)?.text.at(-1) ?? ''
      const first = unit.text[0]
      const extended =
        language !== 'basic' &&
        ((last && extendedOpening.includes(last)) || extendedClosing.includes(first))
      const basic = open.test(prev?.at(-1)?.text ?? '') || close.test(first)
      if (prev && (basic || extended || (language === 'ja' && japaneseClosing.includes(first)))) {
        prev.push(unit)
      } else {
        groups.push([unit])
      }
    }
    return groups
  })
  const hasRuby = paragraphs.some((groups) =>
    groups.some((group) => group.some((unit) => unit.kind === 'ruby')),
  )
  function wrap(size: number) {
    const lineHeight =
      size * Math.max(hasRuby ? 1.55 : 1, layer.lineHeight ?? (layer.balloonStyle ? 1.35 : 1.4))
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
