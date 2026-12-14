import type { ImageMask } from '../../src/shared/regions'
import { edgePixels, sampleGeometry, type Offset } from './sample-repair'

type Raster = Pick<ImageData, 'data' | 'width' | 'height'>

// Search a bounded neighbourhood for a similar edge. A patch is a translation
// of real source pixels. Never feed the defective interior back into the guess.
export function nearestTexture(raster: Raster, mask: ImageMask): Offset | undefined {
  const { width, height, data } = raster
  const { valid, minX, maxX, minY, maxY, nearby, w, h } = sampleGeometry(raster, mask)
  if (mask.inverted || !nearby.length) return
  function gray(at: number) {
    return (data[at] * 54 + data[at + 1] * 183 + data[at + 2] * 19) / 256
  }
  // A single ring can fall between two thin ink lines. Check across the
  // seam as well as the surrounding tone, at the search raster's scale.
  const samples = [0.7, 2, 3.5]
    .flatMap((distance) => edgePixels(width, height, mask.points, distance))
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
  function consider(dx: number, dy: number) {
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
      )
        continue
      const difference = value - gray(i + delta)
      squared += difference * difference
      if (Math.abs(difference) > 96) breaks++
      count++
    }
    if (count < samples.length * 0.84) return
    // Prefer short offsets when matches are close. Missing boundary pixels
    // incur a penalty rather than making clipped candidates look better.
    const score = squared / count + (1 - count / samples.length) * 1024 + Math.hypot(dx, dy) * 0.12
    if (ranked.length === 8 && ranked[7].score <= score) return
    ranked.push({ dx, dy, score, aligned: squared / count <= 20 ** 2 && breaks / count <= 0.012 })
    ranked.sort((a, b) => a.score - b.score)
    if (ranked.length > 8) ranked.pop()
  }
  for (const { dx, dy } of nearby) consider(dx, dy)
  for (let y = y0; y <= y1; y += step) {
    consider(0, y)
    for (let x = x0; x <= x1; x += step) consider(x, y)
  }
  for (let x = x0; x <= x1; x += step) consider(x, 0)
  for (let spacing = step; spacing > 1;) {
    const next = Math.max(1, Math.floor(spacing / 3))
    for (const { dx, dy } of [...ranked]) {
      for (let i = -3; i <= 3; i++)
        for (let j = -3; j <= 3; j++) consider(dx + i * next, dy + j * next)
    }
    spacing = next
  }
  // A broken stroke is usually more distracting than a small tone shift.
  // Leave the manual offset untouched when there is no plausible match.
  const best = ranked.find((candidate) => candidate.aligned)
  if (best) return { dx: best.dx, dy: best.dy }
}

export function matchTexture(image: HTMLImageElement, mask: ImageMask) {
  // Keep memory and search time bounded even on large print originals.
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
