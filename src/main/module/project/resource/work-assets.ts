/** 汇总当前工程和历史版本仍引用的素材，供保存和清理时判定保留范围。 */
import { isReference } from '@/shared/script/draft-studio'
import { isGenerationCard, isAnnotationCard, allBoardItems } from '@/shared/board/element'
import type { Project } from '@/shared/model'

// 清理素材时需要保留撤销和重做两个方向引用的文件。
/**
 * 收集当前工程及历史版本仍需保留的素材。
 * @example retainedAssets(current, history)
 */
export const retainedAssets = (current: Project, history: Project[]) => {
  const currentIds = new Set(current.assets.map((asset) => asset.id))
  const keep = new Set<string>()
  const dependencies = new Map<string, Set<string>>()
  const add = (...ids: (string | null | undefined)[]) => {
    for (const id of ids) {
      if (id) {
        keep.add(id)
      }
    }
  }
  for (const project of [current, ...history]) {
    for (const asset of project.assets) {
      // 只在历史中出现的导入素材可能随撤销独立恢复。
      if (!currentIds.has(asset.id) || isReference(project, asset)) {
        add(asset.id)
      }
      const sources = [
        asset.familyId !== asset.id ? asset.familyId : undefined,
        asset.matte?.sourceId,
        asset.annotationResult?.sourceSnapshotAssetId,
        asset.panelEdit && 'draftId' in asset.panelEdit ? asset.panelEdit.draftId : undefined,
        ...(asset.panelEdit?.referenceIds ?? []),
      ]
      for (const id of sources) {
        if (!id) {
          continue
        }
        const ids = dependencies.get(asset.id) ?? new Set<string>()
        ids.add(id)
        dependencies.set(asset.id, ids)
      }
    }
    for (const page of project.pages) {
      add(page.approvedDraft?.assetId, page.approvedDraft?.styleId)
      for (const layer of page.layers) {
        add(
          layer.assetId,
          layer.breakoutMask?.matteAssetId,
          layer.speakerDesignId,
          layer.sceneCamera?.assetId,
          layer.screenPhoto?.assetId,
          ...layer.referenceIds,
          ...(layer.imageVersions ?? []),
          ...(layer.editBrief?.referenceIds ?? []),
        )
        for (const region of layer.regions ?? []) {
          add(...region.referenceIds)
        }
        for (const tail of layer.tails ?? []) {
          add(tail.anchor?.assetId)
        }
      }
      for (const proof of page.proofs ?? []) {
        add(proof.referenceId)
      }
      for (const a of page.annotations ?? []) {
        add(
          a.sourceSnapshotAssetId,
          a.adoptedAssetId,
          ...a.candidateAssetIds,
          ...a.references.map((ref) => ref.assetId),
        )
      }
    }
    for (const item of allBoardItems(project)) {
      if (item.kind === 'image') {
        add(item.assetId)
      }
      if (isAnnotationCard(item)) {
        for (const a of item.annotations ?? []) {
          add(
            a.cardSource?.assetId,
            a.adoptedAssetId,
            a.sourceSnapshotAssetId,
            ...a.candidateAssetIds,
            ...a.references.map((r) => r.assetId),
          )
        }
      }
      if (isGenerationCard(item)) {
        add(
          item.displayedAssetId,
          ...item.runAssetIds,
          ...item.recipe.references.map((ref) => ref.assetId),
        )
      }
    }
    for (const { input, resultAssetId } of project.generations) {
      add(resultAssetId, input.sourceAssetId, input.compositionAssetId, ...input.referenceIds)
      for (const subject of input.subjects ?? []) {
        add(subject.designId)
      }
      for (const crop of input.referenceCrops ?? []) {
        add(crop.assetId)
      }
    }
  }
  // 遍历集合时新加入的源图仍会被访问，可以继续追溯派生素材的来源。
  for (const id of keep) {
    for (const source of dependencies.get(id) ?? []) {
      keep.add(source)
    }
  }
  return keep
}
