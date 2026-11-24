import { makeLayer, type Asset, type Layer, type Page, type Project } from './model'
import { draftFrameSchema, type PanelEdit, type DraftFrame } from './draft-schema'
import type { Point } from './panel-geometry'
import { isLayerLocked } from './layers'
import { canvasPanelSource } from './canvas-panel'
import { panelVertices } from './panel-geometry'

export function isReference(project: Project, asset: Asset) {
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
export function draftFrame(points: Point[], imageId: string): DraftFrame {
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
export function panelLayers(
  asset: Asset,
  frame: DraftFrame,
  id: string,
  order: number,
  page: Pick<Page, 'width' | 'height'>,
) {
  if (frame.left + frame.width > asset.width || frame.top + frame.height > asset.height)
    throw new Error('画格超出底稿边界')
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
export function panelSignature(page: Page, panel: Layer) {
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
export function editContext(project: Project, request: PanelEdit) {
  const page = project.pages.find((p) => p.id === request.pageId)
  const panel = page?.layers.find((l) => l.kind === 'panel' && l.id === request.panelId)
  if (!page || !panel) throw new Error('画页或格框已移除')
  if (isLayerLocked(page.layers, panel)) throw new Error('画格已锁定')
  const refs = request.referenceIds.map((id) => project.assets.find((a) => a.id === id))
  if (
    new Set(request.referenceIds).size !== refs.length ||
    refs.some((a) => !a || !isReference(project, a))
  )
    throw new Error('请从参考素材库选择不同的设定图')
  if (page.approvedDraft?.styleId && !request.referenceIds.includes(page.approvedDraft.styleId))
    throw new Error('请保留本页已锚定的画风参考')
  if (request.source === 'canvas') {
    const { signature, afterId } = canvasPanelSource(page, panel)
    if (request.signature !== signature) throw new Error('本格墨稿或取景已改变，请重新取景')
    const frame = {
      left: 0,
      top: 0,
      width: Math.round(panel.width),
      height: Math.round(panel.height),
      vertices: panelVertices(panel),
    }
    return { source: 'canvas' as const, page, panel, frame, afterId, refs: refs as Asset[] }
  }
  const draft = project.assets.find((a) => a.id === request.draftId)
  const frame = panel.draftFrame
  if (
    !draft ||
    !frame ||
    page.approvedDraft?.assetId !== draft.id ||
    page.approvedDraft.sha256 !== draft.sha256 ||
    request.signature !== panelSignature(page, panel)
  )
    throw new Error('底稿或分格已改变，请重新选择')
  if (frame.left + frame.width > draft.width || frame.top + frame.height > draft.height)
    throw new Error('原图裁切越界')
  if (!refs.some((a) => a?.kind !== 'style')) throw new Error('请至少选择一份人物或物体参考')
  return { source: 'draft' as const, page, panel, frame, draft, refs: refs as Asset[] }
}
