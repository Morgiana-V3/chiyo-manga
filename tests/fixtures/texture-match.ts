/** 在旧修复样本上验证纹理匹配与偏移选择。 */
import type { ImageMask } from '@/shared/artwork/regions'

import { edgePixels, sampleGeometry, type Offset } from './sample-repair'

type Raster = Pick<ImageData, 'data' | 'width' | 'height'>

// 在邻近区域匹配相似边缘，只平移真实像素，避免把缺陷区域带入修复结果。
export const nearestTexture = (raster: Raster, mask: ImageMask): Offset | undefined => {
  const { width, height, data } = raster
  const { valid, minX, maxX, minY, maxY, nearby, w, h } = sampleGeometry(raster, mask)
  if (mask.inverted || !nearby.length) return
  const gray = (at: number) => {
    return (data[at] * 54 + data[at + 1] * 183 + data[at + 2] * 19) / 256
  }
  // 单圈采样可能落在两条细线之间，因此在搜索图的尺度下同时检查接缝与周围色调。
  const samples = [0.7, 2, 3.5]
    .flatMap((distance) => edgePixels({ width, height, points: mask.points, distance }))
    .flatMap(([x, y]) => {
      const i = (y * width + x) * 4
      return data[i + 3] >= 250 ? [{ x, y, i, value: gray(i) }] : []
    })
  if (samples.length < 6) return
  const reach = Math.min(480, Math.max(54, Math.ceil(Math.max(w, h) * 1.65)))
  const x0 = Math.max(minX, -w - reach)
  const x1 = Math.min(maxX, w + reach)
  const y0 = Math.max(minY, -h - reach)
  const y1 = Math.min(maxY, h + reach)
  const step = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / 50))
  const ranked: (Offset & { score: number; aligned: boolean })[] = []
  const seen = new Set<number>()
  const consider = (dx: number, dy: number) => {
    if ((Math.abs(dx) < w && Math.abs(dy) < h) || !valid({ dx, dy })) return
    const key = (dy - minY) * (maxX - minX + 1) + dx - minX
    if (seen.has(key)) return
    seen.add(key)
    const delta = (dy * width + dx) * 4
    let squared = 0
    let count = 0
    let breaks = 0
    for (const { x, y, i, value } of samples) {
      if (
        x + dx < 0 ||
        x + dx >= width ||
        y + dy < 0 ||
        y + dy >= height ||
        data[i + delta + 3] < 250
      ) {
        continue
      }
      const difference = value - gray(i + delta)
      squared += difference * difference
      if (Math.abs(difference) > 96) {
        breaks++
      }
      count++
    }
    if (count < samples.length * 0.84) return
    // 结果接近时优先选短偏移。边缘像素缺失时扣分，避免偏向被裁掉一部分的候选区域。
    const score = squared / count + (1 - count / samples.length) * 1024 + Math.hypot(dx, dy) * 0.12
    if (ranked.length === 8 && ranked[7].score <= score) return
    ranked.push({ dx, dy, score, aligned: squared / count <= 20 ** 2 && breaks / count <= 0.012 })
    ranked.sort((a, b) => a.score - b.score)
    if (ranked.length > 8) {
      ranked.pop()
    }
  }
  for (const { dx, dy } of nearby) {
    consider(dx, dy)
  }
  for (let y = y0; y <= y1; y += step) {
    consider(0, y)
    for (let x = x0; x <= x1; x += step) {
      consider(x, y)
    }
  }
  for (let x = x0; x <= x1; x += step) {
    consider(x, 0)
  }
  for (let spacing = step; spacing > 1;) {
    const next = Math.max(1, Math.floor(spacing / 3))
    for (const { dx, dy } of [...ranked]) {
      for (let i = -3; i <= 3; i++) {
        for (let j = -3; j <= 3; j++) {
          consider(dx + i * next, dy + j * next)
        }
      }
    }
    spacing = next
  }
  // 断线比轻微的色差更明显，找不到可靠匹配时保留手动偏移。
  const best = ranked.find((candidate) => candidate.aligned)
  if (best) return { dx: best.dx, dy: best.dy }
}

export const matchTexture = (image: HTMLImageElement, mask: ImageMask) => {
  // 印刷原图尺寸较大，需限制内存占用和搜索时间。
  const width = image.naturalWidth
  const height = image.naturalHeight
  const scale = Math.min(1, 1536 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const best = nearestTexture(ctx.getImageData(0, 0, canvas.width, canvas.height), mask)
  if (!best) return
  const g = sampleGeometry({ width, height }, mask)
  const result = g.offset((best.dx * width) / canvas.width, (best.dy * height) / canvas.height)
  if (g.valid(result) && (Math.abs(result.dx) >= g.w || Math.abs(result.dy) >= g.h)) return result
}
