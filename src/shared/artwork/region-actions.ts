/** 应用图片取景、区域蒙版和局部画稿变更，统一处理相关图层的约束。 */
import type { Page, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { makeLayer, type Action } from '@/shared/model'
import { alignedPatches, insertPanelArtwork, isLayerLocked } from '@/shared/layer/layers'

/**
 * 在指定页面应用图片和选区相关的编辑动作。
 * @example applyImageAction(project, page, action)
 */
export const applyImageAction = (
  project: Project,
  page: Page,
  action: Extract<
    Action,
    {
      type:
        | 'region.to-panel'
        | 'region.set'
        | 'region.remove'
        | 'layer.extract'
        | 'image.replace'
        | 'image.patch'
    }
  >,
): string | undefined => {
  const layer = page.layers.find((entry) => entry.id === action.id)
  if (!layer || layer.kind !== 'image' || !layer.assetId || isLayerLocked(page.layers, layer)) {
    throw new UserIssue('请先选择未锁定的画稿')
  }
  if (action.type === 'region.to-panel') {
    const region = layer.regions?.find((entry) => entry.id === action.regionId)
    const panel = page.layers.find((entry) => entry.id === action.panelId && entry.kind === 'panel')
    if (!region || layer.assetId !== action.sourceAssetId) {
      throw new UserIssue('画稿或选区已变化，请重新选择', 'PROJECT_CHANGED')
    }
    if (region.inverted || region.holes?.length || layer.imageMask) {
      throw new UserIssue('特写取景需要原画稿上的实心正选区域')
    }
    if (!panel || isLayerLocked(page.layers, panel)) {
      throw new UserIssue('请选择同页可编辑的漫画格')
    }
    const xs = region.points.map((point) => point[0])
    const ys = region.points.map((point) => point[1])
    const image = makeLayer('image', {
      id: action.newLayerId,
      name: (region.name + ' · 特写').slice(0, 200),
      assetId: layer.assetId,
      x: panel.x,
      y: panel.y,
      width: panel.width,
      height: panel.height,
      rotation: panel.rotation,
      parentId: panel.id,
      folderId: panel.folderId,
      strokeWidth: 0,
      inkDensity: layer.inkDensity,
      inkBlackPoint: layer.inkBlackPoint,
      grayscale: layer.grayscale,
      sourceCrop: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      referenceIds: [...new Set([...layer.referenceIds, ...region.referenceIds])].slice(0, 30),
      notes: region.notes,
      prompt: region.state,
    })
    insertPanelArtwork(page.layers, panel, image)
    return image.id
  } else if (action.type === 'region.set') {
    const regions = (layer.regions ??= [])
    const index = regions.findIndex((entry) => entry.id === action.region.id)
    if (index < 0) {
      regions.push(structuredClone(action.region))
    } else {
      regions[index] = structuredClone(action.region)
    }
  } else if (action.type === 'region.remove') {
    layer.regions = (layer.regions ?? []).filter((entry) => entry.id !== action.regionId)
  } else if (action.type === 'layer.extract' || action.type === 'image.patch') {
    const region = layer.regions?.find((entry) => entry.id === action.regionId)
    if (!region) {
      throw new UserIssue('选区不存在')
    }
    if (layer.imageMask) {
      throw new UserIssue('请在原始画稿上提取选区，避免重复裁切')
    }
    if (
      action.type === 'layer.extract' &&
      (action.sample || action.sourceAssetId) &&
      layer.assetId !== action.sourceAssetId
    ) {
      throw new UserIssue(action.sample ? '取样底稿已变化，请重新取样' : '底稿已变化，请重新圈选')
    }
    if (action.type === 'image.patch') {
      if (layer.assetId !== action.sourceAssetId) {
        throw new UserIssue('底稿已变化，请重新核对', 'PROJECT_CHANGED')
      }
      const source = project.assets.find((asset) => asset.id === layer.assetId)
      const candidate = project.assets.find((asset) => asset.id === action.assetId)
      if (
        !source ||
        !candidate ||
        source.width !== candidate.width ||
        source.height !== candidate.height
      ) {
        throw new UserIssue('局部贴回需要相同尺寸的底稿与候选')
      }
    }
    // 同一原图的新修补应覆盖在旧修补之上。
    const lastPatch =
      action.type === 'image.patch' ? alignedPatches(page.layers, layer).at(-1) : undefined
    const index = Math.max(
      page.layers.indexOf(layer),
      lastPatch ? page.layers.indexOf(lastPatch) : -1,
    )
    page.layers.splice(index + 1, 0, {
      ...structuredClone(layer),
      followArtVersion: undefined,
      id: action.newLayerId,
      name: action.type === 'image.patch' ? region.name.slice(0, 194) + ' · 修稿' : region.name,
      ...(action.type === 'layer.extract' && action.inkDensity !== undefined
        ? { inkDensity: action.inkDensity, name: region.name.slice(0, 190) + ' · 压暗' }
        : {}),
      assetId: action.type === 'image.patch' ? action.assetId : layer.assetId,
      imageMask: { points: region.points, holes: region.holes, inverted: region.inverted },
      patchSourceId: action.type === 'image.patch' ? layer.id : undefined,
      regions: [],
      ...(action.type === 'layer.extract' && action.sample
        ? { sample: action.sample, name: region.name.slice(0, 190) + ' · 取样修补' }
        : {}),
      referenceIds: [...new Set([...layer.referenceIds, ...region.referenceIds])].slice(0, 30),
      notes: region.notes,
      imageVersions: [],
    })
    return action.newLayerId
  } else {
    if (layer.assetId !== action.sourceAssetId) {
      throw new UserIssue('画稿版本已经变化，请重新比较后采用', 'PROJECT_CHANGED')
    }
    const previous = project.assets.find((entry) => entry.id === layer.assetId)!
    const next = project.assets.find((entry) => entry.id === action.assetId)
    if (!next || previous.width !== next.width || previous.height !== next.height) {
      throw new UserIssue('替换画稿需要与原图像素尺寸一致')
    }
    if (action.useMatteOutline) {
      const sourceId = previous.matte?.sourceId ?? previous.id
      if (
        !next.matte ||
        next.matte.sourceId !== sourceId ||
        layer.sourceCrop ||
        layer.sample ||
        layer.detailTone
      ) {
        throw new UserIssue('请先选择相同原稿的完整画稿图层')
      }
      delete layer.imageMask
    }
    layer.imageVersions = [...new Set([...(layer.imageVersions ?? []), layer.assetId])]
      .filter((id) => id !== action.assetId)
      .slice(-50)
    layer.assetId = action.assetId
  }
}
