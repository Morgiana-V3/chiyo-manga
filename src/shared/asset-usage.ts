import { draftLayerIds, isLayerVisible } from './layers'
import type { Asset, Layer, Project } from './model'

interface Location {
  kind:
    | '屏内照片'
    | '场景底图'
    | '破框前景'
    | '画稿'
    | '设计贴片'
    | '取样修补'
    | '局部取景'
    | '图层参考'
    | '选区参考'
    | '成页核对'
  name: string
  regionId?: string
  proofId?: string
}

export interface AssetUsage extends Location {
  pageId: string
  pageNumber: number
  pageName: string
  assetId: string
  version: number
  otherVersion: boolean
  layerId?: string
  draft: boolean
  hidden: boolean
}

export function assetUsages(project: Project, inspected: Asset): AssetUsage[] {
  const family = new Map(
    project.assets.filter((a) => a.familyId === inspected.familyId).map((a) => [a.id, a]),
  )
  const result: AssetUsage[] = []
  for (const [index, page] of project.pages.entries()) {
    const drafts = draftLayerIds(page.layers)
    function add(id: string, location: Location, layer?: Layer) {
      const asset = family.get(id)
      if (!asset) return
      result.push({
        ...location,
        pageId: page.id,
        pageNumber: index + 1,
        pageName: page.name,
        assetId: id,
        version: asset.version,
        otherVersion: id !== inspected.id,
        layerId: layer?.id,
        draft: !!layer && drafts.has(layer.id),
        hidden: !!layer && !isLayerVisible(page.layers, layer),
      })
    }
    for (const layer of page.layers) {
      if (layer.breakoutMask?.matteAssetId)
        add(layer.breakoutMask.matteAssetId, { kind: '破框前景', name: layer.name }, layer)
      if (layer.screenPhoto)
        add(layer.screenPhoto.assetId, { kind: '屏内照片', name: layer.name }, layer)
      if (layer.sceneCamera)
        add(layer.sceneCamera.assetId, { kind: '场景底图', name: layer.name }, layer)
      if (layer.assetId) {
        let kind: Location['kind'] = '画稿'
        if (layer.sample) kind = '取样修补'
        else if (layer.imageMask) kind = '设计贴片'
        else if (layer.sourceCrop) kind = '局部取景'
        add(layer.assetId, { kind, name: layer.name }, layer)
      }
      for (const id of new Set(layer.referenceIds))
        add(id, { kind: '图层参考', name: layer.name }, layer)
      for (const region of layer.regions ?? [])
        for (const id of new Set(region.referenceIds))
          add(id, { kind: '选区参考', name: region.name, regionId: region.id }, layer)
    }
    for (const proof of page.proofs ?? [])
      add(proof.referenceId, { kind: '成页核对', name: proof.note, proofId: proof.id })
  }
  return result
}
