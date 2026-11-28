<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { contextMenu, type MenuItem } from '../context-menu'
const menu = ref<HTMLElement>()
const keyboardItem = ref<string>()
const position = ref({ left: '0px', top: '0px' })
let previousFocus: HTMLElement | null = null
let pointerOpened = false
function close(restore = false): void {
  contextMenu.value = undefined
  if (restore) {
    previousFocus?.focus({ preventScroll: true })
  }
}
watch(contextMenu, async (value) => {
  if (!value) {
    return
  }
  keyboardItem.value = undefined
  const usePointerFocus = pointerOpened
  previousFocus = document.activeElement as HTMLElement
  position.value = { left: `${value.x}px`, top: `${value.y}px` }
  await nextTick()
  if (contextMenu.value !== value) {
    return
  }
  const bounds = menu.value?.getBoundingClientRect()
  if (!bounds) {
    return
  }
  position.value = {
    left: `${Math.max(8, Math.min(value.x, innerWidth - bounds.width - 8))}px`,
    top: `${Math.max(44, Math.min(value.y, innerHeight - bounds.height - 8))}px`,
  }
  if (usePointerFocus) {
    menu.value?.focus({ preventScroll: true })
  } else {
    moveFocus(menu.value?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? undefined)
  }
})
function recordInput(event: MouseEvent): void {
  pointerOpened = event.button === 2 || (event instanceof PointerEvent && !!event.pointerType)
}
function outside(event: PointerEvent): void {
  if (!menu.value?.contains(event.target as Node)) {
    close()
  }
}
function moveFocus(button?: HTMLButtonElement): void {
  keyboardItem.value = button?.title
  button?.focus({ preventScroll: true })
}
function keys(event: KeyboardEvent): void {
  if (!contextMenu.value) {
    return
  }
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault()
    event.stopImmediatePropagation()
    close(true)
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
  const buttons = [
    ...(menu.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
  ]
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (!buttons.length) {
    return
  }
  const step = event.key === 'ArrowUp' ? -1 : 1
  let next = (current + step + buttons.length) % buttons.length
  if (event.key === 'Home' || (current === -1 && step === 1)) {
    next = 0
  } else if (event.key === 'End' || current === -1) {
    next = buttons.length - 1
  }
  moveFocus(buttons[next])
}
function choose(item: MenuItem): void {
  close(true)
  item.run()
}
function dismiss(): void {
  close()
}
onMounted(() => {
  window.addEventListener('contextmenu', recordInput, true)
  window.addEventListener('pointerdown', outside)
  window.addEventListener('keydown', keys, true)
  window.addEventListener('blur', dismiss)
  window.addEventListener('resize', dismiss)
})
onUnmounted(() => {
  window.removeEventListener('contextmenu', recordInput, true)
  window.removeEventListener('pointerdown', outside)
  window.removeEventListener('keydown', keys, true)
  window.removeEventListener('blur', dismiss)
  window.removeEventListener('resize', dismiss)
})
</script>
<template>
  <Teleport to="body">
    <Transition name="context-popup">
      <div
        v-if="contextMenu"
        ref="menu"
        class="context-menu menu-popup"
        role="menu"
        tabindex="-1"
        aria-label="右键菜单"
        :style="position"
        @contextmenu.prevent
      >
        <button
          v-for="item in contextMenu.items"
          :key="item.label"
          type="button"
          role="menuitem"
          tabindex="-1"
          :disabled="item.disabled"
          :class="{
            danger: item.danger,
            'has-divider': item.dividerBefore,
            'is-current': item.label === keyboardItem,
          }"
          :title="item.label"
          @click="choose(item)"
        >
          <component
            :is="item.icon"
            v-if="item.icon"
            :size="15"
            aria-hidden="true"
          />
          <span>{{ item.label }}</span>
          <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="less">
.context-popup-enter-active,
.context-popup-leave-active {
  transition:
    opacity var(--motion-fast) var(--ease-out),
    transform var(--motion-panel) var(--ease-out);
}

.context-popup-enter-from,
.context-popup-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

.context-popup-leave-active {
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .context-popup-enter-active,
  .context-popup-leave-active {
    transition: none;
  }
}
</style>
