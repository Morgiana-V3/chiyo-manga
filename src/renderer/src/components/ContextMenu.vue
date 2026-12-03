<script setup lang="ts">
import { ref, shallowRef, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { contextMenu, type MenuItem } from '../context-menu'
const menu = ref<HTMLElement>()
const submenu = ref<HTMLElement>()
const parentItem = shallowRef<MenuItem>()
const subPosition = ref({ left: '0px', top: '0px', transformOrigin: 'top left' })
let anchor: HTMLButtonElement | undefined
let hoverTimer: ReturnType<typeof setTimeout> | undefined
function clearHover() {
  clearTimeout(hoverTimer)
}
function collapse() {
  clearHover()
  parentItem.value = undefined
}
async function expand(item: MenuItem, button: HTMLButtonElement, focus = false) {
  clearHover()
  anchor = button
  parentItem.value = item.children?.length && !item.disabled ? item : undefined
  if (!parentItem.value) {
    return
  }
  await nextTick()
  const panel = submenu.value
  if (!panel || parentItem.value !== item) {
    return
  }
  const rect = button.getBoundingClientRect()
  const right = menu.value!.getBoundingClientRect().right
  const left =
    right + panel.offsetWidth + 8 <= innerWidth ? right : rect.left - panel.offsetWidth - 5
  const top = Math.max(8, Math.min(rect.top - 5, innerHeight - panel.offsetHeight - 8))
  subPosition.value = {
    left: Math.max(8, left) + 'px',
    top: top + 'px',
    transformOrigin: `${left === right ? 'left' : 'right'} ${rect.top + rect.height / 2 - top}px`,
  }
  if (focus) {
    moveFocus(panel.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? undefined)
  }
}
function hover(item: MenuItem, event: PointerEvent) {
  const button = event.currentTarget as HTMLButtonElement
  clearHover()
  hoverTimer = setTimeout(() => void expand(item, button), 80)
}
const keyboardItem = ref<string>()
const position = ref({ left: '0px', top: '0px', transformOrigin: 'top left' })
let previousFocus: HTMLElement | null = null
let pointerOpened = false
function close(restore = false): void {
  collapse()
  contextMenu.value = undefined
  if (restore) {
    previousFocus?.focus({ preventScroll: true })
  }
}
watch(contextMenu, async (value) => {
  collapse()
  if (!value) {
    return
  }
  keyboardItem.value = undefined
  const usePointerFocus = pointerOpened
  previousFocus = document.activeElement as HTMLElement
  position.value = { left: `${value.x}px`, top: `${value.y}px`, transformOrigin: 'top left' }
  await nextTick()
  if (contextMenu.value !== value) {
    return
  }
  const bounds = menu.value
  if (!bounds) {
    return
  }
  const left = Math.max(8, Math.min(value.x, innerWidth - bounds.offsetWidth - 8))
  const top = Math.max(44, Math.min(value.y, innerHeight - bounds.offsetHeight - 8))
  position.value = {
    left: left + 'px',
    top: top + 'px',
    transformOrigin: `${Math.max(0, value.x - left)}px ${Math.max(0, value.y - top)}px`,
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
  if (
    !menu.value?.contains(event.target as Node) &&
    !submenu.value?.contains(event.target as Node)
  ) {
    close()
  }
}
function moveFocus(button?: HTMLButtonElement): void {
  keyboardItem.value = button?.dataset.label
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
  const active = document.activeElement as HTMLButtonElement
  if (event.key === 'ArrowLeft' && parentItem.value) {
    event.preventDefault()
    event.stopImmediatePropagation()
    collapse()
    moveFocus(anchor)
    return
  }
  if (event.key === 'ArrowRight') {
    const item = contextMenu.value.items.find((entry) => entry.label === active.dataset.label)
    if (item?.children) {
      event.preventDefault()
      event.stopImmediatePropagation()
      void expand(item, active, true)
    }
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
  const currentMenu = submenu.value?.contains(active) ? submenu.value : menu.value
  const buttons = [
    ...(currentMenu?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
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
function choose(item: MenuItem, event: MouseEvent): void {
  if (item.children) {
    void expand(item, event.currentTarget as HTMLButtonElement, true)
    return
  }
  close(true)
  item.run?.()
}
function dismiss(): void {
  close()
}
onMounted(() => {
  window.addEventListener('contextmenu', recordInput, true)
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', keys, true)
  window.addEventListener('blur', dismiss)
  window.addEventListener('resize', dismiss)
})
onUnmounted(() => {
  clearHover()
  window.removeEventListener('contextmenu', recordInput, true)
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('keydown', keys, true)
  window.removeEventListener('blur', dismiss)
  window.removeEventListener('resize', dismiss)
})
</script>
<template>
  <Teleport to="body">
    <Transition
      v-for="level in [0, 1]"
      :key="level"
      name="context-popup"
    >
      <div
        v-if="contextMenu && (!level || parentItem)"
        :ref="
          (element) => {
            if (level) {
              submenu = element as HTMLElement
            } else {
              menu = element as HTMLElement
            }
          }
        "
        class="context-menu menu-popup"
        role="menu"
        tabindex="-1"
        :aria-label="level ? parentItem?.label : '右键菜单'"
        :style="level ? subPosition : position"
        @pointerenter="level && clearHover()"
        @scroll="!level && collapse()"
        @contextmenu.stop.prevent
      >
        <button
          v-for="item in level ? parentItem?.children : contextMenu.items"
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
          :data-label="item.label"
          :aria-haspopup="item.children ? 'menu' : undefined"
          :aria-expanded="item.children ? item === parentItem : undefined"
          @pointerenter="!level && hover(item, $event)"
          @click="choose(item, $event)"
        >
          <component
            :is="item.icon"
            v-if="item.icon"
            :size="15"
            aria-hidden="true"
          />
          <span>{{ item.label }}</span>
          <ChevronRight
            v-if="item.children"
            class="submenu-arrow"
            :size="14"
          />
          <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped lang="less">
.submenu-arrow {
  margin-left: auto;
}

.context-popup-enter-active,
.context-popup-leave-active {
  transition:
    opacity var(--motion-panel) var(--ease-out),
    transform var(--motion-panel) var(--ease-out);
}

.context-popup-enter-from,
.context-popup-leave-to {
  opacity: 0;
  transform: translateY(3px) scale(0.98);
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
