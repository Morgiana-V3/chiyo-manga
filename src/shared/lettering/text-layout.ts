/** 根据字形、书写方向和可用空间安排台词，处理换行、标点偏移与对齐。 */
import type { Layer } from '@/shared/schema/project'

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
// 平移依据标点墨迹中心。压缩标点间距后，字体的占位框可能几乎全部位于上一格。
/**
 * 按字体实际边界计算竖排标点的定位偏移。
 * @example markOffset({ metrics, size, extent, isUpperRight })
 */
export const markOffset = ({
  metrics,
  size,
  extent,
  isUpperRight,
}: {
  metrics: Pick<
    TextMetrics,
    | 'actualBoundingBoxLeft'
    | 'actualBoundingBoxRight'
    | 'actualBoundingBoxAscent'
    | 'actualBoundingBoxDescent'
  >
  size: number
  extent: number
  isUpperRight: boolean
}) => {
  const {
    actualBoundingBoxLeft: left,
    actualBoundingBoxRight: right,
    actualBoundingBoxAscent: ascent,
    actualBoundingBoxDescent: descent,
  } = metrics
  const width = left + right
  const height = ascent + descent
  if (![width, height].every((n) => Number.isFinite(n) && n > 0)) return
  const dx = isUpperRight ? Math.max(0, size - width) * 0.28 : 0
  const dy = isUpperRight ? -Math.max(0, extent - height) * 0.23 : 0
  return { x: (left - right) / 2 + dx, y: (ascent - descent) / 2 + dy }
}

type TextUnit = {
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

/**
 * 按排版方向及合字、注音等设置将文本拆成排字单元。
 * @example const units = textUnits(options)
 */
export const textUnits = ({
  text,
  isVertical,
  isCombined,
  isRuby = false,
  isCompact = false,
}: {
  text: string
  isVertical: boolean
  isCombined: boolean
  isRuby?: boolean
  isCompact?: boolean
}): TextUnit[] => {
  if (isVertical && isRuby) {
    const result: TextUnit[] = []
    let end = 0
    for (const match of text.matchAll(/｜([^｜《》\n]{1,24})《([^｜《》\n]{1,48})》/gu)) {
      result.push(
        ...textUnits({
          text: text.slice(end, match.index),
          isVertical: isVertical,
          isCombined: isCombined,
          isRuby: false,
          isCompact: isCompact,
        }),
      )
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
    result.push(
      ...textUnits({
        text: text.slice(end),
        isVertical: isVertical,
        isCombined: isCombined,
        isRuby: false,
        isCompact: isCompact,
      }),
    )
    return result
  }
  const chars = [...graphemes.segment(text)].map(({ segment }) => segment)
  const result: TextUnit[] = []
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    const next = chars[i + 1] ?? ''
    if (isVertical && next && (c === '—' || c === '…') && c === next) {
      result.push({ text: c + next, display: c + next, cells: 2, kind: 'pair', rotate: true })
      i++
    } else if (isVertical && isCombined && /^[!?！？]{2}$/u.test(c + next)) {
      result.push({ text: c + next, display: c + next, cells: 1, kind: 'combined' })
      i++
    } else if (isVertical && isCombined && ascii.test(c) && !ascii.test(chars[i - 1] ?? '')) {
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
        display: (isVertical && brackets[c]) || c,
        cells: isVertical && isCompact && '，。、'.includes(c) ? 0.75 : 1,
        kind: 'glyph',
        rotate: isVertical && (c === '～' || c === '〜'),
      })
    }
  }
  return result
}

