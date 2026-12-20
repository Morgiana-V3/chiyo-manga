<template>
  <button
    ref="trigger"
    :data-tooltip="$attrs.title || label"
    v-bind="$attrs"
    type="button"
    role="combobox"
    aria-haspopup="listbox"
    :aria-controls="isOpened ? id : undefined"
    :aria-expanded="isOpened"
    :aria-activedescendant="isOpened ? id + '-' + active : undefined"
    class="component--dropdown app-select control-btn"
    :disabled="disabled || !options.length"
    @click="toggleOptions"
    @blur="close"
    @keydown="keydown"
  >
    <span class="item-text"
      ><slot>{{ label }}</slot></span
    ><ChevronDown :size="13" />
  </button>
  <Teleport :to="portal"
    ><Transition name="dialog-popup"
      ><div
        v-if="isOpened"
        :id="id"
        ref="menu"
        role="listbox"
        :aria-label="String($attrs['aria-label'] ?? '选项')"
        class="component--dropdown select-menu"
        :style="style"
        @wheel.stop
        @pointerdown.prevent
      >
        <button
          v-for="(option, index) in options"
          :id="id + '-' + index"
          :key="option.value"
          type="button"
          class="option toggle-option control-btn"
          tabindex="-1"
          role="option"
          :aria-selected="option.value === modelValue"
          :class="{ 'is-active': index === active }"
          @pointermove="active = index"
          @click="choose(index)"
        >
          <Check
            :size="14"
            aria-hidden="true"
          />
          <span class="item-text">{{ option.label }}</span>
        </button>
      </div></Transition
    ></Teleport
  >
</template>

<script lang="ts" setup generic="T extends string">
/** 为选项列表提供展开、键盘导航、选择与收起，按触发位置调整浮层。 */
import { computed, ref, useId, watch } from 'vue'
import { Check, ChevronDown } from 'lucide-vue-next'

import { useOptionPopup } from '@/renderer/src/lib/option-popup'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  modelValue: T
  options: readonly { value: T; label: string }[]
  disabled?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const isOpened = ref(false)
const active = ref(-1)
const { portal, style, close, reveal } = useOptionPopup(trigger, menu, isOpened)
let prefix = ''
let lastTyped = 0
const id = useId()
const label = computed(
  () => props.options.find((option) => option.value === props.modelValue)?.label ?? '请选择',
)
const open = () => {
  if (!trigger.value || trigger.value.matches(':disabled') || !props.options.length) {
    return
  }
  active.value = Math.max(
    0,
    props.options.findIndex((option) => option.value === props.modelValue),
  )
  prefix = ''
  isOpened.value = true
  reveal(active.value)
}
const choose = (index: number) => {
  const option = props.options[index]
  if (option && !trigger.value?.matches(':disabled')) {
    emit('update:modelValue', option.value)
  }
  close()
}
const keydown = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey) return
  if (event.key === 'Tab') {
    close()
    return
  }
  if (isOpened.value && event.altKey && event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopPropagation()
    close()
    return
  }
  if (event.key.length === 1 && event.key !== ' ' && !event.altKey) {
    event.preventDefault()
    event.stopPropagation()
    if (!isOpened.value) {
      open()
    }
    const now = performance.now()
    const key = event.key.toLocaleLowerCase()
    prefix = now - lastTyped < 700 && prefix !== key ? prefix + key : key
    lastTyped = now
    const count = props.options.length
    for (let offset = 0; offset < count; offset++) {
      const start = prefix.length === 1 ? active.value + 1 : active.value
      const index = (start + offset) % count
      if (props.options[index].label.toLocaleLowerCase().startsWith(prefix)) {
        active.value = index
        reveal(index)
        break
      }
    }
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Escape', 'Home', 'End'].includes(event.key)) return
  if (event.key === 'Escape' && !isOpened.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  if (!isOpened.value) {
    open()
    if (event.key !== 'Home' && event.key !== 'End') return
  }
  if (event.key === 'Escape') {
    close()
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    choose(active.value)
    return
  }
  if (event.key === 'Home') {
    active.value = 0
  } else if (event.key === 'End') {
    active.value = props.options.length - 1
  } else {
    active.value =
      (active.value + (event.key === 'ArrowDown' ? 1 : -1) + props.options.length) %
      props.options.length
  }
  reveal(active.value)
}
watch([() => props.disabled, () => props.options.length], ([isDisabled, length]) => {
  if (!isOpened.value) return
  if (isDisabled || !length) {
    close()
    return
  }
  active.value = Math.min(active.value, length - 1)
  reveal(active.value)
})

const toggleOptions = () => {
  if (isOpened.value) return close()
  open()
}
</script>

<style lang="less" scoped>
:where(.component--dropdown) {
  &.app-select {
    justify-content: space-between;
    width: 100%;
    min-width: 0;
    background: var(--surface-sunken);
    white-space: nowrap;
  }

  &.app-select .item-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &.app-select :where(.vector-img, .lucide) {
    flex-shrink: 0;
    color: var(--text-muted);
    transition: rotate var(--motion-fast) var(--ease-out);
  }

  &.app-select[aria-expanded='true'] {
    border-color: var(--focus-ring);
    box-shadow: 0 0 0 2px var(--accent-soft);
  }

  &.app-select[aria-expanded='true'] :where(.vector-img, .lucide) {
    rotate: 180deg;
  }

  &.select-menu .option {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    width: 100%;
    min-height: 32px;
    padding: 6px 9px 6px 6px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    line-height: 1.4;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  &.select-menu [role='option'] :where(.vector-img, .lucide) {
    visibility: hidden;
  }

  &.select-menu [aria-selected='true'] {
    color: var(--accent);
  }

  &.select-menu [aria-selected='true'] :where(.vector-img, .lucide) {
    visibility: visible;
  }

  &.select-menu :where(.option).is-active {
    background: var(--control-hover);
  }
}
</style>
