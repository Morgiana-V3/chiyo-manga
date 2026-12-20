/** 将画稿取景与蒙版坐标换算为图片像素或 SVG 路径，保留孔洞与反选。 */
import type { Asset, Layer } from '@/shared/schema/project'
import type { ImageMask } from '@/shared/schema/region'
import type { Point } from '@/shared/polygon'
import { localPoint } from '@/shared/panel/panel-geometry'

/**
 * 将归一化取景框换算成原图像素范围。
 * @example imageViewport(layer, asset)
 */
export const imageViewport = (layer: Layer, asset: Asset) => {
  const [left, top, right, bottom] = layer.sourceCrop ?? [0, 0, 1, 1]
  return {
    x: left * asset.width,
    y: top * asset.height,
    width: (right - left) * asset.width,
    height: (bottom - top) * asset.height,
  }
}

/**
 * 将页面落点换算到图层所引用的原图中。
 * @example imagePoint(layer, asset, position)
 */
export const imagePoint = (layer: Layer, asset: Asset, position: Point): Point => {
  const local = localPoint(layer, position)
  const view = imageViewport(layer, asset)
  const scale = Math.max(layer.width / view.width, layer.height / view.height)
  const sourceX = view.x + view.width / 2 + (local[0] - layer.width / 2) / scale
  const sourceY = view.y + view.height / 2 + (local[1] - layer.height / 2) / scale
  return [
    Math.max(0, Math.min(1, sourceX / asset.width)),
    Math.max(0, Math.min(1, sourceY / asset.height)),
  ]
}

/**
 * 将选区遮罩按指定像素尺寸生成为 SVG。
 * @example maskSvg(mask, 1024, 1536)
 */
export const maskSvg = (mask: ImageMask, width: number, height: number): string => {
  const polygon = (points: Point[], fill: string) =>
    `<polygon points="${points.map(([x, y]) => `${x * width},${y * height}`).join(' ')}" fill="${fill}"/>`
  const outside = mask.inverted ? 'white' : 'black'
  const inside = mask.inverted ? 'black' : 'white'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${outside}"/>${polygon(mask.points, inside)}${(mask.holes ?? []).map((hole) => polygon(hole, outside)).join('')}</svg>`
}

export { regionSchema, type Region, type ImageMask, validRegion } from '@/shared/schema/region'
