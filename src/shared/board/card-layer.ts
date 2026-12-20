/** 将画布图片卡片转换为页面中的画稿图层，并按目标格关系插入。 */
import type { Project, Layer, Asset, Page, ReferenceView } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { insertPanelArtwork, isLayerLocked, moveLayer } from '@/shared/layer/layers'
import { isReference } from '@/shared/script/draft-studio'
import { makeLayer, type Action } from '@/shared/model'
import { visibleLocalBounds, layerPaperPoint } from '@/shared/panel/panel-geometry'

import { findCanvasBoard, isGenerationCard } from './element'

/**
 * 根据目标位置、取景和灰度设置创建图片图层。
 * @example const layer = imageLayer(options)
 */
export const imageLayer = ({
  asset,
  destination,
  view,
  isGrayscale,
  drop,
  isReference: isReferenceImage = false,
}: {
  asset: Asset
  destination?: Layer | null
  view?: ReferenceView
  isGrayscale?: boolean
  drop?: { x: number; y: number }
  isReference?: boolean
}) => {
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
    referenceIds: isReferenceImage && asset.kind !== 'artwork' ? [asset.id] : [],
    strokeWidth: 0,
    grayscale: isGrayscale ?? (panel ? true : undefined),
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

/**
 * 将画布卡片内容按指定目标插入页面图层。
 * @example insertCardLayer(project, page, action)
 */
export const insertCardLayer = (
  project: Project,
  page: Page,
  action: Extract<Action, { type: 'layer.insert-card' }>,
) => {
  const board = findCanvasBoard(project, action.boardId)
  const card = board?.items.find((i) => i.id === action.pageItemId)
  if (card?.kind !== 'page' || card.pageId !== page.id || card.locked) {
    throw new UserIssue('目标漫画页不存在或已锁定')
  }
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
  ) {
    throw new UserIssue('来源图片已移除')
  }
  const target = page.layers.find((l) => l.id === action.targetId)
  if (action.targetId && (!target || isLayerLocked(page.layers, target))) {
    throw new UserIssue('目标图层不存在或已锁定')
  }
  const isInside = action.placement === 'inside'
  if (isInside && target && target.kind !== 'panel' && target.kind !== 'group') {
    throw new UserIssue('请选择漫画格或文件夹')
  }
  const view = asset.referenceViews?.find((v) => v.id === action.viewId)
  if (action.viewId && !view) {
    throw new UserIssue('来源取景已移除')
  }
  const layer = imageLayer({
    asset,
    destination: isInside ? target : undefined,
    view,
    isGrayscale: undefined,
    drop: undefined,
    isReference: isReference(project, asset),
  })
  layer.parentId = isInside && target?.kind === 'panel' ? target.id : null
  if (isInside && target?.kind === 'panel') {
    insertPanelArtwork(page.layers, target, layer)
  } else {
    page.layers.push(layer)
    if (!isInside) {
      page.layers = moveLayer({
        layers: page.layers,
        id: layer.id,
        targetId: action.targetId,
        placement: action.placement,
      })
    }
  }
  project.activePageId = page.id
  project.selectedId = layer.id
}
