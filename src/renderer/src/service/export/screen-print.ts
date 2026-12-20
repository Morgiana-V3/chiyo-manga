/** 生成网点图层的像素栅格并写入目标画布，适配页面输出分辨率。 */
import { UserIssue } from '@/shared/outcome'
import type { SurfaceText } from '@/shared/artwork/surface-text'
import { projectScreen, type ScreenPhoto } from '@/shared/artwork/screen-photo'
import { assetUrl } from '@/renderer/src/service/editor'

import { surfaceInk } from './surface-ink'

type Raster = { url: string; x: number; y: number; width: number; height: number }
const cache = new Map<string, Promise<Raster>>()

/**
 * 按投影参数复用网屏渲染任务。
 * @example const raster = await screenRaster(key)
 */
export const screenRaster = (key: string) => {
  const known = cache.get(key)
  if (known) return known
  const job = render(key)
  cache.set(key, job)
  if (cache.size > 12) {
    cache.delete(cache.keys().next().value!)
  }
  void job.catch(() => {
    if (cache.get(key) === job) {
      cache.delete(key)
    }
  })
  return job
}
const render = async (key: string): Promise<Raster> => {
  const [width, height, spec] = JSON.parse(key) as [number, number, ScreenPhoto | SurfaceText]
  if ('kind' in spec) {
    return rasterUrl(
      projectScreen({
        width,
        height,
        spec: { corners: spec.corners, zoom: 1, focus: [0.5, 0.5] },
        source: surfaceInk(spec),
        isCornerFitEnabled: true,
      }),
    )
  }
  const response = await fetch(assetUrl(spec.assetId))
  if (!response.ok) {
    throw new UserIssue('屏内照片无法读取')
  }
  const bitmap = await createImageBitmap(await response.blob())
  try {
    const canvas = document.createElement('canvas')
    const decodeScale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * decodeScale))
    canvas.height = Math.max(1, Math.round(bitmap.height * decodeScale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const source = ctx.getImageData(0, 0, canvas.width, canvas.height)
    return rasterUrl(projectScreen({ width, height, spec, source }))
  } finally {
    bitmap.close()
  }
}
const rasterUrl = (out: ReturnType<typeof projectScreen>) => {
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

/**
 * 将网屏栅格结果写入目标元素。
 * @example writeScreenRaster(el, r)
 */
export const writeScreenRaster = (el: Element, r: Raster) => {
  el.setAttribute('href', r.url)
  for (const prop of ['x', 'y', 'width', 'height'] as const) {
    el.setAttribute(prop, String(r[prop]))
  }
}
