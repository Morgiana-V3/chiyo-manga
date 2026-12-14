import { draftFrame } from '../../../shared/draft-studio'
import { visiblePrintLayers } from '../../../shared/layers'
import { makeLayer, type Action, type Asset, type Layer, type Page } from '../../../shared/model'
import { visibleLocalBounds, type Point } from '../../../shared/panel-geometry'

export function panelGuides(page: Page, gap: number) {
  const x = new Set([0, page.margin, page.width - page.margin, page.width])
  const y = new Set([0, page.margin, page.height - page.margin, page.height])
  for (const panel of visiblePrintLayers(page)) {
    if (panel.kind !== 'panel' || panel.rotation) continue
    const bounds = visibleLocalBounds(panel)
    const left = panel.x + bounds.minX
    const top = panel.y + bounds.minY
    const right = panel.x + bounds.maxX
    const bottom = panel.y + bounds.maxY
    x.add(left - gap)
      .add(left)
      .add(right)
      .add(right + gap)
    y.add(top - gap)
      .add(top)
      .add(bottom)
      .add(bottom + gap)
  }
  return { x: [...x], y: [...y] }
}

export function snapPanelPoint(point: Point, guides: ReturnType<typeof panelGuides>, zoom: number) {
  const nearest = (value: number, candidates: number[]) => {
    let distance = Math.min(24, 6 / zoom)
    let result = value
    for (const target of candidates) {
      const difference = Math.abs(value - target)
      if (difference < distance) {
        distance = difference
        result = target
      }
    }
    return result
  }
  return [nearest(point[0], guides.x), nearest(point[1], guides.y)] as Point
}

export function newFrame(page: Page, [x, y]: Point, width = 8, height = 8) {
  const hasUnderlay =
    !!page.approvedDraft ||
    visiblePrintLayers(page).some((entry) => entry.kind === 'image' && !entry.parentId)
  return makeLayer('panel', { x, y, width, height, ...(hasUnderlay ? { fill: 'none' } : {}) })
}

export function createFrameAction(page: Page, panel: Layer, assets: Asset[]): Action {
  const asset =
    page.approvedDraft && assets.find((entry) => entry.id === page.approvedDraft?.assetId)
  if (!asset) return { type: 'layer.add', pageId: page.id, layer: panel }
  const left = Math.max(0, Math.min(asset.width - 8, (panel.x / page.width) * asset.width))
  const top = Math.max(0, Math.min(asset.height - 8, (panel.y / page.height) * asset.height))
  const right = Math.max(
    left + 8,
    Math.min(asset.width, ((panel.x + panel.width) / page.width) * asset.width),
  )
  const bottom = Math.max(
    top + 8,
    Math.min(asset.height, ((panel.y + panel.height) / page.height) * asset.height),
  )
  const frame = draftFrame(
    [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ],
    crypto.randomUUID(),
  )
  return { type: 'draft.cut', pageId: page.id, panelId: panel.id, frame }
}
