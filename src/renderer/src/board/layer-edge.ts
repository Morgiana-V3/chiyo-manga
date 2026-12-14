import clip from 'polygon-clipping'
import { dialoguePath } from '../../../shared/lettering'
import { isLayerVisible, subtreeIds } from '../../../shared/layers'
import type { Asset, Layer, Page } from '../../../shared/model'
import { defaultMotion, motionPath } from '../../../shared/motion-lines'
import {
  layerPaperPoint,
  localPoint,
  panelVertices,
  type Point,
} from '../../../shared/panel-geometry'
import { imageViewport } from '../../../shared/regions'
import { regionBoundary, regionShape } from './art-region'

function polygon(points: Point[]) {
  return points.length ? 'M' + points.join('L') + 'Z' : ''
}

function rect(x: number, y: number, w: number, h: number) {
  return `M${x},${y}h${w}v${h}h${-w}Z`
}

function imageEdge(page: Page, layer: Layer, asset?: Asset) {
  let shape = regionBoundary(page, layer)
  const mask = layer.imageMask
  if (mask && asset) {
    const v = imageViewport(layer, asset)
    const scale = Math.max(layer.width / v.width, layer.height / v.height)
    const onPaper = ([x, y]: Point) =>
      layerPaperPoint(layer, [
        layer.width / 2 + (x * asset.width - v.x - v.width / 2) * scale,
        layer.height / 2 + (y * asset.height - v.y - v.height / 2) * scale,
      ])
    const visibleMask = regionShape(mask.points, mask.holes, mask.inverted).map((p) =>
      p.map((ring) => ring.map(onPaper)),
    )
    shape = clip.intersection(shape, visibleMask)
  }
  return shape
    .flatMap((p) => p.map((ring) => polygon(ring.map((point) => localPoint(layer, point)))))
    .join(' ')
}

// Called only for editor overlays. A cropped image and its local repairs can
// share the same transform but have completely different visible outlines.
export function layerEdge(
  page: Page,
  layer: Layer,
  asset?: Asset,
  ink?: Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>,
) {
  const { width, height } = layer
  if (layer.kind === 'panel')
    return polygon(panelVertices(layer).map(([x, y]) => [x * width, y * height]))
  if (layer.kind === 'image') {
    try {
      return imageEdge(page, layer, asset)
    } catch {
      return rect(0, 0, width, height)
    }
  }
  if (layer.kind === 'balloon') return dialoguePath(layer)
  if (layer.kind === 'effect' && layer.effect === 'action')
    return motionPath(layer.motion ?? defaultMotion(), width, height, layer.strokeWidth)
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
    return rect(left, top, Math.max(...xs) - left, Math.max(...ys) - top)
  }
  if (ink?.width && ink.height) return rect(ink.x, ink.y, ink.width, ink.height)
  if (layer.kind === 'stroke' && layer.points.length > 1) return 'M' + layer.points.join('L')
  return rect(0, 0, width, height)
}
