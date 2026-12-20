/** 将图像按灰度出稿要求合成到白底，统计残余色彩和像素分布。 */
const compositeOnWhite = (channel: number, alpha: number): number => {
  return alpha === 255 ? channel : Math.round(255 + ((channel - 255) * alpha) / 255)
}
const grayLevel = (r: number, g: number, b: number): number => {
  return Math.floor((2126 * r + 7152 * g + 722 * b + 5000) / 10000)
}

/**
 * 把 RGBA 数据转换为每像素一个字节的灰度数据。
 * @example grayPixels(rgba)
 */
export const grayPixels = (rgba: Uint8Array): Uint8Array => {
  const plane = new Uint8Array(rgba.length / 4)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    const alpha = rgba[i + 3]
    plane[j] = grayLevel(
      compositeOnWhite(rgba[i], alpha),
      compositeOnWhite(rgba[i + 1], alpha),
      compositeOnWhite(rgba[i + 2], alpha),
    )
  }
  return plane
}
const colorSpread = (r: number, g: number, b: number): number => {
  return Math.max(r, g, b) - Math.min(r, g, b)
}

/**
 * 按像素通道差计算色差分布及峰值。
 * @example const stats = colorStats(rgba)
 */
export const colorStats = (rgba: Uint8ClampedArray) => {
  const bins: number[] = Array(256).fill(0)
  let peak = 0
  let peakIndex = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3]
    const spread = colorSpread(
      compositeOnWhite(rgba[i], alpha),
      compositeOnWhite(rgba[i + 1], alpha),
      compositeOnWhite(rgba[i + 2], alpha),
    )
    bins[spread]++
    if (spread > peak) {
      peak = spread
      peakIndex = i / 4
    }
  }
  return { bins, peak, peakIndex }
}
type ColorStats = ReturnType<typeof colorStats>

/**
 * 统计色差大于给定容差的像素数。
 * @example residualCount(stats, 2)
 */
export const residualCount = (stats: ColorStats, tolerance: number) => {
  return stats.bins.slice(tolerance + 1).reduce((a, b) => a + b, 0)
}
