/** 从页面读序和真实格框推导逐格试读的裁切边界，保留关联对白。 */
import type { Layer, Page } from '@/shared/schema/project'
import { panelExportPolygons } from '@/shared/artwork/breakout'
import { visiblePrintLayers } from '@/shared/asset/design-features'
import { dialoguePolygons, letteringOutline } from '@/shared/lettering/dialogue'
import { layerPaperPoint, outsidePanel } from '@/shared/panel/panel-geometry'

/**
 * 在指定页面坐标按叠放顺序查找可阅读的画格。
 * @example frameAt({ page, frames, x, y })
 */
export const frameAt = ({
  page,
  frames,
  x,
  y,
}: {
  page: Page
  frames: Layer[]
  x: number
  y: number
}) => {
  const ids = new Set(frames.map((l) => l.id))
  for (let i = page.layers.length - 1; i >= 0; i--) {
    const layer = page.layers[i]
    if (ids.has(layer.id) && !outsidePanel(layer, [x, y])) return layer
  }
}

// 斜格的外接矩形可能带入邻格碎片。合并实际轮廓，保留尾巴、悬空文字和跨框画稿，同时排除邻格。
/**
 * 计算试读时要显示的画格轮廓，可选择纯画面模式。
 * @example readerOutlines({ page, frame, isArtOnly })
 */
export const readerOutlines = ({
  page,
  frame,
  isArtOnly = false,
}: {
  page: Page
  frame: Layer
  isArtOnly?: boolean
}) => {
  const visible = visiblePrintLayers(page)
  const art = visible.filter((l) => l.kind !== 'balloon' && l.kind !== 'text')
  const outlines = panelExportPolygons(frame, art).map((ring) => ({
    points: ring.map((local) => layerPaperPoint(frame, local)),
    stroke: Math.max(2, frame.strokeWidth + 1),
  }))
  if (isArtOnly) return outlines
  for (const layer of visible) {
    if (!extendsFrame(frame, layer)) {
      continue
    }
    outlines.push(...letteringWindows(layer))
  }
  return outlines
}

const letteringWindows = (layer: Layer) => {
  const outlines: { points: [number, number][]; stroke: number }[] = []
  const stroke = Math.max(2, layer.strokeWidth + 1)
  if (layer.kind === 'balloon' && layer.balloonStyle !== 'borderless') {
    for (const poly of dialoguePolygons({ layer })) {
      for (const ring of poly) {
        outlines.push({
          points: ring.map(([x, y]) => layerPaperPoint(layer, [x * layer.width, y * layer.height])),
          stroke,
        })
      }
    }
  } else {
    const points =
      layer.kind === 'text'
        ? letteringOutline(layer)
        : (
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ] as const
          ).map(([x, y]) => layerPaperPoint(layer, [x * layer.width, y * layer.height]))
    outlines.push({ points, stroke })
  }
  return outlines
}

/**
 * 判断排字图层是否位于当前画格附近。
 * @example adjacentLettering(frame, layer)
 */
export const adjacentLettering = (frame: Layer, layer: Layer) => {
  return (
    (layer.kind === 'balloon' || layer.kind === 'text') &&
    !!layer.breakout &&
    !!layer.parentId &&
    layer.parentId !== frame.id
  )
}

// 隔离当前格时要隐藏属于其他格的文字。编辑器可以跳过对应图层，合成后的试读文件则需要真实轮廓。
/**
 * 在裁切范围内提取相邻画格的边界。
 * @example siblingOutlines(page, frame, crop)
 */
export const siblingOutlines = (page: Page, frame: Layer, crop = readerCrop(page, frame)) => {
  return visiblePrintLayers(page)
    .filter((layer) => adjacentLettering(frame, layer))
    .flatMap(letteringWindows)
    .filter(({ points, stroke }) => {
      const { left, top, right, bottom } = extents(points)
      return (
        left - stroke < crop.x + crop.width &&
        top - stroke < crop.y + crop.height &&
        right + stroke > crop.x &&
        bottom + stroke > crop.y
      )
    })
}

const extendsFrame = (frame: Layer, layer: Layer) => {
  if (layer.kind !== 'balloon' && layer.kind !== 'text') return false
  return (
    (layer.parentId === frame.id && !!layer.breakout) ||
    (!layer.parentId &&
      !outsidePanel(frame, [layer.x + layer.width / 2, layer.y + layer.height / 2]))
  )
}

// 从整页合成结果裁切，保持页级画稿、旋转格、抠图和跨格内容的印刷位置。
/**
 * 计算逐格试读的取景范围并纳入关联画面。
 * @example readerCrop(page, frame)
 */
export const readerCrop = (page: Page, frame: Layer) => {
  const visible = visiblePrintLayers(page)
  const points = panelExportPolygons(frame, visible).flatMap((ring) =>
    ring.map((local) => layerPaperPoint(frame, local)),
  )
  for (const layer of visible) {
    if (extendsFrame(frame, layer)) {
      points.push(...letteringOutline(layer))
    }
  }
  const { left: x, top: y, right, bottom } = extents(points)
  const pad = Math.max(4, frame.strokeWidth / 2 + 2)
  const left = Math.max(0, x - pad)
  const top = Math.max(0, y - pad)
  return {
    x: left,
    y: top,
    width: Math.max(1, Math.min(page.width, right + pad) - left),
    height: Math.max(1, Math.min(page.height, bottom + pad) - top),
  }
}

const extents = (points: [number, number][]) => {
  let top = Infinity
  let left = Infinity
  let bottom = -Infinity
  let right = -Infinity
  for (const [x, y] of points) {
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  return { left, top, right, bottom }
}

/**
 * 为画格或指定图层计算细节查看范围。
 * @example detailCrop(page, layer)
 */
export const detailCrop = (page: Page, layer: Layer) => {
  if (layer.kind === 'panel') return readerCrop(page, layer)
  if (layer.kind !== 'balloon' && layer.kind !== 'text') return
  const { left, top, right, bottom } = extents(letteringOutline(layer))
  if (!Number.isFinite(left)) return
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  }
}
