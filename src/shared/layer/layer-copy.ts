/** 捕获图层及其子树，粘贴时重新分配标识并修复内部引用。 */
import type { Layer, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { remapTailAnchors } from '@/shared/lettering/tail-anchor'
import { activePage, type Action } from '@/shared/model'

import { alignedPatches, draftLayerIds, orderedLayers, subtreeIds } from './layers'

export type LayerCopy = {
  /** 复制来源的工程标识，避免误用其他工程的素材。 */
  projectId: string
  /** 复制范围的根图层标识。 */
  rootId: string
  /** 复制时冻结的图层集合，包含相关子层。 */
  layers: Layer[]
}

// 复制时生成独立快照，后续对原图层的修改不能影响已复制内容。
/**
 * 复制图层及关联内容，可选择保留从上级继承的外观。
 * @example captureLayer({ project, id, isInheritedAppearancePreserved: true })
 */
export const captureLayer = ({
  project,
  id,
  isInheritedAppearancePreserved = true,
}: {
  project: Project
  id: string
  isInheritedAppearancePreserved?: boolean
}): LayerCopy => {
  const page = activePage(project)
  const root = page.layers.find((layer) => layer.id === id)
  if (!root) {
    throw new UserIssue('要复制的图层不存在')
  }
  const included = subtreeIds(page.layers, id)
  for (const patch of alignedPatches(page.layers, root)) {
    included.add(patch.id)
  }
  let isExpanded = true
  while (isExpanded) {
    isExpanded = false
    for (const layer of page.layers) {
      if (layer.parentId && included.has(layer.parentId) && !included.has(layer.id)) {
        for (const childId of subtreeIds(page.layers, layer.id)) {
          included.add(childId)
        }
        isExpanded = true
      }
    }
  }
  const layers = structuredClone(page.layers.filter((layer) => included.has(layer.id)))
  const drafts = draftLayerIds(page.layers)
  for (const layer of layers) {
    if (layer.folderId && !included.has(layer.folderId)) {
      let ancestor = page.layers.find((entry) => entry.id === layer.folderId)
      while (ancestor && isInheritedAppearancePreserved) {
        layer.visible = layer.visible && ancestor.visible
        if (ancestor.draft) {
          layer.draft = true
        }
        layer.opacity *= ancestor.opacity
        ancestor = page.layers.find((entry) => entry.id === ancestor!.folderId)
      }
      layer.folderId = null
    }
  }
  // 单独复制已裁切图片时，目标页仍需要原来的精确裁切轮廓。
  const dependencies = new Map<string, Layer>()
  for (const layer of layers) {
    if (!layer.parentId || included.has(layer.parentId) || dependencies.has(layer.parentId)) {
      continue
    }
    const panel = page.layers.find((entry) => entry.id === layer.parentId)
    if (!panel || panel.kind !== 'panel') {
      throw new UserIssue('原图层的裁切格框不存在')
    }
    dependencies.set(panel.id, {
      ...structuredClone(panel),
      name: `${panel.name.slice(0, 190)} · 裁切参照`,
      folderId: null,
      parentId: null,
      visible: false,
      ...(isInheritedAppearancePreserved && drafts.has(panel.id) ? { draft: true } : {}),
    })
  }
  return {
    projectId: project.id,
    rootId: id,
    layers: orderedLayers([...dependencies.values(), ...layers]),
  }
}

/**
 * 为粘贴或原位复制分配新标识并重建图层之间的引用。
 * @example createPasteAction({ copy, folderId, isDuplicate })
 */
export const createPasteAction = ({
  copy,
  folderId = null,
  isDuplicate = false,
}: {
  copy: LayerCopy
  folderId?: string | null
  isDuplicate?: boolean
}): Extract<Action, { type: 'layer.paste' }> => {
  const ids = new Map(copy.layers.map((layer) => [layer.id, crypto.randomUUID()]))
  const layers = copy.layers.map((source) => {
    const layer = structuredClone(source)
    if (layer.breakoutMask?.abovePanelIds) {
      layer.breakoutMask.abovePanelIds = layer.breakoutMask.abovePanelIds.flatMap(
        (id) => ids.get(id) ?? (isDuplicate ? [id] : []),
      )
    }
    remapTailAnchors(layer, (id) => ids.get(id))
    if (layer.patchSourceId) {
      layer.patchSourceId = ids.get(layer.patchSourceId)
    }
    layer.id = ids.get(source.id)!
    layer.folderId =
      source.folderId && ids.has(source.folderId) ? ids.get(source.folderId)! : folderId
    layer.parentId = source.parentId ? (ids.get(source.parentId) ?? null) : null
    if (isDuplicate) {
      layer.x += 24
      layer.y += 24
      if (source.id === copy.rootId) {
        layer.name = `${source.name.slice(0, 197)} 副本`
      }
    }
    return layer
  })
  return {
    type: 'layer.paste',
    sourceProjectId: copy.projectId,
    layers,
    selectedId: ids.get(copy.rootId)!,
  }
}
