const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
function characters(text: string) {
  return Array.from(graphemes.segment(text), (part) => part.segment)
}
type Run = { text: string; changed: boolean }

function runs(chars: string[], matches: Set<number>) {
  const result: Run[] = []
  for (const [index, text] of chars.entries()) {
    const changed = !matches.has(index)
    const last = result.at(-1)
    if (last?.changed === changed) last.text += text
    else result.push({ text, changed })
  }
  return result
}

// Mark insertions and deletions without splitting ruby marks or emoji. A very
// long rewrite falls back to the common prefix and suffix to bound memory.
export function compareDialogue(printed: string, script: string) {
  const a = characters(printed)
  const b = characters(script)
  const left = new Set<number>()
  const right = new Set<number>()
  function same(i: number, j: number) {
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
  while (m > start && n > start && a[m - 1] === b[n - 1]) same(--m, --n)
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
      if (a[i] === b[j]) same(i++, j++)
      else if (scores[k + 1] > scores[k + cols]) j++
      else i++
    }
  }
  return { printed: runs(a, left), script: runs(b, right) }
}
