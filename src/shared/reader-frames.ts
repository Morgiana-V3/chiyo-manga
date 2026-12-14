import { panelExportPolygons } from './breakout'
import { visiblePrintLayers } from './design-features'
import { dialoguePolygons, letteringOutline } from './lettering'
import type { Layer, Page } from './model'
import { layerPaperPoint, outsidePanel } from './panel-geometry'

export function frameAt(page: Page, frames: Layer[], x: number, y: number) {
  const ids = new Set(frames.map((l) => l.id))
  for (let i = page.layers.length - 1; i >= 0; i--) {
    const layer = page.layers[i]
    if (ids.has(layer.id) && !outsidePanel(layer, [x, y])) return layer
  }
}

// The bounding rectangle of a slanted panel can contain entire slivers of
// its neighbours. Keep a union of separate outlines so that tails, floating
// letters and actual breakouts survive isolation without leaking those slivers.
export function readerOutlines(page: Page, frame: Layer, artOnly = false) {
  const visible = visiblePrintLayers(page)
  const art = visible.filter((l) => l.kind !== 'balloon' && l.kind !== 'text')
  const outlines = panelExportPolygons(frame, art).map((ring) => ({
    points: ring.map((local) => layerPaperPoint(frame, local)),
    stroke: Math.max(2, frame.strokeWidth + 1),
  }))
  if (artOnly) return outlines
  for (const layer of visible) {
    if (!extendsFrame(frame, layer)) continue
    outlines.push(...letteringWindows(layer))
  }
  return outlines
}

function letteringWindows(layer: Layer) {
  const outlines: { points: [number, number][]; stroke: number }[] = []
  const stroke = Math.max(2, layer.strokeWidth + 1)
  if (layer.kind === 'balloon' && layer.balloonStyle !== 'borderless') {
    for (const poly of dialoguePolygons(layer)) {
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

export function adjacentLettering(frame: Layer, layer: Layer) {
  return (
    (layer.kind === 'balloon' || layer.kind === 'text') &&
    !!layer.breakout &&
    !!layer.parentId &&
    layer.parentId !== frame.id
  )
}

// Suppress a line that belongs to a later (or earlier) frame. In the studio
// we can omit that layer. A flattened reading copy needs its actual outline.
export function siblingOutlines(page: Page, frame: Layer, crop = readerCrop(page, frame)) {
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

function extendsFrame(frame: Layer, layer: Layer) {
  if (layer.kind !== 'balloon' && layer.kind !== 'text') return false
  return (
    (layer.parentId === frame.id && !!layer.breakout) ||
    (!layer.parentId &&
      !outsidePanel(frame, [layer.x + layer.width / 2, layer.y + layer.height / 2]))
  )
}

// Crop the composed page, so page-level artwork, rotated frames, cutouts
// and drawing that crosses the panel border keep their printed alignment.
export function readerCrop(page: Page, frame: Layer) {
  const visible = visiblePrintLayers(page)
  const points = panelExportPolygons(frame, visible).flatMap((ring) =>
    ring.map((local) => layerPaperPoint(frame, local)),
  )
  for (const layer of visible) {
    if (extendsFrame(frame, layer)) points.push(...letteringOutline(layer))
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

function extents(points: [number, number][]) {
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

export function detailCrop(page: Page, layer: Layer) {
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
