import type { Asset, Layer, Page } from './model'
import { localPoint, outsidePanel, type Point } from './panel-geometry'
import { imageViewport } from './regions'
import { draftLayerIds, isLayerVisible } from './layers'

export type Tail = NonNullable<Layer['tails']>[number]
type Anchor = NonNullable<Tail['anchor']>

export function paperPoint(layer: Layer, local: Point): Point {
  const angle = (layer.rotation * Math.PI) / 180
  const x = local[0] - layer.width / 2
  const y = local[1] - layer.height / 2
  return [
    layer.x + layer.width / 2 + x * Math.cos(angle) - y * Math.sin(angle),
    layer.y + layer.height / 2 + x * Math.sin(angle) + y * Math.cos(angle),
  ]
}

// Original asset pixels include the donor shift of a repaired (sampled) patch.
export function anchorAtTip(balloon: Layer, tail: Tail, image: Layer, asset: Asset): Anchor {
  const position = paperPoint(balloon, [tail.tip[0] * balloon.width, tail.tip[1] * balloon.height])
  const local = localPoint(image, position)
  const view = imageViewport(image, asset)
  const scale = Math.max(image.width / view.width, image.height / view.height)
  const point: Point = [
    view.x + view.width / 2 + (local[0] - image.width / 2) / scale + (image.sample?.dx ?? 0),
    view.y + view.height / 2 + (local[1] - image.height / 2) / scale + (image.sample?.dy ?? 0),
  ]
  return { layerId: image.id, assetId: asset.id, point }
}

function insidePolygon(point: Point, polygon: Point[]) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [x, y] = polygon[i]
    const [px, py] = polygon[j]
    if (y > point[1] !== py > point[1] && point[0] < ((px - x) * (point[1] - y)) / (py - y) + x)
      inside = !inside
  }
  return inside
}

export function resolveAnchor(
  page: Page,
  assets: Asset[],
  balloon: Layer,
  anchor: Anchor,
): { tip?: Point; issue?: string } {
  const image = page.layers.find((l) => l.id === anchor.layerId && l.kind === 'image')
  const asset = assets.find((a) => a.id === anchor.assetId)
  if (!image || !asset || image.assetId !== anchor.assetId)
    return { issue: '画稿版本已变，请重选落点' }
  if (!isLayerVisible(page.layers, image) || draftLayerIds(page.layers).has(image.id))
    return { issue: '目标画稿已隐藏或属于草稿' }
  for (let l: Layer | undefined = image; l; l = page.layers.find((p) => p.id === l?.folderId))
    if (l.opacity === 0) return { issue: '目标画稿完全透明' }
  const view = imageViewport(image, asset)
  const scale = Math.max(image.width / view.width, image.height / view.height)
  const x = anchor.point[0] - (image.sample?.dx ?? 0)
  const y = anchor.point[1] - (image.sample?.dy ?? 0)
  const local: Point = [
    (x - view.x - view.width / 2) * scale + image.width / 2,
    (y - view.y - view.height / 2) * scale + image.height / 2,
  ]
  const position = paperPoint(image, local)
  if (
    anchor.point[0] < 0 ||
    anchor.point[1] < 0 ||
    anchor.point[0] > asset.width ||
    anchor.point[1] > asset.height ||
    local[0] < 0 ||
    local[1] < 0 ||
    local[0] > image.width ||
    local[1] > image.height ||
    position[0] < 0 ||
    position[1] < 0 ||
    position[0] > page.width ||
    position[1] > page.height
  )
    return { issue: '落点已超出取景或纸边' }
  const mask = image.imageMask
  if (mask) {
    const normalized: Point = [x / asset.width, y / asset.height]
    const filled =
      insidePolygon(normalized, mask.points) &&
      !mask.holes?.some((h) => insidePolygon(normalized, h))
    if (Boolean(filled) === !!mask.inverted) return { issue: '落点已被画稿蒙版遮住' }
  }
  if (
    page.layers.some(
      (l) =>
        l.kind === 'panel' &&
        (l.id === image.parentId || l.id === balloon.parentId) &&
        outsidePanel(l, position),
    )
  )
    return { issue: '落点已被格框裁掉' }
  const [bx, by] = localPoint(balloon, position)
  const tip: Point = [bx / balloon.width, by / balloon.height]
  if (tip.some((v) => v < -4 || v > 5)) return { issue: '气泡与落点相距过远' }
  return { tip }
}

export function anchoredLayer(page: Page, assets: Asset[], layer: Layer): Layer {
  if (!layer.tails?.some((t) => t.anchor)) return layer
  let changed = false
  const tails = layer.tails.map((t) => {
    const tip = t.anchor && resolveAnchor(page, assets, layer, t.anchor).tip
    if (!tip || tip.every((v, i) => Math.abs(v - t.tip[i]) < 1e-10)) return t
    changed = true
    return { ...t, tip }
  })
  return changed ? { ...layer, tails } : layer
}

export function remapTailAnchors(layer: Layer, newId: (id: string) => string | undefined) {
  for (const tail of layer.tails ?? [])
    if (tail.anchor) {
      const id = newId(tail.anchor.layerId)
      if (id) tail.anchor.layerId = id
      else delete tail.anchor
    }
}
