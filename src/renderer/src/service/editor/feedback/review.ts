/** 管理候选图、批注和出稿窗口的目标，工程切换时同步解除全部绑定。 */
import { computed, ref, watch } from 'vue'

import type { PressBook } from '@/shared/export/print-edition'
import { editorSession, documentKey } from '@/renderer/src/service/editor/session'
import { page } from '@/renderer/src/service/editor/page/selection'

const annotatingCardState = ref<{ cardId: string; draftId?: string }>()
const annotatingCard = computed(() => annotatingCardState.value)

const reviewingAnnotationState = ref<{ pageId: string; annotationId: string }>()
const reviewingAnnotation = computed(() => reviewingAnnotationState.value)

/**
 * 打开指定页面的批注修稿审阅。
 * @example editorReview.reviewAnnotation(annotationId, pageId)
 */
const reviewAnnotation = (annotationId: string, pageId = page.value?.id) => {
  if (pageId) {
    reviewingAnnotationState.value = { pageId, annotationId }
  }
}
const pressProofState = ref<{ book: PressBook; projectId: string; revision: number }>()
const pressProof = computed(() => pressProofState.value)

const manuscriptExportFormatState = ref<'cbz' | 'pdf' | 'html' | 'social'>()
const manuscriptExportFormat = computed(() => manuscriptExportFormatState.value)

const candidateReviewState = ref<{
  assetId: string
  targetLayerId?: string
  sourceAssetId?: string
}>()
const candidateReview = computed(() => candidateReviewState.value)

/**
 * 打开导出前的印刷校样。
 * @example editorReview.openPressProof(proof)
 */
const openPressProof = (proof: NonNullable<typeof pressProof.value>) => {
  pressProofState.value = proof
}

/**
 * 关闭印刷校样。
 * @example editorReview.closePressProof()
 */
const closePressProof = () => {
  pressProofState.value = undefined
}

/**
 * 按指定格式打开整册导出窗口。
 * @example editorReview.openExport('pdf')
 */
const openExport = (format: NonNullable<typeof manuscriptExportFormat.value>) => {
  manuscriptExportFormatState.value = format
}

/**
 * 关闭整册导出窗口。
 * @example editorReview.closeExport()
 */
const closeExport = () => {
  manuscriptExportFormatState.value = undefined
}

/**
 * 定位候选图并保留与原图的对应关系。
 * @example editorReview.setCandidate(target)
 */
const setCandidate = (target: typeof candidateReview.value) => {
  candidateReviewState.value = target
}

/**
 * 结束候选图对比并清除当前目标。
 * @example editorReview.closeCandidate()
 */
const closeCandidate = () => {
  candidateReviewState.value = undefined
}

/**
 * 在指定画布卡片上打开批注编辑。
 * @example editorReview.openAnnotation(card)
 */
const openAnnotation = (card: NonNullable<typeof annotatingCard.value>) => {
  annotatingCardState.value = card
}

/**
 * 结束当前画布卡片的批注编辑。
 * @example editorReview.closeAnnotation()
 */
const closeAnnotation = () => {
  annotatingCardState.value = undefined
}

/**
 * 结束批注修订结果的审核。
 * @example editorReview.closeReview()
 */
const closeReview = () => {
  reviewingAnnotationState.value = undefined
}

/**
 * 打开和关闭与当前工程绑定的审核窗口。
 * @example editorReview.openExport('pdf')
 */
const editorReview = {
  reviewAnnotation,
  openPressProof,
  closePressProof,
  openExport,
  closeExport,
  setCandidate,
  closeCandidate,
  openAnnotation,
  closeAnnotation,
  closeReview,
}

editorSession.registerEffects(() => {
  watch(
    documentKey,
    () => {
      reviewingAnnotationState.value = undefined
      annotatingCardState.value = undefined
      candidateReviewState.value = undefined
      pressProofState.value = undefined
      manuscriptExportFormatState.value = undefined
    },
    { flush: 'sync' },
  )
})

export {
  annotatingCard,
  reviewingAnnotation,
  pressProof,
  manuscriptExportFormat,
  candidateReview,
  editorReview,
}
