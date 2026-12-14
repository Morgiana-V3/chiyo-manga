import { computed } from 'vue'
import { isLayerLocked, visiblePrintLayers } from '../../../shared/layers'
import type { Layer } from '../../../shared/model'
import type { Region } from '../../../shared/regions'
import {
  activeRegion,
  activeRegionId,
  documentKey,
  error,
  execute,
  notice,
  notifyUndo,
  page,
  run,
  selected,
  state,
} from '../editor'
import { composition } from './composition-context'
import { canDrawRegion, isRegionTool } from './art-region'

export const regionMode = computed(() => isRegionTool(composition.tool))
export const regionReady = computed(
  () => canDrawRegion(page.value, selected.value) && page.value?.id === composition.pageId,
)
export const regionBusy = computed(
  () =>
    !!state.value?.busy ||
    !!composition.activeGesture ||
    composition.transforming ||
    !!composition.templatePreview,
)
export const availableRegionPanels = computed(() => {
  const p = page.value
  if (!p || !selected.value) return []
  return visiblePrintLayers(p).filter(
    (l) => l.kind === 'panel' && l.id !== selected.value?.parentId && !isLayerLocked(p.layers, l),
  )
})

export function selectRegion(id?: string) {
  if (regionBusy.value) return
  activeRegionId.value = id || undefined
  if (!activeRegion.value || activeRegion.value.inverted) composition.tool = 'region'
}
export function startRegion() {
  if (!regionReady.value || regionBusy.value) return
  composition.tool = 'region'
  composition.settingsPage = undefined
  if (!activeRegion.value) activeRegionId.value = selected.value?.regions?.at(-1)?.id
}

export function patchRegion(patch: Partial<Omit<Region, 'id' | 'points'>>) {
  const pageId = page.value?.id
  const id = selected.value?.id
  const regionId = activeRegion.value?.id
  if (!pageId || !id || !regionId || regionBusy.value) return
  return execute(() => {
    const layer = state.value?.project.pages
      .find((p) => p.id === pageId)
      ?.layers.find((l) => l.id === id)
    const region = layer?.regions?.find((r) => r.id === regionId)
    if (!region) throw new Error('原选区已移除，请重新选择')
    return { type: 'region.set', pageId, id, region: { ...region, ...patch } }
  })
}
export function invertRegion() {
  if (!activeRegion.value || regionBusy.value) return
  if (composition.tool === 'region-erase') composition.tool = 'region'
  void patchRegion({ inverted: !activeRegion.value.inverted })
}
export async function removeRegion() {
  const paper = page.value
  const layer = selected.value
  const region = activeRegion.value
  if (!paper || !layer || !region || regionBusy.value) return
  const key = documentKey.value
  await execute({ type: 'region.remove', pageId: paper.id, id: layer.id, regionId: region.id })
  if (key !== documentKey.value || error.value || selected.value?.id !== layer.id) return
  if (activeRegionId.value === region.id) selectRegion()
  notifyUndo('已移除选区「' + region.name + '」')
}
export async function exportRegion() {
  const layer = selected.value
  const region = activeRegion.value
  if (!layer || !region || regionBusy.value) return
  await run(async () => {
    const path = await window.chiyo.exportMask(layer.id, region.id)
    if (path) notice.value = '已导出蒙版 · ' + path
  })
}

export async function regionLayer(options: { panel: Layer } | { density?: number } = {}) {
  const paper = page.value
  const layer = selected.value
  const region = activeRegion.value
  if (!paper || !layer?.assetId || !region || layer.imageMask || regionBusy.value) return
  if (paper.layers.length >= 500) {
    notice.value = '本页已有 500 个图层，请先整理图层'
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
  if ('panel' in options) {
    await execute({ type: 'region.to-panel', ...ids, panelId: options.panel.id })
  } else {
    await execute({ type: 'layer.extract', ...ids, inkDensity: options.density })
  }
  if (key !== documentKey.value || error.value || selected.value?.id !== ids.newLayerId) return
  composition.tool = 'select'
  notifyUndo(
    'panel' in options
      ? '已将特写放入「' + options.panel.name + '」'
      : '已将「' + region.name + '」提取为独立图层，保留了原稿',
  )
}
