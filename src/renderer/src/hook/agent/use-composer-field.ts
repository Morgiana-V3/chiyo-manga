/** 在可编辑输入区维护文字与引用标签，协调输入法、光标、剪贴板和引用选择。 */
import { h, render, ref, toRaw, onMounted, watch, inject, type InjectionKey, type Ref } from 'vue'
import {
  Image,
  MapPin,
  Camera,
  ClipboardCheck,
  Frame,
  Type,
  X,
  Sparkles,
  WandSparkles,
  LibraryBig,
  SquareArrowOutUpRight,
} from 'lucide-vue-next'

import { thumbnailSize } from '@/renderer/src/service/editor'
import type { WorkspaceAgentSegment, WorkspaceAgentChip } from '@/shared/agent/workspace-agent'

export const boardPromptQuote: InjectionKey<Ref<string>> = Symbol('boardPromptQuote')
export const elementKinds = {
  blocking: MapPin,
  camera: Camera,
  review: ClipboardCheck,
  portal: SquareArrowOutUpRight,
  image: Image,
  page: Frame,
  text: Type,
  'nai-v5': Sparkles,
  'gpt-image': Sparkles,
}
export const elementLabels = {
  blocking: '站位图',
  camera: '3D 镜头',
  review: '验收单',
  portal: '联动',
  image: '图片',
  page: '构图',
  text: '文字',
  'nai-v5': 'V5 生图',
  'gpt-image': 'GPT 生图',
}

/**
 * 选择输入框内不同引用标记对应的图标。
 * @example chipIcon(chip)
 */
export const chipIcon = (chip: WorkspaceAgentChip) => {
  if (chip.type === 'ref') return elementKinds[chip.kind]
  return chip.type === 'skill' ? WandSparkles : LibraryBig
}
export const caretMarker = '\u200b'

/**
 * 在可编辑输入框和结构化草稿之间同步文字、引用与选择。
 * @example useComposerField(getDraft, isBusy, onDraft)
 */
