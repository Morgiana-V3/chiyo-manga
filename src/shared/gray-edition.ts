export function onWhite(channel: number, alpha: number): number {
  return alpha === 255 ? channel : Math.round(255 + ((channel - 255) * alpha) / 255)
}
export function grayLevel(r: number, g: number, b: number): number {
  return Math.floor((2126 * r + 7152 * g + 722 * b + 5000) / 10000)
}
export function grayPixels(rgba: Uint8Array): Uint8Array {
  const plane = new Uint8Array(rgba.length / 4)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    const alpha = rgba[i + 3]
    plane[j] = grayLevel(
      onWhite(rgba[i], alpha),
      onWhite(rgba[i + 1], alpha),
      onWhite(rgba[i + 2], alpha),
    )
  }
  return plane
}
export function colorSpread(r: number, g: number, b: number): number {
  return Math.max(r, g, b) - Math.min(r, g, b)
}
export function colorStats(rgba: Uint8ClampedArray) {
  const bins: number[] = Array(256).fill(0)
  let peak = 0
  let peakIndex = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]
    const spread = colorSpread(
      onWhite(rgba[i], alpha),
      onWhite(rgba[i + 1], alpha),
      onWhite(rgba[i + 2], alpha),
    )
    bins[spread]++
    if (spread > peak) {
      peak = spread
      peakIndex = i / 4
    }
  }
  return { bins, peak, peakIndex }
}
export type ColorStats = ReturnType<typeof colorStats>
export function residualCount(stats: ColorStats, tolerance: number) {
  return stats.bins.slice(tolerance + 1).reduce((a, b) => a + b, 0)
}
