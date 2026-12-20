/** 追踪逐格预演的来源和画格内容，按快照判断底稿与返图能否继续使用。 */
import type { Asset, Layer, Page, Project } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'
import { makeLayer } from '@/shared/model'
import { isLayerLocked } from '@/shared/layer/layers'
import { canvasPanelSource } from '@/shared/board/canvas-panel'

import { draftFrameSchema, type PanelEdit, type DraftFrame } from './draft-schema'

/**
 * 结合素材角色和工程引用情况判断是否为参考素材。
 * @example isReference(project, asset)
 */
export const isReference = (project: Project, asset: Asset) => {
  if (asset.libraryRole) return asset.libraryRole === 'reference'
  if (
    project.generations.some((g) => g.resultAssetId === asset.id) ||
    asset.panelEdit ||
    asset.matte
  )
    return false
  if (asset.panelSample) return asset.kind !== 'artwork'
  return asset.kind !== 'artwork' && !asset.provenance.startsWith('千代可见画面')
}

/**
 * 将底稿上的框选坐标取整并生成与原图关联的画格范围。
 * @example draftFrame(points, imageId)
 */
export const draftFrame = (points: Point[], imageId: string): DraftFrame => {
  const xy = points.map(([x, y]) => [Math.round(x), Math.round(y)])
  const left = Math.min(...xy.map((v) => v[0]))
  const top = Math.min(...xy.map((v) => v[1]))
  const width = Math.max(...xy.map((v) => v[0])) - left
  const height = Math.max(...xy.map((v) => v[1])) - top
  return draftFrameSchema.parse({
    left,
    top,
    width,
    height,
    imageId,
    vertices: xy.map(([x, y]) => [(x - left) / width, (y - top) / height]),
  })
}

/**
 * 根据底稿取景和阅读顺序生成画格及对应图层。
 * @example panelLayers({ asset, frame, id, order, page })
 */
export const panelLayers = ({
  asset,
  frame,
  id,
  order,
  page,
}: {
  asset: Asset
  frame: DraftFrame
  id: string
  order: number
  page: Pick<Page, 'width' | 'height'>
}) => {
  if (frame.left + frame.width > asset.width || frame.top + frame.height > asset.height) {
    throw new UserIssue('画格超出底稿边界')
  }
  const box = {
    x: (frame.left * page.width) / asset.width,
    y: (frame.top * page.height) / asset.height,
    width: (frame.width * page.width) / asset.width,
    height: (frame.height * page.height) / asset.height,
  }
  const panel = makeLayer('panel', {
    ...box,
    id,
    name: '第 ' + order + ' 格',
    draftFrame: frame,
    shape: 'polygon',
    vertices: frame.vertices,
    readingOrder: order,
    strokeWidth: 0,
  })
  const image = makeLayer('image', {
    ...box,
    id: frame.imageId,
    parentId: id,
    name: '底稿取景',
    assetId: asset.id,
    strokeWidth: 0,
    sourceCrop: [
      frame.left / asset.width,
      frame.top / asset.height,
      (frame.left + frame.width) / asset.width,
      (frame.top + frame.height) / asset.height,
    ],
  })
  return [panel, image]
}

/**
 * 为画格和关联内容生成比对标记，用于识别提交后的变化。
 * @example panelSignature(page, panel)
 */
export const panelSignature = (page: Page, panel: Layer) => {
  return JSON.stringify([
    page.approvedDraft,
    page.width,
    page.height,
    page.dpi,
    panel.draftFrame,
    panel.x,
    panel.y,
    panel.width,
    panel.height,
    panel.rotation,
    panel.shape,
    panel.vertices,
  ])
}

/**
 * 核对单格修改请求并解析对应的工程、页面和画格信息。
 * @example editContext(project, request)
 */
export const editContext = (project: Project, request: PanelEdit) => {
  const page = project.pages.find((p) => p.id === request.pageId)
  const panel = page?.layers.find((l) => l.kind === 'panel' && l.id === request.panelId)
  if (!page || !panel) {
    throw new UserIssue('画页或格框已移除')
  }
  if (isLayerLocked(page.layers, panel)) {
    throw new UserIssue('画格已锁定')
  }
  const refs = request.referenceIds.map((id) => project.assets.find((a) => a.id === id))
  if (
    new Set(request.referenceIds).size !== refs.length ||
    refs.some((a) => !a || !isReference(project, a))
  ) {
    throw new UserIssue('请从参考素材库选择不同的设定图')
  }
  if (page.approvedDraft?.styleId && !request.referenceIds.includes(page.approvedDraft.styleId)) {
    throw new UserIssue('请保留本页已锚定的画风参考')
  }
  if (request.source === 'canvas') {
    const { signature, afterId } = canvasPanelSource(page, panel)
    if (request.signature !== signature) {
      throw new UserIssue('本格墨稿或取景已改变，请重新取景')
    }
    return { source: 'canvas' as const, page, panel, afterId }
  }
  const draft = project.assets.find((a) => a.id === request.draftId)
  const frame = panel.draftFrame
  if (
    !draft ||
    !frame ||
    page.approvedDraft?.assetId !== draft.id ||
    page.approvedDraft.sha256 !== draft.sha256 ||
    request.signature !== panelSignature(page, panel)
  ) {
    throw new UserIssue('底稿或分格已改变，请重新选择')
  }
  if (frame.left + frame.width > draft.width || frame.top + frame.height > draft.height) {
    throw new UserIssue('原图裁切越界')
  }
  if (!refs.some((a) => a?.kind !== 'style')) {
    throw new UserIssue('请至少选择一份人物或物体参考')
  }
  return { source: 'draft' as const, page, panel, frame }
}
