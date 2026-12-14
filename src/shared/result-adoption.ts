import { outputAsset, type GenerationCard } from './board'
import { makeLayer, type Action, type Layer, type Page, type Project } from './model'
import { visibleLocalBounds, layerPaperPoint } from './panel-geometry'

export function makeAdoptAction(
  project: Project,
  source: GenerationCard,
  page: Page,
  panel: Layer,
  assetId = outputAsset(source),
): Extract<Action, { type: 'layer.add' }> {
  const asset = project.assets.find((entry) => entry.id === assetId)
  if (!asset || (asset.id !== source.displayedAssetId && !source.runAssetIds.includes(asset.id)))
    throw new Error('请选择此生图节点已有的候选结果')
  const bounds = visibleLocalBounds(panel)
  const width = Math.max(8, bounds.width)
  const height = Math.max(8, bounds.height)
  const [cx, cy] = layerPaperPoint(panel, [
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
  ])
  // ImageArtwork uses a centered slice inside these bounds. parentId clips it to the panel contour.
  return {
    type: 'layer.add',
    pageId: page.id,
    placeInPanel: true,
    layer: makeLayer('image', {
      name: asset.name,
      assetId: asset.id,
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
      rotation: panel.rotation,
      parentId: panel.id,
      folderId: panel.folderId,
      grayscale: true,
      strokeWidth: 0,
    }),
  }
}
