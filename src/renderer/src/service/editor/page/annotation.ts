/** 处理批注选择、投递、撤销、删除和结果采用，保护跨工程的异步操作。 */
import { outcome, UserIssue } from '@/shared/outcome'
import { isLayerLocked, subtreeIds } from '@/shared/layer/layers'
import { annotationHitPanel, type PageAnnotation } from '@/shared/review/annotations'
import { editorSession, state, documentKey } from '@/renderer/src/service/editor/session'
import { editorDialog } from '@/renderer/src/service/editor/feedback/dialog'
import { editorFeedback } from '@/renderer/src/service/editor/feedback/notice'
import { queueEdit, sendAction, commandService } from '@/renderer/src/service/editor/command'
import { reviewingAnnotation, editorReview } from '@/renderer/src/service/editor/feedback/review'

import {
  page,
  selected,
  selectedAnnotationId,
  selectedAnnotation,
  editorSelection,
} from './selection'

/**
 * 切换当前页面中选中的批注。
 * @example annotationService.selectAnnotation(annotation.id)
 */
const selectAnnotation = (id: string | undefined): void => {
  if (id && state.value?.project.selectedId) {
    void commandService.execute({ type: 'selection.set', id: null })
  }
  editorSelection.setAnnotation(id)
}

/**
 * 在指定页面坐标创建批注，可指定修稿方式和选区形状。
 * @example await annotationService.createAnnotationAt(320, 240)
 */
const createAnnotationAt = async (
  pageX: number,
  pageY: number,
  options?: {
    mode?: PageAnnotation['mode']
    shape?: PageAnnotation['region']['shape']
    rect?: [number, number, number, number]
    panelId?: string | null
  },
): Promise<PageAnnotation | undefined> => {
  if (!page.value) {
    return undefined
  }
  const hit = annotationHitPanel({ page: page.value, pageX, pageY, panelId: options?.panelId })
  const panelId = options?.panelId !== undefined ? options.panelId : (hit?.panel.id ?? null)
  const center: [number, number] = hit
    ? hit.local
    : [
        Math.min(1, Math.max(0, pageX / page.value.width)),
        Math.min(1, Math.max(0, pageY / page.value.height)),
      ]
  const nextIndex = 1 + Math.max(0, ...(page.value.annotations ?? []).map((item) => item.index))
  const now = new Date().toISOString()
  const shape = options?.shape ?? 'circle'
  const annotation: PageAnnotation = {
    id: crypto.randomUUID(),
    index: nextIndex,
    panelId,
    mode: options?.mode ?? 'local',
    region:
      shape === 'rect'
        ? {
            shape: 'rect',
            center,
            rect: options?.rect ?? [
              Math.max(0, center[0] - 0.16),
              Math.max(0, center[1] - 0.16),
              0.32,
              0.32,
            ],
          }
        : {
            shape: 'circle',
            center,
            radius: 0.15,
          },
    prompt: '',
    references: [],
    sourceMode: 'canvas',
    status: 'draft',
    candidateAssetIds: [],
    createdAt: now,
    updatedAt: now,
  }

  const operationResult = await commandService.execute({
    type: 'annotation.add',
    pageId: page.value.id,
    annotation,
  })
  if (operationResult.success) {
    selectAnnotation(annotation.id)
    if (!panelId) {
      editorFeedback.notify('已创建页级批注；请先在画布上划出漫画格，再在右侧绑定所属格后推送')
    }
    return annotation
  }
  return undefined
}

/**
 * 更新指定页的批注，未传页面时使用当前页。
 * @example await annotationService.updateAnnotation(id, patch, pageId)
 */
const updateAnnotation = async (
  id: string,
  patch: Partial<PageAnnotation>,
  pageId = page.value?.id,
) => {
  if (!pageId) {
    return outcome.failure('PROJECT_CHANGED', '当前页面不存在')
  }
  return commandService.execute({
    type: 'annotation.update',
    pageId,
    id,
    patch: { ...patch, updatedAt: new Date().toISOString() },
  })
}

/**
 * 将移除批注的操作加入编辑队列，避免跨工程执行。
 * @example await annotationService.removeAnnotation(annotation.id, page.id)
 */
const removeAnnotation = (id: string, pageId = page.value?.id) => {
  const key = documentKey.value
  return queueEdit(async () => {
    if (!pageId || documentKey.value !== key) return
    const annotation = state.value?.project.pages
      .find((p) => p.id === pageId)
      ?.annotations?.find((a) => a.id === id)
    if (!annotation) return
    if (annotation.status === 'queued' || annotation.status === 'running') {
      const next = await window.chiyo.annotationCancel(id, pageId)
      if (documentKey.value !== key) return
      editorSession.applyReply(next)
    }
    await sendAction({ type: 'annotation.remove', pageId, id })
    if (documentKey.value !== key) return
    if (selectedAnnotationId.value === id) {
      editorSelection.clearAnnotation()
    }
    if (
      reviewingAnnotation.value?.annotationId === id &&
      reviewingAnnotation.value.pageId === pageId
    ) {
      editorReview.closeReview()
    }
  })
}

