import type { Markers } from '../../shared/continuity'

export async function comparisonPixels(
  source: string,
  target: string,
  matrix: number[],
  markers: Markers,
) {
  const load = async (url: string) => {
    const i = new Image()
    i.src = url
    await i.decode()
    return i
  }
  const [a, b] = await Promise.all([load(source), load(target)])
  const xs = markers.map((p) => p[0] * b.width)
  const ys = markers.map((p) => p[1] * b.height)
  const left = Math.max(0, Math.min(b.width - 1, Math.floor(Math.min(...xs) + 1e-9)))
  const top = Math.max(0, Math.min(b.height - 1, Math.floor(Math.min(...ys) + 1e-9)))
  const width = Math.max(1, Math.ceil(Math.max(...xs) - 1e-9) - left)
  const height = Math.max(1, Math.ceil(Math.max(...ys) - 1e-9) - top)
  const ratio = Math.min(1, 512 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.scale(canvas.width / width, canvas.height / height)
  ctx.translate(-left, -top)
  ctx.drawImage(b, 0, 0)
  const current = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  ctx.clearRect(left, top, width, height)
  ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5])
  ctx.drawImage(a, 0, 0)
  const ref = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let count = 0
  let changed = 0
  let peak = 0
  for (let i = 0; i < ref.length; i += 4) {
    if (ref[i + 3] !== 255 || current[i + 3] !== 255) continue
    const delta = Math.max(
      Math.abs(ref[i] - current[i]),
      Math.abs(ref[i + 1] - current[i + 1]),
      Math.abs(ref[i + 2] - current[i + 2]),
    )
    count++
    if (delta) changed++
    peak = Math.max(peak, delta)
  }
  return { count, changed, peak, sampled: ratio < 1 }
}
