/** 识别可编辑的文本控件，按当前选区与可用命令创建编辑菜单。 */
import { ClipboardPaste, Copy, Redo2, Scissors, TextSelect, Undo2 } from 'lucide-vue-next'

import type { MenuItem } from '@/renderer/src/store/context-menu'
import { editorFeedback } from '@/renderer/src/service/editor'

/**
 * 查找事件所在的文本输入控件，未命中时返回 undefined。
 * @example textControl(target)
 */
export const textControl = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) {
    return
  }
  if (target instanceof HTMLInputElement) {
    if (!['text', 'number', 'search', 'password', 'url', 'tel', 'email'].includes(target.type)) {
      return
    }
    return target
  }
  if (target instanceof HTMLTextAreaElement) {
    return target
  }
  if (target.isContentEditable) {
    return (
      target.closest<HTMLElement>('[contenteditable]:not([contenteditable="false"])') ?? undefined
    )
  }
}

const pasteText = async (control: HTMLElement) => {
  // 只在作者点击粘贴后读取剪贴板，保留浏览器撤销记录、长度限制、输入事件和 Vue 绑定。
  try {
    const text = await navigator.clipboard.readText()
    if (!text || !control.isConnected || document.activeElement !== control) {
      return
    }
    if (!document.execCommand('insertText', false, text)) {
      editorFeedback.reportError('未能粘贴文字，请在输入框里按 Ctrl+V')
    }
  } catch {
    editorFeedback.reportError('无法读取剪贴板，请在输入框里按 Ctrl+V')
  }
}

/**
 * 为指定文本控件生成编辑菜单项。
 * @example textItems(control)
 */
export const textItems = (control: HTMLElement): MenuItem[] => {
  const isField = control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement
  const isReadonly = isField && control.readOnly
  const isSecret = control instanceof HTMLInputElement && control.type === 'password'
  const items: MenuItem[] = []
  const command = (name: string) => {
    if (document.activeElement === control && control.isConnected) {
      document.execCommand(name)
    }
  }
  if (!isReadonly) {
    items.push(
      {
        label: '撤销',
        icon: Undo2,
        shortcut: 'Ctrl+Z',
        disabled: !document.queryCommandEnabled('undo'),
        run: () => command('undo'),
      },
      {
        label: '重做',
        icon: Redo2,
        shortcut: 'Ctrl+Y',
        disabled: !document.queryCommandEnabled('redo'),
        run: () => command('redo'),
      },
    )
  }
  if (!isSecret && !isReadonly) {
    items.push({
      label: '剪切',
      icon: Scissors,
      shortcut: 'Ctrl+X',
      dividerBefore: true,
      disabled: !document.queryCommandEnabled('cut'),
      run: () => command('cut'),
    })
  }
  if (!isSecret) {
    items.push({
      label: '复制',
      icon: Copy,
      shortcut: 'Ctrl+C',
      disabled: !document.queryCommandEnabled('copy'),
      run: () => command('copy'),
    })
  }
  if (!isReadonly) {
    items.push({
      label: '粘贴',
      icon: ClipboardPaste,
      shortcut: 'Ctrl+V',
      dividerBefore: isSecret,
      run: () => pasteText(control),
    })
  }
  items.push({
    label: '全选',
    icon: TextSelect,
    shortcut: 'Ctrl+A',
    dividerBefore: true,
    disabled: !(isField ? control.value : control.textContent),
    run: () => command('selectAll'),
  })
  return items
}
