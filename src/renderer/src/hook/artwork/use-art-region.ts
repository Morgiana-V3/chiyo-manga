/** 管理画稿选区的编辑模式、候选画格与蒙版操作，校验当前图片是否可编辑。 */
import { computed } from 'vue'

import { UserIssue } from '@/shared/outcome'
import { compositionService, composition } from '@/renderer/src/store/composition-context'
import { isLayerLocked, visiblePrintLayers } from '@/shared/layer/layers'
import type { Layer } from '@/shared/model'
import type { Region } from '@/shared/artwork/regions'
import {
  editorSelection,
  editorFeedback,
  activeRegion,
  activeRegionId,
  documentKey,
  page,
  selected,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import { canDrawRegion, isRegionTool } from '@/renderer/src/service/artwork'

export const isRegionMode = computed(() => isRegionTool(composition.tool))
export const isRegionReady = computed(
  () => canDrawRegion(page.value, selected.value) && page.value?.id === composition.pageId,
)
export const isRegionBusy = computed(
  () => !!state.value?.busy || !!composition.activeGesture || composition.transforming,
)
export const availableRegionPanels = computed(() => {
  const p = page.value
  if (!p || !selected.value) return []
  return visiblePrintLayers(p).filter(
    (l) => l.kind === 'panel' && l.id !== selected.value?.parentId && !isLayerLocked(p.layers, l),
  )
})

/**
 * 切换当前图像选区，省略标识时清除选择。
 * @example regionService.selectRegion(region.id)
 */
const selectRegion = (id?: string) => {
  if (isRegionBusy.value) return
  editorSelection.selectRegion(id || undefined)
  if (!activeRegion.value || activeRegion.value.inverted) {
    compositionService.selectTool('region')
  }
}

/**
 * 开始绘制新的图像选区。
 * @example regionService.startRegion()
 */
const startRegion = () => {
  if (!isRegionReady.value || isRegionBusy.value) return
  compositionService.selectTool('region')
  compositionService.closeSettings()
  if (!activeRegion.value) {
    editorSelection.selectRegion(selected.value?.regions?.at(-1)?.id)
  }
}

/**
 * 更新当前选区的属性。
 * @example regionService.patchRegion(patch)
 */
const patchRegion = (patch: Partial<Omit<Region, 'id' | 'points'>>) => {
  const pageId = page.value?.id
  const id = selected.value?.id
  const regionId = activeRegion.value?.id
  if (!pageId || !id || !regionId || isRegionBusy.value) return
  return commandService.execute(() => {
    const layer = state.value?.project.pages
      .find((p) => p.id === pageId)
      ?.layers.find((l) => l.id === id)
    const region = layer?.regions?.find((r) => r.id === regionId)
    if (!region) {
      throw new UserIssue('原选区已移除，请重新选择')
    }
    return { type: 'region.set', pageId, id, region: { ...region, ...patch } }
  })
}

/**
 * 反转当前选区的保留范围。
 * @example regionService.invertRegion()
 */
const invertRegion = () => {
  if (!activeRegion.value || isRegionBusy.value) return
  if (composition.tool === 'region-erase') {
    compositionService.selectTool('region')
  }
  void patchRegion({ inverted: !activeRegion.value.inverted })
}

/**
 * 删除正在编辑的图像选区。
 * @example await regionService.removeRegion()
 */
const removeRegion = async () => {
  const paper = page.value
  const layer = selected.value
  const region = activeRegion.value
  if (!paper || !layer || !region || isRegionBusy.value) return
  const key = documentKey.value
  const operationResult = await commandService.execute({
    type: 'region.remove',
    pageId: paper.id,
    id: layer.id,
    regionId: region.id,
  })
  if (key !== documentKey.value || !operationResult.success || selected.value?.id !== layer.id)
    return
  if (activeRegionId.value === region.id) {
    selectRegion()
  }
  editorFeedback.notifyUndo('已移除选区「' + region.name + '」')
}

/**
 * 按当前选区导出图像。
 * @example await regionService.exportRegion()
 */
const exportRegion = async () => {
  const layer = selected.value
  const region = activeRegion.value
  if (!layer || !region || isRegionBusy.value) return
  await commandService.run(async () => {
    const path = await window.chiyo.exportMask(layer.id, region.id)
    if (path) {
      editorFeedback.notify('已导出蒙版 · ' + path)
    }
  })
}

/**
 * 从当前选区生成独立图层，可指定目标画格或网点密度。
 * @example await regionService.createRegionLayer({ panel })
 */
const regionLayer = async (options: { panel: Layer } | { density?: number } = {}) => {
  const paper = page.value
  const layer = selected.value
  const region = activeRegion.value
  if (!paper || !layer?.assetId || !region || layer.imageMask || isRegionBusy.value) return
  if (paper.layers.length >= 500) {
    editorFeedback.notify('本页已有 500 个图层，请先整理图层')
    return
  }
  const key = documentKey.value
  const ids = {
    id: layer.id,
    pageId: paper.id,
    sourceAssetId: layer.assetId,
    regionId: region.id,
    newLayerId: crypto.randomUUID(),
  }
  let operationResult: Awaited<ReturnType<typeof commandService.execute>>
  if ('panel' in options) {
    operationResult = await commandService.execute({
      type: 'region.to-panel',
      ...ids,
      panelId: options.panel.id,
    })
  } else {
    operationResult = await commandService.execute({
      type: 'layer.extract',
      ...ids,
      inkDensity: options.density,
    })
  }
  if (
    key !== documentKey.value ||
    !operationResult.success ||
    selected.value?.id !== ids.newLayerId
  )
    return
  compositionService.selectTool('select')
  editorFeedback.notifyUndo(
    'panel' in options
      ? '已将特写放入「' + options.panel.name + '」'
      : '已将「' + region.name + '」提取为独立图层，保留了原稿',
  )
}

/**
 * 维护图像选区并提交选区导出或图层创建操作。
 * @example regionService.selectRegion(region.id)
 */
const regionService = {
  selectRegion,
  startRegion,
  patchRegion,
  invertRegion,
  removeRegion,
  exportRegion,
  createRegionLayer: regionLayer,
}

export { regionService }
