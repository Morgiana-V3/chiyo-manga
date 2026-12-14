import { findCanvasBoard, isGenerationCard } from './board'
import { insertPanelArtwork, isLayerLocked, moveLayer } from './layers'
import { isReference } from './draft-studio'
import {
  makeLayer,
  type Project,
  type Layer,
  type Asset,
  type Page,
  type ReferenceView,
  type Action,
} from './model'
import { visibleLocalBounds, layerPaperPoint } from './panel-geometry'

export function imageLayer(
  asset: Asset,
  destination?: Layer | null,
  view?: ReferenceView,
  grayscale?: boolean,
  drop?: { x: number; y: number },
  reference = false,
) {
  const panel = destination?.kind === 'panel' ? destination : undefined
  const bounds = panel && visibleLocalBounds(panel)
  const ratio = (view?.width ?? asset.width) / (view?.height ?? asset.height)
  const width = Math.max(
    8,
    bounds?.width ?? Math.min(700, view?.width ?? asset.width, 10000 * ratio),
  )
  const height = Math.max(8, bounds?.height ?? Math.min(10000, width / ratio))
  const center =
    panel && bounds
      ? layerPaperPoint(panel, [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2])
      : undefined
  return makeLayer('image', {
    name: view ? (asset.name + ' · ' + view.name).slice(0, 200) : asset.name,
    assetId: asset.id,
    x: (center?.[0] ?? drop?.x ?? 80 + width / 2) - width / 2,
    y: (center?.[1] ?? drop?.y ?? 80 + height / 2) - height / 2,
    width,
    height,
    rotation: panel?.rotation ?? 0,
    parentId: panel?.id,
    folderId: destination?.kind === 'group' ? destination.id : destination?.folderId,
    referenceIds: reference && asset.kind !== 'artwork' ? [asset.id] : [],
    strokeWidth: 0,
    grayscale: grayscale ?? (panel ? true : undefined),
    ...(view
      ? {
          sourceCrop: [
            view.left / asset.width,
            view.top / asset.height,
            (view.left + view.width) / asset.width,
            (view.top + view.height) / asset.height,
          ] as [number, number, number, number],
        }
      : {}),
  })
}

export function insertCardLayer(
  project: Project,
  page: Page,
  action: Extract<Action, { type: 'layer.insert-card' }>,
) {
  const board = findCanvasBoard(project, action.boardId)
  const card = board?.items.find((i) => i.id === action.pageItemId)
  if (card?.kind !== 'page' || card.pageId !== page.id || card.locked)
    throw new Error('目标漫画页不存在或已锁定')
  const source = board?.items.find((i) => i.id === action.sourceId)
  const asset = project.assets.find((a) => a.id === action.assetId)
  if (
    !asset ||
    !source ||
    !(
      (source.kind === 'image' && source.assetId === asset.id) ||
      (isGenerationCard(source) &&
        (source.displayedAssetId === asset.id || source.runAssetIds.includes(asset.id)))
    )
  )
    throw new Error('来源图片已移除')
  const target = page.layers.find((l) => l.id === action.targetId)
  if (action.targetId && (!target || isLayerLocked(page.layers, target)))
    throw new Error('目标图层不存在或已锁定')
  const inside = action.placement === 'inside'
  if (inside && target && target.kind !== 'panel' && target.kind !== 'group')
    throw new Error('请选择漫画格或文件夹')
  const view = asset.referenceViews?.find((v) => v.id === action.viewId)
  if (action.viewId && !view) throw new Error('来源取景已移除')
  const layer = imageLayer(
    asset,
    inside ? target : undefined,
    view,
    undefined,
    undefined,
    isReference(project, asset),
  )
  layer.parentId = inside && target?.kind === 'panel' ? target.id : null
  if (inside && target?.kind === 'panel') insertPanelArtwork(page.layers, target, layer)
  else {
    page.layers.push(layer)
    if (!inside) page.layers = moveLayer(page.layers, layer.id, action.targetId, action.placement)
  }
  project.activePageId = page.id
  project.selectedId = layer.id
}
