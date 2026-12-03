<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
const props = defineProps<{ x: number; y: number; label: string; focusFirst?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const panel = ref<HTMLElement>()
const visible = ref(true)
function close() {
  visible.value = false
}
function outside(event: PointerEvent) {
  if (!panel.value?.contains(event.target as Node)) {
    close()
  }
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    close()
  }
}
onUnmounted(() => {
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('keydown', escape, true)
})
onMounted(() => {
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', escape, true)
  const popup = panel.value!
  popup.showPopover()
  if (props.focusFirst)
    popup.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true })
  const left = Math.max(8, Math.min(props.x, innerWidth - popup.offsetWidth - 8))
  popup.style.left = left + 'px'
  const below = props.y + 8
  const above = below + popup.offsetHeight > innerHeight - 8
  popup.style.top = Math.max(8, above ? props.y - popup.offsetHeight - 8 : below) + 'px'
  const originX = Math.max(0, Math.min(props.x - left, popup.offsetWidth))
  popup.style.transformOrigin = `${originX}px ${above ? 'bottom' : 'top'}`
})
</script>
<template>
  <Teleport to="body">
    <Transition
      appear
      name="dialog-popup"
      @after-leave="emit('close')"
      ><section
        v-if="visible"
        ref="panel"
        class="board-popover"
        popover="manual"
        :aria-label="label"
        @contextmenu.stop.prevent
        @keydown.stop
      >
        <slot /></section
    ></Transition>
  </Teleport>
</template>
<style scoped lang="less">
.board-popover {
  position: fixed;
  inset: auto;
  width: min(280px, calc(100vw - 16px));
  max-height: min(370px, 66vh);
  padding: 14px;
  margin: 0;
  overflow: auto;
  color: var(--text);
  background: var(--surface-raised);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 9px 30px #0006;
}
</style>
