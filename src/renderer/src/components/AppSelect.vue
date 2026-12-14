<script setup lang="ts" generic="T extends string">
import { computed, nextTick, ref, shallowRef, useId, watch } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
defineOptions({ inheritAttrs: false })
const props = defineProps<{
  modelValue: T
  options: readonly { value: T; label: string }[]
  disabled?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
const trigger = ref<HTMLButtonElement>()
const menu = ref<HTMLElement>()
const portal = shallowRef<HTMLElement | string>('body')
const opened = ref(false)
const active = ref(-1)
const position = ref<Record<string, string>>({})
const id = useId()
const label = computed(
  () => props.options.find((option) => option.value === props.modelValue)?.label ?? '请选择',
)
function close() {
  opened.value = false
}
function reveal() {
  void nextTick(() =>
    document.getElementById(id + '-' + active.value)?.scrollIntoView({ block: 'nearest' }),
  )
}
function open() {
  if (!trigger.value || trigger.value.matches(':disabled') || !props.options.length) {
    return
  }
  const bounds = trigger.value.getBoundingClientRect()
  const desired = Math.min(256, props.options.length * 32 + 10)
  const below = innerHeight - bounds.bottom - 12
  const above = bounds.top - 12
  const flip = below < desired && above > below
  const height = Math.min(desired, Math.max(0, flip ? above : below))
  const width = Math.min(innerWidth - 16, Math.max(bounds.width, 132))
  position.value = {
    left: Math.max(8, Math.min(bounds.left, innerWidth - width - 8)) + 'px',
    top: (flip ? bounds.top - height - 4 : bounds.bottom + 4) + 'px',
    width: width + 'px',
    maxHeight: height + 'px',
  }
  portal.value = trigger.value.closest('dialog') ?? 'body'
  active.value = Math.max(
    0,
    props.options.findIndex((option) => option.value === props.modelValue),
  )
  opened.value = true
  reveal()
}
function choose(index: number) {
  const option = props.options[index]
  if (option) {
    emit('update:modelValue', option.value)
  }
  close()
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Tab') {
    close()
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Escape', 'Home', 'End'].includes(event.key)) {
    return
  }
  if (event.key === 'Escape' && !opened.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  if (!opened.value) {
    open()
    return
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
  reveal()
}
watch(opened, (value, _, cleanup) => {
  if (!value) {
    return
  }
  function outside(event: Event) {
    if (
      !trigger.value?.contains(event.target as Node) &&
      !menu.value?.contains(event.target as Node)
    ) {
      close()
    }
  }
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('scroll', outside, true)
  window.addEventListener('resize', close)
  cleanup(() => {
    window.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('scroll', outside, true)
    window.removeEventListener('resize', close)
  })
})
</script>
<template>
  <button
    ref="trigger"
    v-bind="$attrs"
    type="button"
    role="combobox"
    aria-haspopup="listbox"
    :aria-controls="opened ? id : undefined"
    :aria-expanded="opened"
    :aria-activedescendant="opened ? id + '-' + active : undefined"
    class="app-select"
    :disabled="disabled"
    @click="opened ? close() : open()"
    @blur="close"
    @keydown="keydown"
  >
    <span
      ><slot>{{ label }}</slot></span
    ><ChevronDown :size="13" />
  </button>
  <Teleport :to="portal"
    ><Transition name="dialog-popup"
      ><div
        v-if="opened"
        :id="id"
        ref="menu"
        role="listbox"
        :aria-label="String($attrs['aria-label'] ?? '选项')"
        class="select-menu"
        :style="position"
        @pointerdown.prevent
      >
        <div
          v-for="(option, index) in options"
          :id="id + '-' + index"
          :key="option.value"
          role="option"
          :aria-selected="option.value === modelValue"
          :class="{ active: index === active }"
          @pointermove="active = index"
          @click="choose(index)"
        >
          {{ option.label }}
        </div>
      </div></Transition
    ></Teleport
  >
</template>
<style scoped lang="less">
.app-select {
  justify-content: space-between;
  width: 100%;
  min-width: 0;
  white-space: nowrap;
  background: #212227;
}

.app-select span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-select svg {
  flex-shrink: 0;
}

.select-menu {
  position: fixed;
  z-index: 1000;
  padding: 4px;
  overflow: auto;
  background: #292a31;
  border: 1px solid #fff2;
  border-radius: 8px;
  box-shadow: 0 8px 24px #0005;
}

.select-menu [role='option'] {
  display: flex;
  align-items: center;
  height: 32px;
  padding: 0 9px;
  cursor: pointer;
  border-radius: 5px;
}

.select-menu [aria-selected='true'] {
  color: var(--accent);
}
</style>
