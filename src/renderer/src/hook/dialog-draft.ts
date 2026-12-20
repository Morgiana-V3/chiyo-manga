/** 跟踪弹窗表单的初值与未提交修改，协调取消确认和保存快捷键。 */
import { editorFeedback } from '@/renderer/src/service/editor'

// 关闭时才比较快照，避免输入长提示词时逐字比对。
/**
 * 跟踪对话框草稿与已保存值的差异，关闭前检查未保存更改。
 * @example useDialogDraft(name, read, close)
 */
export const useDialogDraft = (name: string, read: () => unknown, close: () => void) => {
  let saved = JSON.stringify(read())
  const markSaved = () => {
    saved = JSON.stringify(read())
  }
  const dirty = () => {
    return saved !== JSON.stringify(read())
  }
  const guard = (proceed: () => void) => {
    if (!dirty()) {
      proceed()
    } else {
      editorFeedback.confirmDiscard(name, proceed)
    }
  }
  const dismiss = () => {
    guard(close)
  }
  return { markSaved, dismiss, guard, dirty }
}

/**
 * 识别保存快捷键并调度保存回调。
 * @example saveShortcut(event, save)
 */
export const saveShortcut = (event: KeyboardEvent, save: () => void) => {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.shiftKey ||
    event.key.toLowerCase() !== 's' ||
    event.isComposing ||
    event.keyCode === 229
  )
    return
  event.preventDefault()
  if (!event.repeat && !document.querySelector('dialog.confirm-dialog[open]')) {
    save()
  }
}

/**
 * 处理模板指定的提交快捷键，组合输入和长按时跳过重复提交。
 * @example submitShortcut(event, submit)
 */
export const submitShortcut = (
  event: Pick<KeyboardEvent, 'repeat' | 'isComposing' | 'keyCode'>,
  onSubmit: () => void,
) => {
  if (event.repeat || event.isComposing || event.keyCode === 229) return
  onSubmit()
}
