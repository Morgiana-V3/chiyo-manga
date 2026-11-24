export type BookBinding = { direction: 'rtl' | 'ltr'; firstSingle: boolean }
export const defaultBinding: BookBinding = { direction: 'rtl', firstSingle: true }

// Slots are always physical left and right. A blank slot belongs to the preview only.
export function bookSpreads(count: number, binding: BookBinding): [number | null, number | null][] {
  const spreads: [number | null, number | null][] = []
  let index = 0
  function pair(first: number | null, second: number | null) {
    spreads.push(binding.direction === 'rtl' ? [second, first] : [first, second])
  }
  if (count > 0 && binding.firstSingle) {
    pair(null, index++)
  }
  while (index < count) {
    const first = index++
    pair(first, index < count ? index++ : null)
  }
  return spreads
}
