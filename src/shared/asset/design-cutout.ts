/** 根据参考图选区与中心位置生成带蒙版的设计细节图层。 */
import type { Asset, Page } from '@/shared/schema/project'
import { validRegion } from '@/shared/schema/region'
import type { Point } from '@/shared/polygon'
import { makeLayer } from '@/shared/model'

/**
 * 按轮廓、落点和目标宽度生成剪贴图层。
 * @example const cutout = designCutout(options)
 */
export const designCutout = ({
  asset,
  page,
  points,
  focus,
  width,
  isGrayscale,
  id,
}: {
  asset: Asset
  page: Page
  points: Point[]
  focus: Point
  width: number
  isGrayscale: boolean
  id: string
}) => {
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
    grayscale: isGrayscale,
    strokeWidth: 0,
  })
}
