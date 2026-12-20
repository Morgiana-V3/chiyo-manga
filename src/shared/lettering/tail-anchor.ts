/** 将气泡尾尖绑定到目标图层的局部位置，随目标变换更新纸面落点。 */
import type { Asset, Layer, Page } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import {
  layerPaperPoint as paperPoint,
  localPoint,
  outsidePanel,
} from '@/shared/panel/panel-geometry'
import { imageViewport } from '@/shared/artwork/regions'
import { draftLayerIds, isLayerVisible } from '@/shared/layer/layer-visibility'

export type Tail = NonNullable<Layer['tails']>[number]
type Anchor = NonNullable<Tail['anchor']>

export { paperPoint }

// 换算回原素材像素时，要包含局部修补取样时的来源偏移。
/**
 * 把气泡尾尖在图片上的位置记录为可随图片移动的锚点。
 * @example anchorAtTip({ balloon, tail, image, asset })
 */
export const anchorAtTip = ({
  balloon,
  tail,
  image,
  asset,
}: {
  balloon: Layer
  tail: Tail
  image: Layer
  asset: Asset
}): Anchor => {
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

const insidePolygon = (point: Point, polygon: Point[]) => {
  let isInside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [x, y] = polygon[i]
    const [px, py] = polygon[j]
    if (y > point[1] !== py > point[1] && point[0] < ((px - x) * (point[1] - y)) / (py - y) + x) {
      isInside = !isInside
    }
  }
  return isInside
}

/**
 * 按图片和素材的当前取景解析尾尖锚点位置。
 * @example const tip = resolveAnchor({ page, assets, balloon, anchor })
 */
export const resolveAnchor = ({
  page,
  assets,
  balloon,
  anchor,
}: {
  page: Page
  assets: Asset[]
  balloon: Layer
  anchor: Anchor
}): { tip?: Point; issue?: string } => {
  const image = page.layers.find((l) => l.id === anchor.layerId && l.kind === 'image')
  const asset = assets.find((a) => a.id === anchor.assetId)
  if (!image || !asset || image.assetId !== anchor.assetId)
    return { issue: '画稿版本已变，请重选落点' }
  if (!isLayerVisible(page.layers, image) || draftLayerIds(page.layers).has(image.id))
    return { issue: '目标画稿已隐藏或属于草稿' }
  for (let l: Layer | undefined = image; l; l = page.layers.find((p) => p.id === l?.folderId)) {
    if (l.opacity === 0) return { issue: '目标画稿完全透明' }
  }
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
    const isFilled =
      insidePolygon(normalized, mask.points) &&
      !mask.holes?.some((h) => insidePolygon(normalized, h))
    if (Boolean(isFilled) === !!mask.inverted) return { issue: '落点已被画稿蒙版遮住' }
  }
  if (
    page.layers.some(
      (l) =>
        l.kind === 'panel' &&
        ((!image.breakout && l.id === image.parentId) ||
          (!balloon.breakout && l.id === balloon.parentId)) &&
        outsidePanel(l, position),
    )
  )
    return { issue: '落点已被格框裁掉' }
  const [bx, by] = localPoint(balloon, position)
  const tip: Point = [bx / balloon.width, by / balloon.height]
  if (tip.some((v) => v < -4 || v > 5)) return { issue: '气泡与落点相距过远' }
  return { tip }
}

/**
 * 根据有效锚点更新气泡尾尖位置，保留其他图层原状。
 * @example anchoredLayer(page, assets, layer)
 */
export const anchoredLayer = (page: Page, assets: Asset[], layer: Layer): Layer => {
  if (!layer.tails?.some((t) => t.anchor)) return layer
  let hasChanged = false
  const tails = layer.tails.map((t) => {
    const tip = t.anchor && resolveAnchor({ page, assets, balloon: layer, anchor: t.anchor }).tip
    if (!tip || tip.every((v, i) => Math.abs(v - t.tip[i]) < 1e-10)) return t
    hasChanged = true
    return { ...t, tip }
  })
  return hasChanged ? { ...layer, tails } : layer
}

/**
 * 复制图层时将气泡尾尖引用替换为新图层标识。
 * @example remapTailAnchors(layer, newId)
 */
export const remapTailAnchors = (layer: Layer, newId: (id: string) => string | undefined) => {
  for (const tail of layer.tails ?? []) {
    if (tail.anchor) {
      const id = newId(tail.anchor.layerId)
      if (id) {
        tail.anchor.layerId = id
      } else {
        delete tail.anchor
      }
    }
  }
}
