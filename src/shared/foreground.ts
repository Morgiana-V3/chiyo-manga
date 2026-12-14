import { z } from 'zod'

const unit = z.number().min(0).max(1)
export const matteSchema = z.object({
  sourceId: z.string().uuid(),
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  threshold: z.number().int().min(150).max(254),
  gap: z.number().int().min(0).max(3),
  onlyMarkedBackground: z.boolean().optional(),
  marks: z
    .array(
      z.object({
        mode: z.enum(['clearArea', 'protect', 'erase']),
        x: unit,
        y: unit,
        radius: z.number().min(0.001).max(0.08),
      }),
    )
    .max(256),
})
export type Matte = z.infer<typeof matteSchema>

// Preserve old project recipes, including hand-painted masks, when loading an archive.
// New cutouts use an automatic separation of connected white paper only.
export function whitePaperMatte(source: {
  id: string
  sha256: string
  width: number
  height: number
}): Matte {
  // Tiny breaks in a drawn contour scale with the resolution of the original.
  // Bridge roughly 0.2% of its shorter side, bounded to protect fine details.
  const gap = Math.max(1, Math.min(3, Math.round(Math.min(source.width, source.height) / 450)))
  return { sourceId: source.id, sourceHash: source.sha256, threshold: 242, gap, marks: [] }
}

// Work on source pixels, so the saved result is independent of preview scale.
export function extractForeground(rgba: Uint8Array, width: number, height: number, recipe: Matte) {
  const count = width * height
  if (count !== rgba.length / 4 || !width || !height) throw new Error('无效的画稿尺寸')
  const white = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const p = i * 4
    white[i] = Number(
      !rgba[p + 3] || Math.min(rgba[p], rgba[p + 1], rgba[p + 2]) >= recipe.threshold,
    )
  }
  // Erode the traversable white field before flooding, then restore its rim.
  // A thin opening in an otherwise enclosed shirt will no longer leak.
  let field = white
  for (let step = 0; step < recipe.gap; step++) {
    const next = new Uint8Array(field)
    for (let i = 0; i < count; i++) {
      if (!field[i]) continue
      const x = i % width
      if (
        (x && !field[i - 1]) ||
        (x + 1 < width && !field[i + 1]) ||
        (i >= width && !field[i - width]) ||
        (i + width < count && !field[i + width])
      )
        next[i] = 0
    }
    field = next
  }
  let removed = new Uint8Array(count)
  const queue = new Int32Array(count)
  let head = 0
  let tail = 0
  function seed(i: number) {
    if (field[i] && !removed[i]) {
      removed[i] = 1
      queue[tail++] = i
    }
  }
  if (!recipe.onlyMarkedBackground) {
    for (let x = 0; x < width; x++) {
      seed(x)
      seed(count - width + x)
    }
    for (let y = 0; y < height; y++) {
      seed(y * width)
      seed((y + 1) * width - 1)
    }
  }
  const point = (v: number, size: number) => Math.round(v * (size - 1))
  for (const m of recipe.marks) {
    if (m.mode === 'clearArea') seed(point(m.y, height) * width + point(m.x, width))
  }
  while (head < tail) {
    const i = queue[head++]
    const x = i % width
    if (x) seed(i - 1)
    if (x + 1 < width) seed(i + 1)
    if (i >= width) seed(i - width)
    if (i + width < count) seed(i + width)
  }
  for (let step = 0; step < recipe.gap; step++) {
    const next = new Uint8Array(removed)
    for (let i = 0; i < count; i++) {
      if (!white[i] || removed[i]) continue
      const x = i % width
      if (
        (x && removed[i - 1]) ||
        (x + 1 < width && removed[i + 1]) ||
        (i >= width && removed[i - width]) ||
        (i + width < count && removed[i + width])
      )
        next[i] = 1
    }
    removed = next
  }
  const result = new Uint8Array(rgba)
  for (let i = 0; i < count; i++) {
    const p = i * 4
    const x = i % width
    if (removed[i]) {
      result[p + 3] = 0
      continue
    }
    if (
      !(x && removed[i - 1]) &&
      !(x + 1 < width && removed[i + 1]) &&
      !(i >= width && removed[i - width]) &&
      !(i + width < count && removed[i + width])
    )
      continue
    // Unmix the white matte for partially covered edge pixels. Dark ink is kept.
    const light = Math.min(rgba[p], rgba[p + 1], rgba[p + 2])
    const alpha = 1 - Math.min(light, 225) / 255
    for (let c = 0; c < 3; c++)
      result[p + c] = Math.max(0, Math.round(255 - (255 - rgba[p + c]) / alpha))
    result[p + 3] = Math.round(alpha * rgba[p + 3])
  }
  for (const m of recipe.marks) {
    if (m.mode === 'clearArea') continue
    const cx = point(m.x, width)
    const cy = point(m.y, height)
    const r = Math.max(1, m.radius * Math.min(width, height))
    for (
      let y = Math.max(0, Math.ceil(cy - r));
      y <= Math.min(height - 1, Math.floor(cy + r));
      y++
    ) {
      for (
        let x = Math.max(0, Math.ceil(cx - r));
        x <= Math.min(width - 1, Math.floor(cx + r));
        x++
      ) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue
        const p = (y * width + x) * 4
        if (m.mode === 'erase') result[p + 3] = 0
        else for (let c = 0; c < 4; c++) result[p + c] = rgba[p + c]
      }
    }
  }
  return result
}
