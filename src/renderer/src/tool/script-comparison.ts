/** 对照原剧本与已排台词，标出文字差异和可能需要校对的位置。 */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const characters = (text: string) => {
  return Array.from(graphemes.segment(text), (part) => part.segment)
}
type Run = { text: string; changed: boolean }

const runs = (chars: string[], matches: Set<number>) => {
  const result: Run[] = []
  for (const [index, text] of chars.entries()) {
    const hasChanged = !matches.has(index)
    const last = result.at(-1)
    if (last?.changed === hasChanged) {
      last.text += text
    } else {
      result.push({ text, changed: hasChanged })
    }
  }
  return result
}

// 按完整字符标记增删，避免拆开注音与表情。长篇改写只比较公共前后缀以控制内存。
/**
 * 对比成稿对白与脚本文字，返回两侧可着色的差异片段。
 * @example compareDialogue('再见。', '明天见。')
 */
export const compareDialogue = (printed: string, script: string) => {
  const a = characters(printed)
  const b = characters(script)
  const left = new Set<number>()
  const right = new Set<number>()
  const same = (i: number, j: number) => {
    left.add(i)
    right.add(j)
  }
  let start = 0
  let m = a.length
  let n = b.length
  while (start < m && start < n && a[start] === b[start]) {
    same(start, start)
    start++
  }
  while (m > start && n > start && a[m - 1] === b[n - 1]) {
    same(--m, --n)
  }
  const cols = n - start + 1
  const cells = (m - start + 1) * cols
  if (m > start && n > start && cells <= 65536) {
    const scores = new Uint16Array(cells)
    for (let i = m - 1; i >= start; i--) {
      for (let j = n - 1; j >= start; j--) {
        const k = (i - start) * cols + (j - start)
        scores[k] =
          a[i] === b[j] ? scores[k + cols + 1] + 1 : Math.max(scores[k + 1], scores[k + cols])
      }
    }
    let i = start
    let j = start
    while (i < m && j < n) {
      const k = (i - start) * cols + (j - start)
      if (a[i] === b[j]) {
        same(i++, j++)
      } else if (scores[k + 1] > scores[k + cols]) {
        j++
      } else {
        i++
      }
    }
  }
  return { printed: runs(a, left), script: runs(b, right) }
}
