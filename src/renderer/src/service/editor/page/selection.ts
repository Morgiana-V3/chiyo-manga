/** 推导当前页面与图层，管理滑杆预览、批注选择和修图选区。 */
import { computed, ref, watch } from 'vue'

import { isReference } from '@/shared/script/draft-studio'
import { activePage, type Layer } from '@/shared/model'
import { editorSession, state, documentKey } from '@/renderer/src/service/editor/session'
import { commandService } from '@/renderer/src/service/editor/command'

const sliderPreview = ref<{ id: string; patch: Partial<Layer> }>()

/**
 * 暂存图层属性供拖动时预览，保留工程中的原始值。
 * @example editorSelection.previewLayer(layer.id, { x: 80 })
 */
const previewLayer = (id: string, patch: Partial<Layer>) => {
  sliderPreview.value = { id, patch }
}

/**
 * 丢弃图层的临时预览。
 * @example editorSelection.clearLayerPreview()
 */
const clearLayerPreview = () => {
  sliderPreview.value = undefined
}

/**
 * 将图层预览的最终属性一次提交到指定页。
 * @example await editorSelection.commitLayerPreview(page.id, layer.id, { x: 80 })
 */
const commitLayerPreview = async (pageId: string, id: string, patch: Partial<Layer>) => {
  const preview = sliderPreview.value
  await commandService.execute({ type: 'layer.update', pageId, id, patch })
  if (sliderPreview.value === preview) {
    clearLayerPreview()
  }
}
const page = computed(() => {
  const current = state.value && activePage(state.value.project)
  const preview = sliderPreview.value
  if (!current || !preview || state.value?.project.selectedId !== preview.id) {
    return current
  }
  return {
    ...current,
    layers: current.layers.map((layer) =>
      layer.id === preview.id ? { ...layer, ...preview.patch } : layer,
    ),
  }
})
const selected = computed(() =>
  page.value?.layers.find((layer) => layer.id === state.value?.project.selectedId),
)
const referenceLibrary = computed(() => {
  const project = state.value?.project
  return project?.assets.filter((asset) => isReference(project, asset)) ?? []
})

const selectedAnnotationIdState = ref<string>()
const selectedAnnotationId = computed(() => selectedAnnotationIdState.value)

const selectedAnnotation = computed(() =>
  page.value?.annotations?.find((item) => item.id === selectedAnnotationId.value),
)

const activeRegionIdState = ref<string>()
const activeRegionId = computed(() => activeRegionIdState.value)

const activeRegion = computed(() =>
  selected.value?.regions?.find((region) => region.id === activeRegionId.value),
)

/**
 * 标记当前页的批注，页面或图层切换时清除。
 * @example editorSelection.setAnnotation(id)
 */
const setAnnotation = (id?: string) => {
  selectedAnnotationIdState.value = id
}

/**
 * 清除批注选择，保留批注内容。
 * @example editorSelection.clearAnnotation()
 */
const clearAnnotation = () => {
  selectedAnnotationIdState.value = undefined
}

/**
 * 切换当前画稿的修图选区。
 * @example editorSelection.selectRegion(region.id)
 */
const selectRegion = (id?: string) => {
  activeRegionIdState.value = id
}

/**
 * 清除修图选区的选择状态。
 * @example editorSelection.clearRegion()
 */
const clearRegion = () => {
  activeRegionIdState.value = undefined
}

/**
 * 管理当前页面的图层预览、批注和图像选区。
 * @example editorSelection.previewLayer(layer.id, { x: 80 })
 */
const editorSelection = {
  previewLayer,
  clearLayerPreview,
  commitLayerPreview,
  setAnnotation,
  clearAnnotation,
  selectRegion,
  clearRegion,
}

editorSession.registerEffects(() => {
  watch(
    [documentKey, () => state.value?.project.revision, () => state.value?.project.selectedId],
    clearLayerPreview,
    { flush: 'sync' },
  )

  watch(
    [documentKey, () => page.value?.id],
    () => {
      selectedAnnotationIdState.value = undefined
      activeRegionIdState.value = undefined
    },
    { flush: 'sync' },
  )

  watch(
    () => selected.value?.id,
    (id) => {
      if (id) {
        selectedAnnotationIdState.value = undefined
      }
      activeRegionIdState.value = undefined
    },
  )
})

export {
  page,
  selected,
  referenceLibrary,
  selectedAnnotationId,
  selectedAnnotation,
  activeRegionId,
  activeRegion,
  editorSelection,
}
