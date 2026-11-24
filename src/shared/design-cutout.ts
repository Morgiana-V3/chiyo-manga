import { makeLayer, type Asset, type Page } from './model'
import { validRegion } from './regions'
import type { Point } from './panel-geometry'

export function designCutout(
  asset: Asset,
  page: Page,
  points: Point[],
  focus: Point,
  width: number,
  grayscale: boolean,
  id: string,
) {
  if (
    points.length > 512 ||
    !validRegion(points) ||
    !Number.isFinite(width) ||
    width < 8 ||
    width > 10000
  )
    return
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const left = Math.min(...xs)
  const right = Math.max(...xs)
  const top = Math.min(...ys)
  const bottom = Math.max(...ys)
  const height = (width * (bottom - top) * asset.height) / ((right - left) * asset.width)
  if (!Number.isFinite(height) || height < 8 || height > 10000) return
  return makeLayer('image', {
    id,
    name: (asset.name + ' · 设计稿贴片').slice(0, 200),
    x: page.width * focus[0] - width / 2,
    y: page.height * focus[1] - height / 2,
    width,
    height,
    assetId: asset.id,
    referenceIds: [asset.id],
    sourceCrop: [left, top, right, bottom],
    imageMask: { points },
    grayscale,
    strokeWidth: 0,
  })
}
