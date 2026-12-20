/** 按触发位置、对话框层级和列表实际高度定位选项，跟随滚动与外部点击收起。 */
import { nextTick, shallowRef, watch, type Ref } from 'vue'

// 选项浮层放进当前模态层并避开表单滚动区。先测量换行后的实际高度再决定展开方向。
/**
 * 管理选项弹层相对锚点的位置和可见范围。
 * @example useOptionPopup(anchor, list, opened)
 */
export const useOptionPopup = (
  anchor: Ref<HTMLElement | undefined>,
  list: Ref<HTMLElement | undefined>,
  opened: Ref<boolean>,
) => {
  const portal = shallowRef<HTMLElement | string>('body')
  const style = shallowRef<Record<string, string>>({})
  const close = () => {
    opened.value = false
  }

  const position = () => {
    const trigger = anchor.value
    const popup = list.value
    if (!opened.value || !trigger || !popup) return
    const rect = trigger.getBoundingClientRect()
    const above = Math.max(0, rect.top - 12)
    const below = Math.max(0, innerHeight - rect.bottom - 12)
    const minWidth = Math.min(innerWidth - 16, Math.max(rect.width, 158))
    const maxWidth = Math.min(innerWidth - 16, Math.max(rect.width, 368))
    popup.style.minWidth = minWidth + 'px'
    popup.style.maxWidth = maxWidth + 'px'
    const desired = Math.min(284, popup.scrollHeight + 2)
    const isFlipped = desired > below && above > below
    const height = Math.min(desired, isFlipped ? above : below)
    style.value = {
      minWidth: minWidth + 'px',
      maxWidth: maxWidth + 'px',
      maxHeight: height + 'px',
      left: Math.max(8, Math.min(rect.left, innerWidth - popup.offsetWidth - 8)) + 'px',
      top: (isFlipped ? rect.top - height - 4 : rect.bottom + 4) + 'px',
      transformOrigin: isFlipped ? 'bottom left' : 'top left',
    }
  }
  const outside = (event: Event) => {
    const target = event.target
    if (target instanceof Node && (anchor.value?.contains(target) || list.value?.contains(target)))
      return
    close()
  }
  watch(
    opened,
    (value, previous, cleanup) => {
      if (!value) return
      portal.value =
        anchor.value?.closest<HTMLElement>('dialog[open], [popover]:popover-open') ?? 'body'
      const controller = new AbortController()
      const options = { capture: true, signal: controller.signal }
      window.addEventListener('pointerdown', outside, options)
      window.addEventListener('scroll', outside, options)
      window.addEventListener('resize', close, options)
      window.addEventListener('blur', close, options)
      cleanup(() => controller.abort())
    },
    { flush: 'sync' },
  )
  watch(
    list,
    (element, previous, cleanup) => {
      if (!element) return
      position()
      const observer = new ResizeObserver(position)
      observer.observe(element)
      if (anchor.value) {
        observer.observe(anchor.value)
      }
      cleanup(() => observer.disconnect())
    },
    { flush: 'post' },
  )
  const reveal = (index: number) => {
    void nextTick(() => {
      const popup = list.value
      if (!popup || !opened.value) return
      position()
      const current = popup.querySelectorAll<HTMLElement>('[role=option]')[index]
      if (!current) return
      const top = current.offsetTop - 4
      const bottom = current.offsetTop + current.offsetHeight + 4
      if (top < popup.scrollTop) {
        popup.scrollTop = top
      } else if (bottom > popup.scrollTop + popup.clientHeight) {
        popup.scrollTop = bottom - popup.clientHeight
      }
    })
  }
  return { portal, style, close, reveal, position }
}
