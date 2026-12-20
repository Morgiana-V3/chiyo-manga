<template>
  <Teleport to="body">
    <Transition
      appear
      name="dialog-popup"
      @after-leave="emit('close')"
      ><section
        v-if="isVisible"
        ref="panel"
        class="component--popover board-popover content-section"
        :class="{ 'is-compact': isCompact }"
        popover="manual"
        role="dialog"
        :aria-label="label"
        @contextmenu.stop.prevent
        @keydown.stop
      >
        <slot /></section
    ></Transition>
  </Teleport>
</template>

<script lang="ts" setup>
/** 将浮动面板放到触发控件附近，处理外部点击、焦点交接和退场。 */
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{
  x: number
  y: number
  label: string
  focusFirst?: boolean
  isCompact?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLElement>()
const isVisible = ref(true)
let observer: ResizeObserver | undefined
const close = () => {
  isVisible.value = false
}
const outside = (event: PointerEvent) => {
  if (!panel.value?.contains(event.target as Node)) {
    close()
  }
}
const escape = (event: KeyboardEvent) => {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    document.querySelector('dialog[open]') ||
    panel.value?.querySelector('[role="combobox"][aria-expanded="true"], [role="menu"]')
  )
    return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    close()
  }
}

const place = () => {
  const popup = panel.value
  if (!popup || !isVisible.value) return
  const left = Math.max(8, Math.min(props.x, innerWidth - popup.offsetWidth - 8))
  popup.style.left = left + 'px'
  const below = props.y + 8
  const isAbove = below + popup.offsetHeight > innerHeight - 8 && props.y > innerHeight / 2
  const desired = isAbove ? props.y - popup.offsetHeight - 8 : below
  popup.style.top = Math.max(8, Math.min(innerHeight - popup.offsetHeight - 8, desired)) + 'px'
  const originX = Math.max(0, Math.min(props.x - left, popup.offsetWidth))
  popup.style.transformOrigin = `${originX}px ${isAbove ? 'bottom' : 'top'}`
}

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', place)
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('keydown', escape, true)
})
onMounted(() => {
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', escape, true)
  const popup = panel.value!
  popup.showPopover()
  if (props.focusFirst) {
    popup.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true })
  }
  place()
  observer = new ResizeObserver(place)
  observer.observe(popup)
  window.addEventListener('resize', place)
})
watch(() => [props.x, props.y], place, { flush: 'post' })
</script>

<style lang="less" scoped>
:where(.component--popover) {
  &.board-popover {
    position: fixed;
    inset: auto;
    width: min(280px, calc(100vw - 16px));
    max-height: min(370px, 66vh);
    padding: 14px;
    margin: 0;
    overflow: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-raised);
    box-shadow: 0 9px 30px #0006;
    color: var(--text);

    &.is-compact {
      padding: 10px;
    }
  }
}
</style>
