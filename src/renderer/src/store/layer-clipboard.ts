/** 保存复制的图层快照，按当前页面和素材可用性决定能否粘贴。 */
import { computed, shallowRef, watch } from 'vue'

import { activePage, type Project } from '@/shared/model'
import { captureLayer, createPasteAction, type LayerCopy } from '@/shared/layer/layer-copy'
import {
  editorSession,
  editorFeedback,
  state,
  selected,
  documentKey,
  commandService,
} from '@/renderer/src/service/editor'

const clipboard = shallowRef<LayerCopy>()
export const canPasteLayers = computed(
  () => !!clipboard.value && clipboard.value.projectId === state.value?.project.id,
)

/**
 * 复制指定图层及其关联内容到工程剪贴板。
 * @example clipboardService.copyLayer(id)
 */
const copyLayer = (id = selected.value?.id): void => {
  if (!id || !state.value || state.value.busy) {
    return
  }
  void commandService.run(async () => {
    clipboard.value = captureLayer({
      project: JSON.parse(JSON.stringify(state.value!.project)),
      id,
    })
    const root = clipboard.value.layers.find((layer) => layer.id === id)!
    editorFeedback.notify(`已复制「${root.name}」；切换页面后按 Ctrl+V 粘贴`)
  })
}

/**
 * 将剪贴板图层粘贴到当前页面或指定文件夹。
 * @example await clipboardService.pasteLayers(folderId)
 */
const pasteLayers = async (folderId: string | null = null): Promise<void> => {
  if (!clipboard.value || !canPasteLayers.value || state.value?.busy) {
    return
  }
  await commandService.execute(createPasteAction({ copy: clipboard.value, folderId }))
  editorFeedback.clearNotice()
}

/**
 * 在当前页创建指定图层的副本。
 * @example await clipboardService.duplicateLayer(id)
 */
const duplicateLayer = async (id = selected.value?.id): Promise<void> => {
  if (!id || !state.value || state.value.busy) {
    return
  }
  const project: Project = JSON.parse(JSON.stringify(state.value.project))
  const source = activePage(project).layers.find((layer) => layer.id === id)
  await commandService.run(async () => {
    const copy = captureLayer({ project, id, isInheritedAppearancePreserved: false })
    await commandService.execute(
      createPasteAction({ copy, folderId: source?.folderId ?? null, isDuplicate: true }),
    )
  })
}

/**
 * 管理图层复制、粘贴和原位复制。
 * @example clipboardService.copyLayer(id)
 */
const clipboardService = { copyLayer, pasteLayers, duplicateLayer }

editorSession.registerEffects(() => {
  watch(
    documentKey,
    () => {
      clipboard.value = undefined
    },
    { flush: 'sync' },
  )
})

export { clipboardService }
