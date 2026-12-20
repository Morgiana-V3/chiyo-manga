/** 根据视口和侧栏最小宽度计算可用空间，管理尺寸偏好、键盘调整和拖动取消。 */
import { computed, onMounted, onUnmounted, ref } from 'vue'

type Side = 'left' | 'right'
type DockVisibility = (side: Side) => boolean

/**
 * 根据窗口宽度管理侧栏尺寸、拖动和窄屏覆盖状态。
 * @example useSidebarLayout(isOpen)
 */
export const useSidebarLayout = (isOpen: DockVisibility) => {
  const windowWidth = ref(innerWidth)
  const defaults = { left: 280, right: 384 }
  const preferred = ref({ ...defaults })
  const minimum = { left: 240, right: 300 }
  const preferredLimit = { left: 460, right: 560 }
  const gutterPx = 12
  const stageMinPx = 360 + 2 * gutterPx
  // 两个面板放不下时只打开一侧。连一个面板都放不下时让它临时覆盖画布，保留桌面偏好。
  const isCompact = computed(() => windowWidth.value < stageMinPx + minimum.left + minimum.right)
  const isOverlay = computed(() => windowWidth.value < stageMinPx + minimum.right)
  const maximum = computed(() => ({
    left: Math.min(
      preferredLimit.left,
      Math.max(minimum.left, Math.floor(windowWidth.value * 0.36)),
    ),
    right: Math.min(
      preferredLimit.right,
      Math.max(minimum.right, Math.floor(windowWidth.value * 0.44)),
    ),
  }))
  const clamp = (side: Side, desired: number, available: number) => {
    return Math.max(0, Math.min(available, maximum.value[side], Math.max(minimum[side], desired)))
  }
  const widths = computed(() => {
    if (isOverlay.value) {
      return {
        // 保留可点击的画布边缘，便于在窄窗口直接返回画布。
        left: Math.min(
          Math.max(0, windowWidth.value - 44),
          Math.max(minimum.left, preferred.value.left),
        ),
        right: Math.min(
          Math.max(0, windowWidth.value - 2 * gutterPx),
          Math.max(minimum.right, preferred.value.right),
        ),
      }
    }
    const available = windowWidth.value - stageMinPx
    const left = clamp(
      'left',
      preferred.value.left,
      available - (isCompact.value ? 0 : minimum.right),
    )
    return {
      left,
      right: clamp(
        'right',
        preferred.value.right,
        available - (!isCompact.value && isOpen('left') ? left : 0),
      ),
    }
  })
  const left = computed(() => widths.value.left)
  const right = computed(() => widths.value.right)
  const isResizing = ref(false)
  let drag:
    | {
        side: 'left' | 'right'
        x: number
        width: number
        original: number
        element: HTMLElement
        id: number
      }
    | undefined
  const maxWidth = (side: Side) => {
    if (isOverlay.value) return widths.value[side]
    const other = side === 'left' ? right.value : left.value
    const otherSide = side === 'left' ? 'right' : 'left'
    const remaining =
      windowWidth.value - stageMinPx - (!isCompact.value && isOpen(otherSide) ? other : 0)
    const budget =
      side === 'left' && !isCompact.value
        ? Math.min(remaining, windowWidth.value - stageMinPx - minimum.right)
        : remaining
    return Math.max(0, Math.min(maximum.value[side], budget))
  }
  const constrain = (side: Side, width: number) => {
    preferred.value[side] = clamp(side, Math.round(width), maxWidth(side))
  }
  const storageKey = (side: Side) => {
    return 'chiyo.workspace.' + side + 'DockWidth'
  }
  const save = (): void => {
    try {
      for (const side of ['left', 'right'] as const) {
        localStorage.setItem(storageKey(side), String(preferred.value[side]))
      }
    } catch {
      // 只影响窗口布局偏好，禁用本地存储时沿用本次设置。
    }
  }
  const resizeWindow = () => {
    if (drag) {
      cancel()
    }
    windowWidth.value = innerWidth
  }
  const start = (event: PointerEvent, side: 'left' | 'right'): void => {
    if (isOverlay.value || !event.isPrimary || event.button !== 0 || drag) {
      return
    }
    event.preventDefault()
    const element = event.currentTarget as HTMLElement
    drag = {
      side,
      x: event.clientX,
      original: preferred.value[side],
      width: side === 'left' ? left.value : right.value,
      element,
      id: event.pointerId,
    }
    element.setPointerCapture(event.pointerId)
    isResizing.value = true
  }
  const move = (event: PointerEvent): void => {
    if (!drag || drag.id !== event.pointerId) {
      return
    }
    constrain(drag.side, drag.width + (event.clientX - drag.x) * (drag.side === 'left' ? 1 : -1))
  }
  const cancel = (event?: KeyboardEvent) => {
    if (!drag || (event && event.key !== 'Escape')) return
    event?.preventDefault()
    event?.stopImmediatePropagation()
    preferred.value[drag.side] = drag.original
    end()
  }
  const end = (): void => {
    if (!drag) {
      return
    }
    const previous = drag
    drag = undefined
    isResizing.value = false
    if (previous.element.hasPointerCapture(previous.id)) {
      previous.element.releasePointerCapture(previous.id)
    }
    save()
  }
  const reset = (side: 'left' | 'right'): void => {
    constrain(side, defaults[side])
    save()
  }
  const key = (event: KeyboardEvent, side: 'left' | 'right'): void => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'End') {
      constrain(side, maxWidth(side))
      save()
      return
    }
    if (event.key === 'Home') {
      reset(side)
      return
    }
    const delta =
      (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 1 : 16) * (side === 'left' ? 1 : -1)
    constrain(side, (side === 'left' ? left.value : right.value) + delta)
    save()
  }
  onMounted(() => {
    try {
      for (const side of ['left', 'right'] as const) {
        const saved = Number(localStorage.getItem(storageKey(side)))
        if (Number.isFinite(saved) && saved >= minimum[side]) {
          preferred.value[side] = Math.min(saved, preferredLimit[side])
        }
      }
    } catch {
      // 首次启动或本地偏好不可读时保留默认宽度。
    }
    resizeWindow()
    window.addEventListener('resize', resizeWindow)
    window.addEventListener('blur', end)
    window.addEventListener('keydown', cancel, true)
  })
  onUnmounted(() => {
    window.removeEventListener('resize', resizeWindow)
    window.removeEventListener('blur', end)
    window.removeEventListener('keydown', cancel, true)
  })
  return {
    windowWidth,
    isCompact,
    isOverlay,
    gutterPx,
    minimum,
    maxWidth,
    cancel,
    left,
    right,
    isResizing,
    start,
    move,
    end,
    reset,
    key,
  }
}