/**
 * 删除当前选中的批注或图层，页面已切换时跳过。
 * @example await annotationService.deleteSelection(pageId)
 */
const deleteSelection = async (pageId = page.value?.id): Promise<void> => {
  const current = page.value
  if (!current || pageId !== current.id) return
  if (selectedAnnotation.value) {
    await removeAnnotation(selectedAnnotation.value.id, pageId)
    return
  }
  const layer = selected.value
  if (!layer || state.value?.busy || isLayerLocked(current.layers, layer)) return
  const ids = subtreeIds(current.layers, layer.id)
  if (current.layers.some((l) => ids.has(l.id) && l.locked)) return
  await commandService.execute({ type: 'layer.remove', pageId, id: layer.id })
}

/**
 * 将指定候选图采纳为该批注的修订结果。
 * @example await annotationService.adoptAnnotationCandidate(annotationId, assetId, pageId)
 */
const adoptAnnotationCandidate = async (
  annotationId: string,
  assetId: string,
  pageId = page.value?.id,
): Promise<boolean> => {
  if (!pageId) {
    return false
  }
  const operationResult = await commandService.execute({
    type: 'annotation.adopt',
    pageId,
    annotationId,
    assetId,
    newLayerId: crypto.randomUUID(),
  })
  if (operationResult.success) {
    editorFeedback.notify('已将 GPT 修订结果采用到对应漫画格')
    return true
  }
  return false
}

/**
 * 将指定页的多条批注提交到修稿队列。
 * @example await annotationService.enqueueAnnotations([annotation.id], page.id)
 */
const enqueueAnnotations = async (
  annotationIds: string[],
  pageId = page.value?.id,
): Promise<void> => {
  if (!pageId || !annotationIds.length) {
    return
  }
  await enqueueAnnotationGroups(new Map([[pageId, annotationIds]]))
}

/**
 * 按页面分组安排多条批注的修稿任务。
 * @example await annotationService.enqueueAnnotationGroups(groups)
 */
const enqueueAnnotationGroups = async (groups: Map<string, string[]>): Promise<void> => {
  const key = documentKey.value
  await commandService.waitForEdits()
  if (!key || documentKey.value !== key || !groups.size) {
    return
  }
  await commandService.run(async () => {
    const settings = await window.chiyo.aiSettingsGet()
    if (documentKey.value !== key) return
    if (!settings.hasApiKey) {
      editorDialog.openSettings('ai')
      throw new UserIssue('请先在 AI 设置中填写 API Key')
    }
    let submitted = 0
    for (const [ownerId, ids] of groups) {
      if (documentKey.value !== key) {
        return
      }
      const next = await window.chiyo.annotationEnqueue(ownerId, ids)
      if (documentKey.value !== key || next.project.id !== state.value?.project.id) {
        return
      }
      editorSession.applyReply(next)
      submitted += ids.length
    }
    editorFeedback.notify(`已推送 ${submitted} 条批注到后台队列，你可以继续编辑其他页面`)
  })
}

/**
 * 取消目标批注的修稿请求。
 * @example await annotationService.cancelAnnotationJobs(annotationId, pageId)
 */
const cancelAnnotationJobs = async (
  annotationId?: string,
  pageId = page.value?.id,
): Promise<void> => {
  await commandService.run(async () => {
    editorSession.applyReply(await window.chiyo.annotationCancel(annotationId, pageId))
  })
}

/**
 * 取消所有待处理的批注修稿任务。
 * @example await annotationService.cancelAllAnnotationJobs()
 */
const cancelAllAnnotationJobs = async (): Promise<void> => {
  await commandService.run(async () => {
    editorSession.applyReply(await window.chiyo.annotationCancel())
  })
}

/**
 * 管理页内批注的编辑、修稿任务和候选图采纳。
 * @example await annotationService.createAnnotationAt(320, 240)
 */
const annotationService = {
  selectAnnotation,
  createAnnotationAt,
  updateAnnotation,
  removeAnnotation,
  deleteSelection,
  adoptAnnotationCandidate,
  enqueueAnnotations,
  enqueueAnnotationGroups,
  cancelAnnotationJobs,
  cancelAllAnnotationJobs,
}

export { annotationService }
