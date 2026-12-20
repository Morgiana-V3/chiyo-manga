/** 列表缩短或选中行变化时，只在列表内部滚动使当前行可见。 */
import { nextTick, watch, type Ref } from 'vue'

// 弹窗缩放或出现提示时，选中行可能被挤出列表。只滚动列表，避免整页跳动。
/**
 * 返回定位当前行的方法，在界面更新后将其滚入可见区域。
 * @example useCurrentRow(list, selector)
 */
export const useCurrentRow = (
  list: Ref<HTMLElement | undefined>,
  selector = '[aria-current="true"]',
) => {
  const reveal = () => {
    const container = list.value
    const row = container?.querySelector<HTMLElement>(selector)
    if (!container || !row || !container.clientHeight) return
    const { top, bottom } = container.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (bounds.top < top || bounds.height > container.clientHeight) {
      container.scrollTop += bounds.top - top
    } else if (bounds.bottom > bottom) {
      container.scrollTop += bounds.bottom - bottom
    }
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
