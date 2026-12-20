/** 管理弹窗背景点击、取消和退场，在动画结束后统一关闭并释放监听。 */
import { toValue, type MaybeRefOrGetter, onMounted, onUnmounted, type Ref } from 'vue'

// Chromium 会把遮罩上的指针事件交给弹窗。用外框判断，避免点中内边距或滚动条时误关。
const outside = (event: MouseEvent) => {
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

/**
 * 区分真正点击遮罩与从对话框内部拖到遮罩的操作。
 * @example useBackdropClose()
 */
export const useBackdropClose = () => {
  let pressed: HTMLDialogElement | undefined
  const down = (event: PointerEvent) => {
    pressed = event.isPrimary && event.button === 0 ? outside(event) : undefined
  }
  const reset = () => {
    pressed = undefined
  }
  const click = (event: MouseEvent) => {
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

/**
 * 协调原生对话框的开关、退出动画和关闭回调。
 * @example useAnimatedDialog(dialog, onClose)
 */
export const useAnimatedDialog = (
  dialog: Ref<HTMLDialogElement | undefined>,
  onClose: () => void,
) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let listeners: AbortController | undefined
  const close = (afterClose = onClose) => {
    const element = dialog.value
    if (!element?.open || listeners) {
      return
    }
    listeners = new AbortController()
    const finish = () => {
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

/**
 * 创建用户取消操作的处理函数，忙碌时保留窗口，业务完成后仍可主动关闭。
 * @example createCancelHandler(isBusy, onDismiss)
 */
export const createCancelHandler =
  (isBusy: MaybeRefOrGetter<boolean>, onDismiss: () => void) => () => {
    if (toValue(isBusy)) return
    onDismiss()
  }
