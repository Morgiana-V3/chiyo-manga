import type { SurfaceText } from '../../shared/surface-text'
import { surfaceInk } from './surface-ink'
import { projectScreen, type ScreenPhoto } from '../../shared/screen-photo'
import { assetUrl } from './editor'
type Raster = { url: string; x: number; y: number; width: number; height: number }
const cache = new Map<string, Promise<Raster>>()
export function screenRaster(key: string) {
  const known = cache.get(key)
  if (known) return known
  const job = render(key)
  cache.set(key, job)
  if (cache.size > 12) cache.delete(cache.keys().next().value!)
  void job.catch(() => {
    if (cache.get(key) === job) cache.delete(key)
  })
  return job
}
async function render(key: string): Promise<Raster> {
  const [width, height, spec] = JSON.parse(key) as [number, number, ScreenPhoto | SurfaceText]
  if ('kind' in spec) {
    return rasterUrl(
      projectScreen(
        width,
        height,
        { corners: spec.corners, zoom: 1, focus: [0.5, 0.5] },
        surfaceInk(spec),
        true,
      ),
    )
  }
  const response = await fetch(assetUrl(spec.assetId))
  if (!response.ok) throw new Error('屏内照片无法读取')
  const bitmap = await createImageBitmap(await response.blob())
  try {
    const canvas = document.createElement('canvas')
    const decodeScale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * decodeScale))
    canvas.height = Math.max(1, Math.round(bitmap.height * decodeScale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const source = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return rasterUrl(projectScreen(width, height, spec, source))
  } finally {
    bitmap.close()
  }
}
function rasterUrl(out: ReturnType<typeof projectScreen>) {
  const canvas = document.createElement('canvas')
  canvas.width = out.ow
  canvas.height = out.oh
  const ctx = canvas.getContext('2d')!
  const data = ctx.createImageData(out.ow, out.oh)
  data.data.set(out.pixels)
  ctx.putImageData(data, 0, 0)
  return {
    url: canvas.toDataURL('image/png'),
    x: out.left,
    y: out.top,
    width: out.width,
    height: out.height,
  }
}
export function writeScreenRaster(el: Element, r: Raster) {
  el.setAttribute('href', r.url)
  for (const prop of ['x', 'y', 'width', 'height'] as const) el.setAttribute(prop, String(r[prop]))
}
