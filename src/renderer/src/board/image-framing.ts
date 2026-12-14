import type { Asset, Layer } from '../../../shared/model'
import { layerPaperPoint, localPoint, type Point } from '../../../shared/panel-geometry'
import { imageViewport } from '../../../shared/regions'

// The SVG uses xMidYMid slice. A stored sourceCrop can include pixels outside
// the visible image. Work with the effective window instead of the raw viewBox.
export type Placement = 'start' | 'center' | 'end' | 'cover'
export type Framing = { cx: number; cy: number; zoom: number; placement?: Placement }
export function placedArtwork(
  panel: Layer,
  asset: Pick<Asset, 'width' | 'height'>,
  placement: Placement,
) {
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

export function sameFraming(a: Framing, b: Framing) {
  return (
    a.placement === b.placement &&
    Math.abs(a.cx - b.cx) < 1e-10 &&
    Math.abs(a.cy - b.cy) < 1e-10 &&
    Math.abs(1 - a.zoom / b.zoom) < 1e-10
  )
}

export function imageFraming(layer: Layer, asset: Asset) {
  const scale = Math.max(layer.width / asset.width, layer.height / asset.height)
  const view = imageViewport(layer, asset)
  const initial = {
    cx: (view.x + view.width / 2) / asset.width,
    cy: (view.y + view.height / 2) / asset.height,
    zoom: Math.max(1, Math.max(layer.width / view.width, layer.height / view.height) / scale),
  }
  const maxZoom = Math.max(16, initial.zoom)
  function size(zoom: number) {
    return {
      w: Math.min(1, layer.width / (scale * zoom * asset.width)),
      h: Math.min(1, layer.height / (scale * zoom * asset.height)),
    }
  }
  function constrain(target: Framing): Framing {
    const zoom = clamp(target.zoom, 1, maxZoom)
    const { w, h } = size(zoom)
    return {
      cx: clamp(target.cx, w / 2, 1 - w / 2),
      cy: clamp(target.cy, h / 2, 1 - h / 2),
      zoom,
      ...(target.placement && { placement: target.placement }),
    }
  }
  function crop(f: Framing): NonNullable<Layer['sourceCrop']> {
    const { cx, cy, zoom } = constrain(f)
    const { w, h } = size(zoom)
    return [
      Math.max(0, cx - w / 2),
      Math.max(0, cy - h / 2),
      Math.min(1, cx + w / 2),
      Math.min(1, cy + h / 2),
    ]
  }
  function resize(start: Framing, value: number, anchor?: Point): Framing {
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
  function pan(start: Framing, from: Point, to: Point): Framing {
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
