import { computed, onMounted, onUnmounted, ref } from 'vue'

type Side = 'left' | 'right'
type DockVisibility = (side: Side) => boolean

export function useSidebarLayout(isOpen?: DockVisibility) {
  const windowWidth = ref(innerWidth)
  const defaults = isOpen ? { left: 280, right: 384 } : { left: 244, right: 284 }
  const preferred = ref({ ...defaults })
  const minimum = isOpen ? { left: 240, right: 300 } : { left: 190, right: 230 }
  const maximum = computed(() =>
    isOpen
      ? {
          left: Math.min(460, Math.floor(windowWidth.value * 0.36)),
          right: Math.min(560, Math.floor(windowWidth.value * 0.44)),
        }
      : { left: 420, right: 480 },
  )
  function clamp(side: Side, desired: number, available: number) {
    return Math.max(0, Math.min(available, maximum.value[side], Math.max(minimum[side], desired)))
  }
  const widths = computed(() => {
    const available = windowWidth.value - (isOpen ? 360 : 470)
    // A floating conversation must never resize the left dock (or the stage),
    // including at high display zoom where the effective viewport is narrower.
    const left = clamp('left', preferred.value.left, available - minimum.right)
    return {
      left,
      right: clamp(
        'right',
        preferred.value.right,
        available - (!isOpen || isOpen('left') ? left : 0),
      ),
    }
  })
  const left = computed(() => widths.value.left)
  const right = computed(() => widths.value.right)
  const resizing = ref(false)
  let drag:
    | { side: 'left' | 'right'; x: number; width: number; element: HTMLElement; id: number }
    | undefined
  function constrain(side: 'left' | 'right', width: number): void {
    const other = side === 'left' ? right.value : left.value
    const otherSide = side === 'left' ? 'right' : 'left'
    const remaining =
      windowWidth.value - (isOpen ? 360 : 470) - (!isOpen || isOpen(otherSide) ? other : 0)
    preferred.value[side] = clamp(side, Math.round(width), remaining)
  }
  function storageKey(side: Side) {
    return 'chiyo.workspace.' + side + 'DockWidth'
  }
  function save(): void {
    try {
      if (isOpen) {
        for (const side of ['left', 'right'] as const) {
          localStorage.setItem(storageKey(side), String(preferred.value[side]))
        }
      } else {
        localStorage.setItem('chiyo.sidebar-widths', JSON.stringify([left.value, right.value]))
      }
    } catch {
      // Layout preferences are optional.
    }
  }
  function resizeWindow() {
    windowWidth.value = innerWidth
  }
  function start(event: PointerEvent, side: 'left' | 'right'): void {
    if (event.button !== 0 || drag) {
      return
    }
    event.preventDefault()
    const element = event.currentTarget as HTMLElement
    drag = {
      side,
      x: event.clientX,
      width: side === 'left' ? left.value : right.value,
      element,
      id: event.pointerId,
    }
    element.setPointerCapture(event.pointerId)
    resizing.value = true
  }
  function move(event: PointerEvent): void {
    if (!drag || drag.id !== event.pointerId) {
      return
    }
    constrain(drag.side, drag.width + (event.clientX - drag.x) * (drag.side === 'left' ? 1 : -1))
  }
  function end(): void {
    if (!drag) {
      return
    }
    const previous = drag
    drag = undefined
    resizing.value = false
    if (previous.element.hasPointerCapture(previous.id)) {
      previous.element.releasePointerCapture(previous.id)
    }
    save()
  }
  function reset(side: 'left' | 'right'): void {
    constrain(side, defaults[side])
    save()
  }
  function key(event: KeyboardEvent, side: 'left' | 'right'): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) {
      return
    }
    event.preventDefault()
    if (event.key === 'Home') {
      reset(side)
      return
    }
    const delta = (event.key === 'ArrowRight' ? 16 : -16) * (side === 'left' ? 1 : -1)
    constrain(side, (side === 'left' ? left.value : right.value) + delta)
    save()
  }
  onMounted(() => {
    try {
      if (isOpen) {
        for (const side of ['left', 'right'] as const) {
          const saved = Number(localStorage.getItem(storageKey(side)))
          if (Number.isFinite(saved) && saved > 0) {
            preferred.value[side] = saved
          }
        }
      } else {
        const saved: unknown = JSON.parse(localStorage.getItem('chiyo.sidebar-widths') ?? 'null')
        if (Array.isArray(saved) && saved.length === 2 && saved.every(Number.isFinite)) {
          preferred.value = { left: saved[0], right: saved[1] }
        }
      }
    } catch {
      /* Ignore invalid layout preferences. */
    }
    resizeWindow()
    window.addEventListener('resize', resizeWindow)
    window.addEventListener('blur', end)
  })
  onUnmounted(() => {
    window.removeEventListener('resize', resizeWindow)
    window.removeEventListener('blur', end)
  })
  return {
    windowWidth,
    left,
    right,
    resizing,
    start,
    move,
    end,
    reset,
    key,
    style: computed(() => ({
      '--sidebar-left': `${left.value}px`,
      '--sidebar-right': `${right.value}px`,
    })),
  }
}
