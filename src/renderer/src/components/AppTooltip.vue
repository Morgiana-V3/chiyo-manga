<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const popup = ref<HTMLElement>()
const instant = ref(false)
const message = ref('')
const shortcut = ref('')
let anchor: Element | undefined
let originalTitle: string | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let lastGroup: Element | null = null
let lastShown = 0
let observer: ResizeObserver | undefined
const listeners = new AbortController()

function hide() {
  clearTimeout(timer)
  observer?.disconnect()
  if (popup.value?.matches(':popover-open')) {
    lastShown = performance.now()
    popup.value.hidePopover()
  }
}

function dismiss() {
  hide()
  if (anchor && originalTitle && anchor.getAttribute('title') === '') {
    anchor.setAttribute('title', originalTitle)
  }
  anchor = undefined
  originalTitle = null
}
function position() {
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
function enter(event: Event) {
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
    target.setAttribute('title', '')
  }
  const text = target.getAttribute('data-tooltip') || originalTitle
  if (!text || target.getAttribute('aria-expanded') === 'true') {
    return
  }
  const clipped = [target, ...target.querySelectorAll('*')].some(
    (element) => element instanceof HTMLElement && element.scrollWidth > element.clientWidth + 1,
  )
  if (target.textContent?.trim() === text && !clipped) {
    return
  }
  const group = target.closest('nav,[role="toolbar"],[role="group"],header') ?? target.parentElement
  const delay = group === lastGroup && lastShown && performance.now() - lastShown < 300 ? 0 : 360
  timer = setTimeout(async () => {
    if (anchor !== target || !target.isConnected) {
      return
    }
    instant.value = delay === 0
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
function leave(event: PointerEvent | FocusEvent) {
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
      if (event.key === 'Escape') {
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
<template>
  <Teleport to="body"
    ><div
      ref="popup"
      class="app-tooltip"
      :class="{ instant }"
      popover="manual"
      role="tooltip"
    >
      {{ message }}<kbd v-if="shortcut">{{ shortcut }}</kbd>
    </div></Teleport
  >
</template>
<style scoped lang="less">
.app-tooltip {
  position: fixed;
  inset: auto;
  max-width: min(290px, calc(100vw - 16px));
  padding: 5px 9px;
  margin: 0;
  color: var(--text);
  background: var(--surface-raised);
  border: 1px solid var(--line);
  border-radius: 6px;
  box-shadow: 0 4px 16px #0005;
  font-size: 12px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  pointer-events: none;
}

.app-tooltip:popover-open:not(.instant) {
  animation: tip-in var(--motion-instant) var(--ease-out);
}

.app-tooltip kbd {
  margin-left: 7px;
  padding: 1px 4px;
  color: var(--text-muted);
  border: 1px solid var(--line);
  border-radius: 4px;
  font: inherit;
}

@keyframes tip-in {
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
