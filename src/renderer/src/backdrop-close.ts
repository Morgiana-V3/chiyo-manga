import { onMounted, onUnmounted, type Ref } from 'vue'

// Chromium retargets pointer events on ::backdrop to the dialog itself.
// Check the rectangle too, so padding and scrollbars count as inside.
function outside(event: MouseEvent) {
  const dialog = event.target
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open) {
    return
  }
  const rect = dialog.getBoundingClientRect()
  if (
    event.clientX < rect.left ||
    event.clientX >= rect.right ||
    event.clientY < rect.top ||
    event.clientY >= rect.bottom
  ) {
    return dialog
  }
}

export function useBackdropClose() {
  let pressed: HTMLDialogElement | undefined
  function down(event: PointerEvent) {
    pressed = event.isPrimary && event.button === 0 ? outside(event) : undefined
  }
  function reset() {
    pressed = undefined
  }
  function click(event: MouseEvent) {
    const dialog = outside(event)
    if (dialog && dialog === pressed) {
      dialog.requestClose()
    }
    reset()
  }
  onMounted(() => {
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointercancel', reset, true)
    window.addEventListener('click', click, true)
  })
  onUnmounted(() => {
    window.removeEventListener('pointerdown', down, true)
    window.removeEventListener('pointercancel', reset, true)
    window.removeEventListener('click', click, true)
  })
}

export function useAnimatedDialog(dialog: Ref<HTMLDialogElement | undefined>, onClose: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let listeners: AbortController | undefined
  function close(afterClose = onClose) {
    const element = dialog.value
    if (!element?.open || listeners) {
      return
    }
    listeners = new AbortController()
    function finish() {
      clearTimeout(timer)
      listeners?.abort()
      listeners = undefined
      element?.close()
      element?.classList.remove('is-closing')
      afterClose()
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    element.addEventListener(
      'transitionend',
      (event) => {
        if (event.target === element && !event.pseudoElement && event.propertyName === 'opacity') {
          finish()
        }
      },
      { signal: listeners.signal },
    )
    element.classList.add('is-closing')
    const durationMs = parseFloat(getComputedStyle(element).transitionDuration) * 1000
    timer = setTimeout(finish, durationMs + 50)
  }
  onUnmounted(() => {
    clearTimeout(timer)
    listeners?.abort()
  })
  return close
}
