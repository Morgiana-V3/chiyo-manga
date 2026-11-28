import { adoptedPages, type Project } from './model'

export type BookBinding = { direction: 'rtl' | 'ltr'; firstSingle: boolean }
export const defaultBinding: BookBinding = { direction: 'rtl', firstSingle: true }

// Slots index the original project.pages. A numeric input describes an already filtered sequence.
export function bookSpreads(
  source: Project | number,
  binding = (typeof source === 'number' ? undefined : source.binding) ?? defaultBinding,
): [number | null, number | null][] {
  const indices =
    typeof source === 'number'
      ? Array.from({ length: source }, (_, i) => i)
      : adoptedPages(source).map((p) => source.pages.indexOf(p))
  const spreads: [number | null, number | null][] = []
  let index = 0
  function pair(first: number | null, second: number | null) {
    spreads.push(binding.direction === 'rtl' ? [second, first] : [first, second])
  }
  if (indices.length && binding.firstSingle) {
    pair(null, indices[index++])
  }
  while (index < indices.length) {
    const first = indices[index++]
    pair(first, indices[index++] ?? null)
  }
  return spreads
}
