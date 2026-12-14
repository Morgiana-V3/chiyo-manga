import { nextTick, watch, type Ref } from 'vue'

// A resized dialog or an inline warning can shorten the list without changing
// its selection. Keep the current row in view without scrolling the outer page.
export function useCurrentRow(list: Ref<HTMLElement | undefined>) {
  function reveal() {
    const container = list.value
    const row = container?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!container || !row || !container.clientHeight) return
    const { top, bottom } = container.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (bounds.top < top || bounds.height > container.clientHeight)
      container.scrollTop += bounds.top - top
    else if (bounds.bottom > bottom) container.scrollTop += bounds.bottom - bottom
  }
  watch(
    list,
    (container, _, cleanup) => {
      if (!container) return
      const observer = new ResizeObserver(reveal)
      observer.observe(container)
      cleanup(() => observer.disconnect())
    },
    { flush: 'post' },
  )
  return () => void nextTick(reveal)
}
