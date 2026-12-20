<template>
  <Teleport :to="portal">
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
        class="view--context-menu context-menu menu-popup"
        role="menu"
        tabindex="-1"
        :aria-label="level ? parentItem?.label : '右键菜单'"
        :style="level ? subPosition : position"
        @pointerdown="menuPointerDown"
        @pointerenter="handleMenuEnter(level)"
        @pointermove="keyboardItem = undefined"
        @scroll="handleMenuScroll(level)"
        @contextmenu.stop.prevent
      >
        <button
          v-for="(item, index) in level ? parentItem?.children : contextMenu.items"
          :key="index + '-' + item.label"
          class="control-btn"
          type="button"
          role="menuitem"
          tabindex="-1"
          :disabled="item.disabled"
          :class="{
            'is-danger': item.danger,
            'is-separated': item.dividerBefore,
            'is-current': level + '-' + index === keyboardItem,
          }"
          :data-label="item.label"
          :data-menu-key="level + '-' + index"
          :title="item.label"
          :aria-haspopup="item.children ? 'menu' : undefined"
          :aria-expanded="item.children ? item === parentItem : undefined"
          @pointerenter="handleItemEnter(level, item, $event)"
          @click="choose(item, $event)"
        >
          <component
            :is="item.icon"
            v-if="item.icon"
            :size="15"
            aria-hidden="true"
          />
          <span class="item-text">{{ item.label }}</span>
          <ChevronRight
            v-if="item.children"
            class="submenu-arrow"
            :size="14"
          />
          <kbd
            v-if="item.shortcut"
            class="shortcut-key"
            >{{ item.shortcut }}</kbd
          >
        </button>
      </div>
    </Transition>
  </Teleport>
</template>