export const useComposerField = (
  getDraft: () => WorkspaceAgentSegment[],
  isBusy: () => boolean,
  onDraft: (segments: WorkspaceAgentSegment[]) => void,
) => {
  const editor = ref<HTMLElement>()
  let bookmark: Range | undefined

  let emittedDraft: WorkspaceAgentSegment[] | undefined
  const chipReferences = new WeakMap<Node, WorkspaceAgentChip>()
  const makeChip = (item: WorkspaceAgentChip): HTMLElement => {
    const chip = document.createElement('span')
    chip.className = 'agent-inline-chip'
    chip.dataset.kind = item.type
    chip.title = item.name
    chip.contentEditable = 'false'
    chipReferences.set(chip, item)
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'agent-inline-remove control-btn'
    remove.setAttribute(
      'aria-label',
      (item.type === 'skill' ? '移除技能 ' : '移除引用 ') + item.name,
    )
    const icon =
      item.type === 'ref' && item.thumbnailUrl
        ? h('img', {
            class: 'media-img',
            src: item.thumbnailUrl,
            width: thumbnailSize(item.thumbnailUrl)?.width,
            height: thumbnailSize(item.thumbnailUrl)?.height,
            alt: '',
            draggable: false,
          })
        : h(chipIcon(item), { size: 14, 'aria-hidden': true })
    render(
      h('span', { class: 'agent-inline-symbol' }, [
        icon,
        h(X, { size: 14, class: 'agent-inline-x', 'aria-hidden': true }),
      ]),
      remove,
    )
    const name = document.createElement('span')
    name.className = 'agent-inline-name'
    name.textContent = item.name
    chip.append(remove, name)
    return chip
  }

  const readSegments = (parent?: Node): WorkspaceAgentSegment[] => {
    const segments: WorkspaceAgentSegment[] = []
    const appendText = (text: string): void => {
      const value = text.replaceAll(caretMarker, '')
      if (!value) {
        return
      }
      const last = segments.at(-1)
      if (last?.type === 'text') {
        last.text += value
      } else {
        segments.push({ type: 'text', text: value })
      }
    }

    const visit = (node: Node): void => {
      const item = chipReferences.get(node)
      if (item) {
        segments.push(item)
      } else if (node.nodeType === Node.TEXT_NODE) {
        appendText(node.textContent ?? '')
      } else if (node instanceof HTMLBRElement) {
        if (node.nextSibling) {
          appendText('\n')
        }
      } else {
        if (node instanceof HTMLDivElement && node.previousSibling) {
          appendText('\n')
        }
        node.childNodes.forEach(visit)
      }
    }
    parent?.childNodes.forEach(visit)
    return segments
  }

  const syncDraft = (): void => {
    emittedDraft = readSegments(editor.value)
    onDraft(emittedDraft)
  }

  const restoreDraft = (): void => {
    const field = editor.value
    if (!field) {
      return
    }
    emittedDraft = undefined
    field.replaceChildren()
    for (const segment of getDraft()) {
      if (segment.type !== 'text') {
        field.append(makeChip(segment), document.createTextNode(caretMarker))
      } else {
        field.append(document.createTextNode(segment.text))
      }
    }
    bookmark = undefined
  }

  const currentRange = (): Range | undefined => {
    const selection = window.getSelection()
    if (
      selection?.rangeCount &&
      editor.value?.contains(selection.getRangeAt(0).commonAncestorContainer)
    ) {
      return selection.getRangeAt(0).cloneRange()
    }
  }

  const rememberSelection = (): void => {
    const range = currentRange()
    if (range) {
      bookmark = range
    }
  }

  const endRange = (field: HTMLElement): Range => {
    const range = document.createRange()
    range.selectNodeContents(field)
    range.collapse(false)
    return range
  }

  const focus = (range?: Range): void => {
    const field = editor.value
    if (!field || isBusy()) {
      return
    }
    const selection = window.getSelection()
    const position = range ?? bookmark
    field.focus({ preventScroll: true })
    selection?.removeAllRanges()
    selection?.addRange(
      position && field.contains(position.commonAncestorContainer) ? position : endRange(field),
    )
    rememberSelection()
  }

  const insert = (nodes: Node[], replacement?: Range): void => {
    const field = editor.value
    if (!field) {
      return
    }
    const position = replacement ?? currentRange() ?? bookmark
    const range =
      position && field.contains(position.commonAncestorContainer)
        ? position.cloneRange()
        : endRange(field)
    range.deleteContents()
    const fragment = document.createDocumentFragment()
    fragment.append(...nodes)
    const last = fragment.lastChild
    if (last) {
      range.insertNode(fragment)
      if (last instanceof Text) {
        range.setStart(last, last.length)
      } else {
        range.setStartAfter(last)
      }
    }
    range.collapse(true)
    syncDraft()
    focus(range)
  }

  const removeChip = (chip: Node): void => {
    const range = document.createRange()
    range.setStartBefore(chip)
    range.collapse(true)
    const marker = chip.nextSibling
    if (marker instanceof Text && marker.data.startsWith(caretMarker)) {
      marker.deleteData(0, 1)
    }
    chip.parentNode?.removeChild(chip)
    syncDraft()
    focus(range)
  }

  const removeSelectedChip = (type: 'skill' | 'technique', id: string) => {
    const chip = Array.from(editor.value?.querySelectorAll('.agent-inline-chip') ?? []).find(
      (node) => {
        const item = chipReferences.get(node)
        return item?.type === type && item.id === id
      },
    )
    if (chip) {
      removeChip(chip)
    }
  }

  const deletePreviousChip = (): boolean => {
    const range = currentRange()
    if (!range?.collapsed) {
      return false
    }
    const node = range.startContainer
    const before =
      node instanceof Text ? node.data.slice(0, range.startOffset).replaceAll(caretMarker, '') : ''
    if (before) {
      return false
    }
    let sibling: Node | null =
      node instanceof Text ? node.previousSibling : (node.childNodes[range.startOffset - 1] ?? null)
    while (sibling instanceof Text && !sibling.data.replaceAll(caretMarker, '')) {
      sibling = sibling.previousSibling
    }
    if (sibling && chipReferences.has(sibling)) {
      removeChip(sibling)
      return true
    }
    return false
  }

  const promptQuote = inject(boardPromptQuote)
  if (promptQuote) {
    watch(
      promptQuote,
      (text) => {
        if (text && !isBusy()) {
          insert([document.createTextNode(text)])
        }
        promptQuote.value = ''
      },
      { flush: 'post' },
    )
  }
  onMounted(restoreDraft)
  watch(getDraft, (draft) => {
    if (toRaw(draft) !== emittedDraft) {
      restoreDraft()
    }
  })
  return {
    editor,
    syncDraft,
    makeChip,
    insert,
    focus,
    currentRange,
    rememberSelection,
    removeChip,
    deletePreviousChip,
    removeSelectedChip,
  }
}
