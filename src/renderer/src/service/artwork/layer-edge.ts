/** 根据图层形状与取景范围求出编辑边界，供页面操作定位。 */
import clip from 'polygon-clipping'

import { dialoguePath } from '@/shared/lettering/dialogue'
import { isLayerVisible, subtreeIds } from '@/shared/layer/layers'
import type { Asset, Layer, Page } from '@/shared/model'
import { defaultMotion, motionPath } from '@/shared/layer/motion-lines'
import {
  layerPaperPoint,
  localPoint,
  panelVertices,
  type Point,
} from '@/shared/panel/panel-geometry'
import { imageViewport } from '@/shared/artwork/regions'

import { regionBoundary, regionShape } from './art-region'

const polygon = (points: Point[]) => {
  return points.length ? 'M' + points.join('L') + 'Z' : ''
}

const rect = ({
  x,
  y,
  width: w,
  height: h,
}: {
  x: number
  y: number
  width: number
  height: number
}) => {
  return `M${x},${y}h${w}v${h}h${-w}Z`
}

const imageEdge = (page: Page, layer: Layer, asset?: Asset) => {
  let shape = regionBoundary(page, layer)
  const mask = layer.imageMask
  if (mask && asset) {
    const v = imageViewport(layer, asset)
    const scale = Math.max(layer.width / v.width, layer.height / v.height)
    const toPaperPoint = ([x, y]: Point) =>
      layerPaperPoint(layer, [
        layer.width / 2 + (x * asset.width - v.x - v.width / 2) * scale,
        layer.height / 2 + (y * asset.height - v.y - v.height / 2) * scale,
      ])
    const visibleMask = regionShape({
      points: mask.points,
      holes: mask.holes,
      isInverted: mask.inverted,
    }).map((p) => p.map((ring) => ring.map(toPaperPoint)))
    shape = clip.intersection(shape, visibleMask)
  }
  return shape
    .flatMap((p) => p.map((ring) => polygon(ring.map((point) => localPoint(layer, point)))))
    .join(' ')
}

// 只用于编辑叠层。原画和局部修补即使共用变换，也可能具有不同的可见轮廓。
/**
 * 根据图层形状和实际墨迹范围构造描边路径。
 * @example layerEdge({ page, layer, asset, ink })
 */
export const layerEdge = ({
  page,
  layer,
  asset,
  ink,
}: {
  page: Page
  layer: Layer
  asset?: Asset
  ink?: Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>
}) => {
  const { width, height } = layer
  if (layer.kind === 'panel')
    return polygon(panelVertices(layer).map(([x, y]) => [x * width, y * height]))
  if (layer.kind === 'image') {
    try {
      return imageEdge(page, layer, asset)
    } catch {
      return rect({ x: 0, y: 0, width, height })
    }
  }
  if (layer.kind === 'balloon') return dialoguePath({ layer })
  if (layer.kind === 'effect' && layer.effect === 'action')
    return motionPath({
      settings: layer.motion ?? defaultMotion(),
      width,
      height,
      weight: layer.strokeWidth,
    })
  if (layer.kind === 'group') {
    const children = subtreeIds(page.layers, layer.id)
    const points = page.layers
      .filter((l) => children.has(l.id) && l.kind !== 'group' && isLayerVisible(page.layers, l))
      .flatMap((l) =>
        panelVertices(l).map(([x, y]) =>
          localPoint(layer, layerPaperPoint(l, [x * l.width, y * l.height])),
        ),
      )
    if (!points.length) return ''
    const xs = points.map((p) => p[0])
    const ys = points.map((p) => p[1])
    const left = Math.min(...xs)
    const top = Math.min(...ys)
    return rect({ x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top })
  }
  if (ink?.width && ink.height)
    return rect({ x: ink.x, y: ink.y, width: ink.width, height: ink.height })
  if (layer.kind === 'stroke' && layer.points.length > 1) return 'M' + layer.points.join('L')
  return rect({ x: 0, y: 0, width, height })
}
