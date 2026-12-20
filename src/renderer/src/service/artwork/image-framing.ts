/** 根据原图尺寸、目标框与裁切参数计算图像放置位置及可见范围。 */
import type { Asset, Layer } from '@/shared/model'
import { layerPaperPoint, localPoint, type Point } from '@/shared/panel/panel-geometry'
import { imageViewport } from '@/shared/artwork/regions'

// 居中裁满时，存档的取景框可能超出可见图像。计算以当前有效窗口为准。
type Placement = 'start' | 'center' | 'end' | 'cover'
export type Framing = {
  /** 取景中心横坐标，相对原图宽度归一化。 */
  cx: number
  /** 取景中心纵坐标，相对原图高度归一化。 */
  cy: number
  /** 相对铺满图层的缩放倍数，一表示刚好铺满。 */
  zoom: number
  /** 图片适配方式，未指定时按当前取景处理。 */
  placement?: Placement
}

/**
 * 按放图模式将素材适配画格，返回位置、尺寸及旋转角度。
 * @example placedArtwork(panel, asset, placement)
 */
export const placedArtwork = (
  panel: Layer,
  asset: Pick<Asset, 'width' | 'height'>,
  placement: Placement,
) => {
  const { width: w, height: h, rotation } = panel
  if (placement === 'cover') return { x: panel.x, y: panel.y, width: w, height: h, rotation }
  const scale = Math.min(w / asset.width, h / asset.height)
  const width = asset.width * scale
  const height = asset.height * scale
  if (width < 8 || height < 8) return
  const align = { start: 0, center: 0.5, end: 1 }[placement]
  const [x, y] = layerPaperPoint(panel, [
    (w - width) * align + width / 2,
    (h - height) * align + height / 2,
  ])
  return { x: x - width / 2, y: y - height / 2, width, height, rotation }
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const centered: Framing = { cx: 0.5, cy: 0.5, zoom: 1 }

/**
 * 比较两组取景参数是否相同。
 * @example sameFraming(a, b)
 */
export const sameFraming = (a: Framing, b: Framing) => {
  return (
    a.placement === b.placement &&
    Math.abs(a.cx - b.cx) < 1e-10 &&
    Math.abs(a.cy - b.cy) < 1e-10 &&
    Math.abs(1 - a.zoom / b.zoom) < 1e-10
  )
}

/**
 * 从图层及素材原始尺寸还原图片取景参数。
 * @example imageFraming(layer, asset)
 */
export const imageFraming = (layer: Layer, asset: Asset) => {
  const scale = Math.max(layer.width / asset.width, layer.height / asset.height)
  const view = imageViewport(layer, asset)
  const initial = {
    cx: (view.x + view.width / 2) / asset.width,
    cy: (view.y + view.height / 2) / asset.height,
    zoom: Math.max(1, Math.max(layer.width / view.width, layer.height / view.height) / scale),
  }
  const maxZoom = Math.max(16, initial.zoom)
  const size = (zoom: number) => {
    return {
      w: Math.min(1, layer.width / (scale * zoom * asset.width)),
      h: Math.min(1, layer.height / (scale * zoom * asset.height)),
    }
  }
  const constrain = (target: Framing): Framing => {
    const zoom = clamp(target.zoom, 1, maxZoom)
    const { w, h } = size(zoom)
    return {
      cx: clamp(target.cx, w / 2, 1 - w / 2),
      cy: clamp(target.cy, h / 2, 1 - h / 2),
      zoom,
      ...(target.placement && { placement: target.placement }),
    }
  }
  const crop = (f: Framing): NonNullable<Layer['sourceCrop']> => {
    const { cx, cy, zoom } = constrain(f)
    const { w, h } = size(zoom)
    return [
      Math.max(0, cx - w / 2),
      Math.max(0, cy - h / 2),
      Math.min(1, cx + w / 2),
      Math.min(1, cy + h / 2),
    ]
  }
  const resize = (start: Framing, value: number, anchor?: Point): Framing => {
    const zoom = clamp(value, 1, maxZoom)
    if (!anchor) return constrain({ ...start, zoom })
    const [x, y] = localPoint(layer, anchor)
    const from = size(start.zoom)
    const to = size(zoom)
    return constrain({
      ...start,
      zoom,
      cx: start.cx + (clamp(x / layer.width, 0, 1) - 0.5) * (from.w - to.w),
      cy: start.cy + (clamp(y / layer.height, 0, 1) - 0.5) * (from.h - to.h),
    })
  }
  const pan = (start: Framing, from: Point, to: Point): Framing => {
    const a = localPoint(layer, from)
    const b = localPoint(layer, to)
    const { w, h } = size(start.zoom)
    return constrain({
      ...start,
      zoom: start.zoom,
      cx: start.cx + ((a[0] - b[0]) / layer.width) * w,
      cy: start.cy + ((a[1] - b[1]) / layer.height) * h,
    })
  }
  return { initial, maxZoom, crop, resize, pan, constrain }
}
