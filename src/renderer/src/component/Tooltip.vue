<template>
  <Teleport to="body"
    ><div
      ref="popup"
      class="component--tooltip app-tooltip"
      :class="{ 'is-instant': isInstant }"
      popover="manual"
      role="tooltip"
    >
      {{ message
      }}<kbd
        v-if="shortcut"
        class="shortcut-key"
        >{{ shortcut }}</kbd
      >
    </div></Teleport
  >
</template>

<script lang="ts" setup>
/** 显示当前悬停或聚焦控件的说明和快捷键，在控件离开后撤下提示。 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const popup = ref<HTMLElement>()
const isInstant = ref(false)
const message = ref('')
const shortcut = ref('')
let anchor: Element | undefined
let originalTitle: string | null = null
let isLentName = false
let timer: ReturnType<typeof setTimeout> | undefined
let lastGroup: Element | null = null
let lastShown = 0
let observer: ResizeObserver | undefined
const listeners = new AbortController()

const hide = () => {
  clearTimeout(timer)
  observer?.disconnect()
  if (popup.value?.matches(':popover-open')) {
    lastShown = performance.now()
    popup.value.hidePopover()
  }
}

const dismiss = () => {
  hide()
  if (anchor && originalTitle && anchor.getAttribute('title') === '') {
    anchor.setAttribute('title', originalTitle)
  }
  if (anchor && isLentName && anchor.getAttribute('aria-label') === originalTitle) {
    anchor.removeAttribute('aria-label')
  }
  isLentName = false
  anchor = undefined
  originalTitle = null
}
const position = () => {
  if (!anchor?.getClientRects().length || !popup.value) {
    dismiss()
    return
  }
  const rect = anchor.getBoundingClientRect()
  const width = popup.value.offsetWidth
  const height = popup.value.offsetHeight
  const left = Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2)
  const below = rect.bottom + 7
  const top = below + height < innerHeight - 8 ? below : rect.top - height - 7
  popup.value.style.left = Math.max(8, left) + 'px'
  popup.value.style.top = Math.max(8, top) + 'px'
}
const enter = (event: Event) => {
  if (event instanceof PointerEvent && (event.buttons || event.pointerType === 'touch')) {
    return
  }
  const target =
    event.target instanceof Element ? event.target.closest('[data-tooltip], [title]') : null
  if (!target || target === anchor) {
    return
  }
  dismiss()
  anchor = target
  originalTitle = target.getAttribute('title')
  if (originalTitle) {
    if (
      !target.hasAttribute('aria-label') &&
      !target.hasAttribute('aria-labelledby') &&
      !target.textContent?.trim() &&
      target.matches('button, a, [role="button"]')
    ) {
      isLentName = true
      target.setAttribute('aria-label', originalTitle)
    }
    target.setAttribute('title', '')
  }
  const text = target.getAttribute('data-tooltip') || originalTitle
  if (!text || target.getAttribute('aria-expanded') === 'true') {
    return
  }
  const isShortcutRequired = target.hasAttribute('data-shortcut')
  const isClipped =
    !isShortcutRequired &&
    target.textContent?.trim() === text &&
    [target, ...target.querySelectorAll('*')].some(
      (element) => element instanceof HTMLElement && element.scrollWidth > element.clientWidth + 1,
    )
  if (!isShortcutRequired && target.textContent?.trim() === text && !isClipped) {
    return
  }
  const group = target.closest('nav,[role="toolbar"],[role="group"],header') ?? target.parentElement
  const delay = group === lastGroup && lastShown && performance.now() - lastShown < 300 ? 0 : 360
  timer = setTimeout(async () => {
    if (
      anchor !== target ||
      !target.isConnected ||
      target.getAttribute('aria-expanded') === 'true'
    ) {
      return
    }
    isInstant.value = delay === 0
    message.value = text
    shortcut.value = target.getAttribute('data-shortcut') ?? ''
    await nextTick()
    if (anchor === target && popup.value) {
      lastGroup = group
      popup.value.showPopover()
      position()
      observer?.observe(target)
    }
  }, delay)
}
const leave = (event: PointerEvent | FocusEvent) => {
  if (!(event.relatedTarget instanceof Node && anchor?.contains(event.relatedTarget))) {
    dismiss()
  }
}
onMounted(() => {
  observer = new ResizeObserver(position)
  const options = { capture: true, signal: listeners.signal }
  document.addEventListener('pointerover', enter, options)
  document.addEventListener('focusin', enter, options)
  document.addEventListener('pointerout', leave, options)
  document.addEventListener('focusout', leave, options)
  document.addEventListener('pointerdown', hide, options)
  document.addEventListener('click', hide, options)
  document.addEventListener('scroll', hide, options)
  window.addEventListener('blur', dismiss, options)
  window.addEventListener('resize', dismiss, options)
  window.addEventListener(
    'keydown',
    (event) => {
      if (!['Shift', 'Control', 'Meta', 'Alt'].includes(event.key)) {
        hide()
      }
    },
    options,
  )
})
onBeforeUnmount(() => {
  listeners.abort()
  dismiss()
})
</script>

<style lang="less" scoped>
:where(.component--tooltip) {
  &.app-tooltip {
    position: fixed;
    inset: auto;
    max-width: min(340px, calc(100vw - 16px));
    max-height: min(240px, 45vh);
    padding: 5px 9px;
    margin: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface-raised);
    box-shadow: 0 4px 16px #0005;
    font-size: 12px;
    color: var(--text);
    line-height: 1.45;
    overflow-wrap: anywhere;
    pointer-events: none;
  }

  &.app-tooltip:popover-open:not(.is-instant) {
    animation: tooltip-tip-in var(--motion-instant) var(--ease-out);
  }

  &.app-tooltip .shortcut-key {
    padding: 1px 4px;
    margin-left: 7px;
    border: 1px solid var(--line);
    border-radius: 4px;
    font: inherit;
    color: var(--text-muted);
  }
}

@keyframes tooltip-tip-in {
  from {
    opacity: 0;
    translate: 0 2px;
  }

  to {
    opacity: 1;
    translate: 0 0;
  }
}
</style>
