/** 管理工作台的消息、确认请求和绑定具体工程版本的撤销提示。 */
import { computed, ref, watch } from 'vue'

import { editorSession, state, documentKey } from '@/renderer/src/service/editor/session'

const errorState = ref('')
const error = computed(() => errorState.value)

const noticeState = ref('')
const notice = computed(() => noticeState.value)

const confirmationState = ref<{
  title: string
  message: string
  action: string
  confirm: () => void
}>()
const confirmation = computed(() => confirmationState.value)

/**
 * 在丢弃未保存的修改前请求用户确认。
 * @example editorFeedback.confirmDiscard('未保存的排字', discard)
 */
const confirmDiscard = (what: string, discard: () => void) => {
  if (confirmation.value) return
  confirmationState.value = {
    title: '放弃未保存的修改？',
    message: `关闭后，本次对${what}的修改将丢失。取消可继续编辑。`,
    action: '放弃修改',
    confirm: discard,
  }
}

const undoTarget = ref<{ id: string; revision: number; message: string }>()
const canUndoNotice = computed(
  () =>
    !!undoTarget.value &&
    state.value?.canUndo &&
    state.value.project.id === undoTarget.value.id &&
    state.value.project.revision === undoTarget.value.revision &&
    notice.value === undoTarget.value.message,
)

/**
 * 为当前工程版本展示可撤销的操作提示。
 * @example editorFeedback.notifyUndo('已调整格间距')
 */
const notifyUndo = (message: string) => {
  const project = state.value?.project
  if (project) {
    notify(message)
    undoTarget.value = { id: project.id, revision: project.revision, message }
  }
}

/**
 * 展示当前操作的错误并收起旧的成功提示。
 * @example editorFeedback.reportError('请选择一个可编辑的画格')
 */
const reportError = (message: string) => {
  if (message) {
    clearNotice()
  }
  errorState.value = message
}

/**
 * 清除当前错误信息。
 * @example editorFeedback.clearError()
 */
const clearError = () => {
  errorState.value = ''
}

/**
 * 提示操作结果并结束上一次撤销提示。
 * @example editorFeedback.notify('已保存分镜稿')
 */
const notify = (message: string) => {
  if (message) {
    clearError()
  }
  undoTarget.value = undefined
  noticeState.value = message
}

/**
 * 收起操作结果和对应的撤销入口。
 * @example editorFeedback.clearNotice()
 */
const clearNotice = () => {
  undoTarget.value = undefined
  noticeState.value = ''
}

/**
 * 登记待作者确认的操作，同时只展示一个确认请求。
 * @example editorFeedback.requestConfirmation(request)
 */
const requestConfirmation = (request: NonNullable<typeof confirmation.value>) => {
  if (!confirmation.value) {
    confirmationState.value = request
  }
}

/**
 * 关闭当前确认请求。
 * @example editorFeedback.dismissConfirmation()
 */
const dismissConfirmation = () => {
  confirmationState.value = undefined
}

/**
 * 读取并消耗仍属于当前工程和版本的撤销目标，无效时返回 undefined。
 * @example consumeUndoRevision()
 */
const consumeUndoRevision = () => {
  if (!canUndoNotice.value) return
  const revision = undoTarget.value?.revision
  clearNotice()
  return revision
}

/**
 * 历史动作完成后清除已经失效的撤销入口。
 * @example clearUndoNotice()
 */
const clearUndoNotice = () => {
  if (notice.value === undoTarget.value?.message) {
    clearNotice()
  }
}

/**
 * 统一管理工作台提示、错误和待确认操作。
 * @example editorFeedback.notify('已保存分镜稿')
 */
const editorFeedback = {
  confirmDiscard,
  notifyUndo,
  reportError,
  clearError,
  notify,
  clearNotice,
  requestConfirmation,
  dismissConfirmation,
}

editorSession.registerEffects(() => {
  watch(
    documentKey,
    () => {
      confirmationState.value = undefined
      clearNotice()
      clearError()
    },
    { flush: 'sync' },
  )
})

export {
  error,
  notice,
  confirmation,
  canUndoNotice,
  editorFeedback,
  consumeUndoRevision,
  clearUndoNotice,
}
