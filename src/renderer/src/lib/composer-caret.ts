/** 根据当前选区的实际位置绘制平滑光标，兼顾输入法、滚动和减少动效偏好。 */
import { onMounted, onUnmounted, type Ref } from 'vue'

// 直接测量选区，避免为定位光标而向作者的草稿插入标记节点。
const caretPoint = (field: HTMLElement, range: Range, lineHeight: number) => {
  const rect = range.getBoundingClientRect()
  if (rect.height) return { x: rect.left, y: rect.top + rect.height / 2 }

  // 在只读引用两侧、空段落和空输入框首行，Chromium 可能返回空的光标矩形。
  const parent = range.startContainer
  if (parent instanceof Text && range.startOffset < parent.length) {
    // 保留换行时，空行可能是独立的换行文本节点。即使插入点没有矩形，字符本身仍有行框。
    const probe = range.cloneRange()
    probe.setEnd(parent, range.startOffset + 1)
    const character = probe.getClientRects()[0]
    if (character?.height) return { x: character.left, y: character.top + character.height / 2 }
  }
  const previous = parent.childNodes[range.startOffset - 1]
  const next = parent.childNodes[range.startOffset]
  for (const node of previous?.nodeName === 'BR' ? [next, previous] : [previous, next]) {
    if (node instanceof Text && node.length) {
      const edge = document.createRange()
      edge.setStart(node, node === previous ? node.length : 0)
      edge.collapse(true)
      const box = edge.getBoundingClientRect()
      if (box.height) return { x: box.left, y: box.top + box.height / 2 }
    }
    if (node instanceof HTMLElement && node.matches('.agent-inline-chip, br')) {
      const box = node.getBoundingClientRect()
      if (box.height)
        return { x: node === previous ? box.right : box.left, y: box.top + box.height / 2 }
    }
  }
  const block = parent instanceof HTMLElement ? parent : parent.parentElement
  if (!block || (block !== field && block.tagName !== 'DIV')) return
  const box = block.getBoundingClientRect()
  const style = getComputedStyle(block)
  return {
    x: box.left + block.clientLeft + parseFloat(style.paddingLeft) - block.scrollLeft,
    y: box.top + block.clientTop + parseFloat(style.paddingTop) + lineHeight / 2 - block.scrollTop,
  }
}

/**
 * 让自绘光标跟随输入位置和滚动，并在卸载时解除监听。
 * @example useComposerCaret(editor, element)
 */
export const useComposerCaret = (
  editor: Ref<HTMLElement | undefined>,
  element: Ref<HTMLElement | undefined>,
) => {
  let cleanup: (() => void) | undefined
  onMounted(() => {
    const field = editor.value
    const caret = element.value
    const host = field?.parentElement
    if (!field || !caret || !host) return
    let frame = 0
    let idle = 0
    let previous: { x: number; y: number } | undefined
    let isComposing = false
    const motion = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)')
    const hide = () => {
      cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(idle)
      previous = undefined
      caret.hidden = true
      field.removeAttribute('data-custom-caret')
    }
    const update = () => {
      frame = 0
      const selection = window.getSelection()
      if (
        motion.matches ||
        isComposing ||
        document.activeElement !== field ||
        !field.isContentEditable ||
        !selection?.isCollapsed ||
        !selection.rangeCount ||
        !field.contains(selection.anchorNode) ||
        !field.clientHeight
      )
        return hide()
      const style = getComputedStyle(field)
      const fontSize = parseFloat(style.fontSize)
      const pixel = window.devicePixelRatio || 1
      const snap = (v: number) => Math.round(v * pixel) / pixel
      const point = caretPoint(field, selection.getRangeAt(0), parseFloat(style.lineHeight))
      const box = host.getBoundingClientRect()
      if (
        !point ||
        point.y < box.top ||
        point.y > box.bottom ||
        point.x < box.left ||
        point.x > box.right
      )
        return hide()
      const width = snap(1.5)
      const height = snap(fontSize * 1.28)
      // 首个插入点放在内边距处，避免盖住首字。
      const isAtStart = point.x <= box.left + field.clientLeft + parseFloat(style.paddingLeft) + 0.5
      const x = Math.max(
        0,
        Math.min(box.width - width, snap(point.x - (isAtStart ? width : width / 2)) - box.left),
      )
      const y = snap(point.y + fontSize * 0.07 - height / 2) - box.top
      if (previous?.x === x && previous.y === y) return
      const glide = previous && Math.abs(previous.y - y) < 1 && Math.abs(previous.x - x) < 100
      caret.classList.toggle('glide', !!glide)
      caret.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
      caret.style.width = width + 'px'
      caret.style.height = height + 'px'
      caret.hidden = false
      field.setAttribute('data-custom-caret', '')
      previous = { x, y }
      clearTimeout(idle)
      caret.classList.remove('idle')
      idle = window.setTimeout(() => caret.classList.add('idle'), 460)
    }
    const schedule = () => {
      if (!frame && document.activeElement === field) {
        frame = requestAnimationFrame(update)
      }
    }
    const jump = () => {
      previous = undefined
      schedule()
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    const resize = new ResizeObserver(jump)
    resize.observe(field)
    const changes = new MutationObserver(schedule)
    changes.observe(field, { subtree: true, childList: true, attributeFilter: ['contenteditable'] })
    document.addEventListener('selectionchange', schedule, options)
    field.addEventListener(
      'compositionstart',
      () => {
        isComposing = true
        hide()
      },
      options,
    )
    field.addEventListener(
      'compositionend',
      () => {
        isComposing = false
        schedule()
      },
      options,
    )
    field.addEventListener('input', schedule, options)
    field.addEventListener('focus', schedule, options)
    field.addEventListener('scroll', jump, options)
    field.addEventListener('blur', hide, options)
    window.addEventListener('blur', hide, options)
    window.addEventListener('focus', schedule, options)
    motion.addEventListener('change', jump, options)
    schedule()
    cleanup = () => {
      hide()
      events.abort()
      changes.disconnect()
      resize.disconnect()
    }
  })
  onUnmounted(() => cleanup?.())
}