// 只在显式段落内重排，整体移动排字组合以保留标点、注音和纵排配对。
const balanceParagraph = ({
  lines,
  extents,
  first,
  groups,
  max,
  measureLine,
}: {
  lines: TextUnit[][]
  extents: number[]
  first: number
  groups: TextUnit[][]
  max: number
  measureLine: (units: TextUnit[]) => number
}) => {
  const count = lines.length - first
  if (count < 2 || count > 16 || groups.length > 512) return
  const groupStarts = new Set(groups.map((group) => group[0]))
  for (let pass = 1; pass < count; pass++) {
    let hasChanged = false
    for (let index = lines.length - 1; index > first; index--) {
      while (extents[index - 1] > extents[index]) {
        const previous = lines[index - 1]
        let start = previous.length - 1
        while (start > 0 && !groupStarts.has(previous[start])) {
          start--
        }
        if (start <= 0) {
          break
        }
        const left = previous.slice(0, start)
        const right = [...previous.slice(start), ...lines[index]]
        const before = extents[index - 1] - extents[index]
        const leftWidth = measureLine(left)
        const rightWidth = measureLine(right)
        if (rightWidth > max || leftWidth > max || Math.abs(leftWidth - rightWidth) >= before) {
          break
        }
        lines[index - 1] = left
        lines[index] = right
        extents[index - 1] = leftWidth
        extents[index] = rightWidth
        hasChanged = true
      }
    }
    if (!hasChanged) {
      break
    }
  }
}

// 自动换行只确定字符分组，保留作者刻意断行后在框内安排的位置。
/**
 * 取得对白图层生效的对齐方式。
 * @example dialogueAlign(layer)
 */
export const dialogueAlign = (layer: Layer) => {
  if (layer.dialogueAlign) return layer.dialogueAlign
  if (layer.kind === 'balloon' && layer.balloonStyle && layer.balloonStyle !== 'borderless')
    return layer.balloonStyle === 'caption' ? 'center' : 'columns'
  return layer.balanceDialogue ? 'center' : 'top'
}

/**
 * 按气泡样式和文字留白计算排字内缩量。
 * @example balloonInset(layer)
 */
export const balloonInset = (layer: Layer) => {
  if (layer.kind !== 'balloon' || !layer.balloonStyle || layer.balloonStyle === 'caption') return 0
  if (layer.balloonInk === 'shock') return 0.245
  if (layer.balloonInk === 'flame') return 0.18
  return 0.15
}

/**
 * 根据可用宽高和字体测量结果试排文字，返回字形位置与溢出状态。
 * @example const layout = layoutText({ layer, width, height, text, measure })
 */
