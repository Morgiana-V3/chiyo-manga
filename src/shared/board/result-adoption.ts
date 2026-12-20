/** 根据返图来源和当前目标构造采用动作，避免把结果贴到其他画格。 */
import type { GenerationCard } from '@/shared/schema/board'
import type { Layer, Page, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { makeLayer, type Action } from '@/shared/model'
import { visibleLocalBounds, layerPaperPoint } from '@/shared/panel/panel-geometry'

import { outputAsset } from './element'

/**
 * 核对候选素材与目标画格后生成采纳动作。
 * @example makeAdoptAction({ project, source, page, panel, assetId })
 */
export const makeAdoptAction = ({
  project,
  source,
  page,
  panel,
  assetId = outputAsset(source),
}: {
  project: Project
  source: GenerationCard
  page: Page
  panel: Layer
  assetId?: string | undefined
}): Extract<Action, { type: 'layer.add' }> => {
  const asset = project.assets.find((entry) => entry.id === assetId)
  if (!asset || (asset.id !== source.displayedAssetId && !source.runAssetIds.includes(asset.id))) {
    throw new UserIssue('请选择此生图节点已有的候选结果')
  }
  const bounds = visibleLocalBounds(panel)
  const width = Math.max(8, bounds.width)
  const height = Math.max(8, bounds.height)
  const [cx, cy] = layerPaperPoint(panel, [
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
  ])
  // 图像先在取景范围内居中裁满，再按父画格轮廓限制可见部分。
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