<script lang="ts" setup>
/** 在操作位置显示命令与子菜单，按可用空间调整方向并处理键盘焦点。 */
import { ref, shallowRef, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { ChevronRight } from 'lucide-vue-next'

import { menuService, contextMenu, type MenuItem } from '@/renderer/src/store/context-menu'
import { textControl, textItems } from '@/renderer/src/service/text-edit-menu'

const menu = ref<HTMLElement>()
const portal = shallowRef<HTMLElement | string>('body')
const submenu = ref<HTMLElement>()
const parentItem = shallowRef<MenuItem>()
const subPosition = ref({ left: '0px', top: '0px', transformOrigin: 'top left' })
let anchor: HTMLButtonElement | undefined
let hoverTimer: ReturnType<typeof setTimeout> | undefined
const clearHover = () => {
  clearTimeout(hoverTimer)
}
const collapse = () => {
  clearHover()
  parentItem.value = undefined
}
const expand = async ({
  item,
  button,
  isFocusRequested = false,
}: {
  item: MenuItem
  button: HTMLButtonElement
  isFocusRequested?: boolean
}) => {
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
  const top = Math.max(44, Math.min(rect.top - 5, innerHeight - panel.offsetHeight - 8))
  subPosition.value = {
    left: Math.max(8, left) + 'px',
    top: top + 'px',
    transformOrigin: `${left === right ? 'left' : 'right'} ${rect.top + rect.height / 2 - top}px`,
  }
  if (isFocusRequested) {
    moveFocus(panel.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? undefined)
  }
}
const hover = (item: MenuItem, event: PointerEvent) => {
  const button = event.currentTarget as HTMLButtonElement
  clearHover()
  hoverTimer = setTimeout(() => void expand({ item, button }), 80)
}
const keyboardItem = ref<string>()
const position = ref({ left: '0px', top: '0px', transformOrigin: 'top left' })
let previousFocus: HTMLElement | null = null
let isPointerOpened = false
const close = ({ isRestoreRequested = false }: { isRestoreRequested?: boolean } = {}): void => {
  collapse()
  menuService.close()
  if (isRestoreRequested) {
    previousFocus?.focus({ preventScroll: true })
  }
}

const moveFocus = (button?: HTMLButtonElement): void => {
  keyboardItem.value = button?.dataset.menuKey
  if (!contextMenu.value?.textTarget) {
    button?.focus({ preventScroll: true })
  }
  if (button) {
    const list = button.parentElement
    if (!list) return
    const top = button.offsetTop - 5
    const bottom = button.offsetTop + button.offsetHeight + 5
    if (top < list.scrollTop) {
      list.scrollTop = top
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight
    }
  }
}

watch(contextMenu, async (value) => {
  collapse()
  if (!value) {
    return
  }
  keyboardItem.value = undefined
  portal.value = value.host ?? 'body'
  const isUsePointerFocus = isPointerOpened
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
  if (value.textTarget) {
    // 移动真实焦点会提交就地重命名，或让编辑中的光标消失。
    if (!isUsePointerFocus) {
      moveFocus(bounds.querySelector<HTMLButtonElement>('button:enabled') ?? undefined)
    }
    return
  }
  if (isUsePointerFocus) {
    menu.value?.focus({ preventScroll: true })
  } else {
    moveFocus(menu.value?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? undefined)
  }
})
const recordInput = (event: MouseEvent): void => {
  isPointerOpened = event.button === 2 || (event instanceof PointerEvent && !!event.pointerType)
  const control = textControl(event.target)
  if (control && !control.matches(':disabled')) {
    if (document.activeElement !== control) {
      control.focus({ preventScroll: true })
    }
    menuService.open(event, textItems(control), control)
  }
}
const outside = (event: PointerEvent): void => {
  if (
    !menu.value?.contains(event.target as Node) &&
    !submenu.value?.contains(event.target as Node)
  ) {
    close()
  }
}

const keys = (event: KeyboardEvent): void => {
  if (!contextMenu.value) {
    return
  }
  if (event.key === 'Escape' || event.key === 'Tab') {
    event.preventDefault()
    event.stopImmediatePropagation()
    close({ isRestoreRequested: true })
    return
  }
  clearHover()
  const textTarget = contextMenu.value.textTarget
  const active = textTarget
    ? menu.value?.querySelector<HTMLButtonElement>('.is-current')
    : (document.activeElement as HTMLButtonElement)
  if (textTarget && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    event.stopImmediatePropagation()
    active?.click()
    return
  }
  if (textTarget && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    close()
    return
  }
  if (event.key === 'ArrowLeft' && parentItem.value) {
    event.preventDefault()
    event.stopImmediatePropagation()
    collapse()
    moveFocus(anchor)
    return
  }
  if (active && event.key === 'ArrowRight') {
    const item = contextMenu.value.items.find((entry) => entry.label === active.dataset.label)
    if (item?.children) {
      event.preventDefault()
      event.stopImmediatePropagation()
      void expand({ item, button: active, isFocusRequested: true })
    }
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    return
  }
  event.preventDefault()
  event.stopImmediatePropagation()
  const currentMenu = active && submenu.value?.contains(active) ? submenu.value : menu.value
  if (currentMenu === menu.value && parentItem.value) {
    collapse()
  }
  const buttons = [
    ...(currentMenu?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
  ]
  const current = active ? buttons.indexOf(active) : -1
  if (!buttons.length) {
    return
  }
  const step = event.key === 'ArrowUp' ? -1 : 1
  let next = (current + step + buttons.length) % buttons.length
  if (event.key === 'Home') {
    next = 0
  } else if (event.key === 'End') {
    next = buttons.length - 1
  } else if (current === -1) {
    next = step > 0 ? 0 : buttons.length - 1
  }
  moveFocus(buttons[next])
}
const choose = (item: MenuItem, event: MouseEvent): void => {
  if (item.children) {
    void expand({ item, button: event.currentTarget as HTMLButtonElement, isFocusRequested: true })
    return
  }
  close({ isRestoreRequested: true })
  item.run?.()
}
const menuPointerDown = (event: PointerEvent) => {
  if (contextMenu.value?.textTarget) {
    event.preventDefault()
  }
}
const closeWithDialog = (event: Event) => {
  if (
    contextMenu.value?.host === event.target &&
    (event.type === 'close' || (event instanceof ToggleEvent && event.newState === 'closed'))
  ) {
    close()
  }
}
const dismiss = (): void => {
  close()
}
onMounted(() => {
  window.addEventListener('contextmenu', recordInput, true)
  window.addEventListener('close', closeWithDialog, true)
  window.addEventListener('toggle', closeWithDialog, true)
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', keys, true)
  window.addEventListener('blur', dismiss)
  window.addEventListener('resize', dismiss)
})
onUnmounted(() => {
  clearHover()
  window.removeEventListener('contextmenu', recordInput, true)
  window.removeEventListener('close', closeWithDialog, true)
  window.removeEventListener('toggle', closeWithDialog, true)
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('keydown', keys, true)
  window.removeEventListener('blur', dismiss)
  window.removeEventListener('resize', dismiss)
})

const handleMenuEnter = (level: number) => {
  if (level !== 0) {
    clearHover()
  }
}

const handleMenuScroll = (level: number) => {
  if (level === 0) {
    collapse()
  }
}

const handleItemEnter = (level: number, item: MenuItem, event: PointerEvent) => {
  if (level === 0) {
    hover(item, event)
  }
}
</script>

<style lang="less" scoped>
:where(.view--context-menu) {
  .submenu-arrow {
    margin-left: auto;
  }

  &.context-popup-enter-active,
  &.context-popup-leave-active {
    transition:
      opacity var(--motion-panel) var(--ease-out),
      transform var(--motion-panel) var(--ease-out);
  }

  &.context-popup-enter-from,
  &.context-popup-leave-to {
    opacity: 0;
    transform: translateY(3px) scale(0.98);
  }

  &.context-popup-leave-active {
    pointer-events: none;
  }

  @media (prefers-reduced-motion: reduce) {
    &.context-popup-enter-active,
    &.context-popup-leave-active {
      transition: none;
    }
  }
}
</style>