export const layoutText = ({
  layer,
  width = layer.width,
  height = layer.height,
  text = layer.text,
  measure = (s: string, size: number) => Array.from(s).length * size,
}: {
  layer: Layer
  width?: number
  height?: number
  text?: string
  measure?: (s: string, size: number) => number
}) => {
  const isBalloon = layer.kind === 'balloon'
  const inset = balloonInset(layer)
  const padding = layer.textPadding ?? (isBalloon ? 14 : Math.min(12, layer.fontSize * 0.25))
  const usableWidth = Math.max(1, width * (1 - 2 * inset) - 2 * padding)
  const usableHeight = Math.max(1, height * (1 - 2 * inset) - 2 * padding)
  const isVertical = layer.vertical
  // 宽 340 像素的椭圆两侧各留 15% 后可能得到略小于 238 的浮点值。容许精确贴合，避免误换行或移动墨迹。
  const epsilon = 1e-8
  const max = (isVertical ? usableHeight : usableWidth) + epsilon
  const cross = (isVertical ? usableWidth : usableHeight) + epsilon
  const spacing = layer.letterSpacing ?? 0
  const language = layer.verticalLanguage ?? 'basic'
  const paragraphs = text.split('\n').map((p) => {
    const groups: TextUnit[][] = []
    for (const unit of textUnits({
      text: p,
      isVertical: isVertical,
      isCombined: !!layer.tateChuYoko,
      isRuby: !!layer.verticalRuby,
      isCompact: !!layer.compactPunctuation,
    })) {
      const prev = groups.at(-1)
      const last = prev?.at(-1)?.text.at(-1) ?? ''
      const first = unit.text[0]
      const isExtended =
        language !== 'basic' &&
        ((last && extendedOpening.includes(last)) || extendedClosing.includes(first))
      const isBasic = open.test(prev?.at(-1)?.text ?? '') || close.test(first)
      if (
        prev &&
        (isBasic || isExtended || (language === 'ja' && japaneseClosing.includes(first)))
      ) {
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
  const wrap = ({ size, isBalanced = false }: { size: number; isBalanced?: boolean }) => {
    const lineHeight =
      size * Math.max(hasRuby ? 1.55 : 1, layer.lineHeight ?? (layer.balloonStyle ? 1.35 : 1.4))
    const advance = size + spacing
    const lines: TextUnit[][] = []
    const extents: number[] = []
    const horizontal = (value: string) =>
      measure(value, size) + Math.max(0, Array.from(value).length - 1) * spacing
    const measureLine = (units: TextUnit[]) =>
      isVertical
        ? units.reduce((sum, unit) => sum + unit.cells * advance, 0)
        : horizontal(units.map((unit) => unit.text).join(''))
    let isOverflow = false
    for (const groups of paragraphs) {
      const first = lines.length
      let line: TextUnit[] = []
      let length = 0
      let raw = ''
      for (const group of groups) {
        const str = group.map((u) => u.text).join('')
        const extent = group.reduce((n, u) => n + u.cells * advance, 0)
        let total = isVertical ? length + extent : horizontal(raw + str)
        if (line.length && total > max) {
          lines.push(line)
          extents.push(length)
          line = []
          raw = ''
          total = isVertical ? extent : horizontal(str)
        }
        line.push(...group)
        raw += str
        length = total
        if (total > max) {
          isOverflow = true
        }
      }
      lines.push(line)
      extents.push(length)
      if (isBalanced) {
        balanceParagraph({ lines, extents, first, groups, max, measureLine })
      }
    }
    isOverflow ||= !!text && lines.length * lineHeight > cross
    return {
      lines,
      extents,
      size,
      lineHeight,
      advance,
      overflow: isOverflow,
      width,
      height,
      left: (width - usableWidth) / 2,
      top: (height - usableHeight) / 2,
      columnTop: (height - usableHeight) / 2,
      usableWidth,
      usableHeight,
    }
  }
  let result = wrap({ size: layer.fontSize })
  if (isBalloon && layer.balloonStyle && layer.autoFit !== false && result.overflow) {
    let low = 8
    let high = Math.floor(layer.fontSize)
    result = wrap({ size: 8 })
    while (low <= high) {
      const mid = Math.floor((low + high) / 2)
      const candidate = wrap({ size: mid })
      if (candidate.overflow) {
        high = mid - 1
      } else {
        result = candidate
        low = mid + 1
      }
    }
  }
  if (
    isBalloon &&
    layer.balanceDialogue &&
    !result.overflow &&
    result.lines.length > paragraphs.length
  ) {
    result = wrap({ size: result.size, isBalanced: true })
  }
  const align = dialogueAlign(layer)
  if (isBalloon && isVertical && !result.overflow && align !== 'top') {
    result.columnTop = (height - Math.max(0, ...result.extents)) / 2
  }
  const columnTops = result.extents.map((extent) =>
    isBalloon && isVertical && !result.overflow && align === 'columns'
      ? (height - extent) / 2
      : result.columnTop,
  )
  return { ...result, columnTops }
}

/**
 * 判断气泡内文字是否超出可用范围。
 * @example balloonOverflows(layer, layout)
 */
export const balloonOverflows = (layer: Layer, layout: typeof layoutText = layoutText) => {
  return (
    layout({ layer }).overflow ||
    !!layer.lobes?.some(
      (l) =>
        layout({
          layer,
          width: l.width * layer.width,
          height: l.height * layer.height,
          text: l.text,
        }).overflow,
    )
  )
}
