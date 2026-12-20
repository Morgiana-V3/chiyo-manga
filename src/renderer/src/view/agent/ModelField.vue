<template>
  <div class="view--model-field model-field">
    <label
      class="field-label"
      :for="id"
      >{{ label }}</label
    >
    <input
      :id="id"
      ref="anchor"
      v-model="model"
      class="field-input"
      role="combobox"
      :aria-invalid="invalid || undefined"
      :aria-expanded="isOpen && !!filtered.length"
      :aria-controls="id + '-list'"
      :aria-activedescendant="isOpen && index >= 0 ? id + '-' + index : undefined"
      autocomplete="off"
      spellcheck="false"
      :maxlength="maxLength ?? 120"
      :placeholder="placeholder"
      @input="filter"
      @focus="show"
      @click="show"
      @blur="isOpen = false"
      @keydown="key"
    />
    <Teleport :to="portal"
      ><Transition name="dialog-popup"
        ><div
          v-if="isOpen && filtered.length"
          :id="id + '-list'"
          ref="list"
          role="listbox"
          :aria-label="label"
          class="view--model-field model-list"
          :style="style"
          @wheel.stop
          @pointerdown.prevent
        >
          <button
            v-for="(name, i) in filtered"
            :id="id + '-' + i"
            :key="name"
            class="control-btn"
            type="button"
            role="option"
            :aria-selected="i === index"
            tabindex="-1"
            @pointermove="index = i"
            @pointerdown.prevent
            @click="choose(name)"
          >
            {{ name }}
          </button>
        </div></Transition
      ></Teleport
    >
  </div>
</template>

<script lang="ts" setup>
/** 编辑对话模型标识，展示已登记或可选的模型并返回当前选择。 */
import { computed, ref, useId, watch } from 'vue'

import { useOptionPopup } from '@/renderer/src/lib/option-popup'

const props = defineProps<{
  options: string[]
  label: string
  placeholder?: string
  maxLength?: number
  invalid?: boolean
}>()
const emit = defineEmits<{ open: []; confirm: [name: string] }>()
const model = defineModel<string>({ required: true })
const isOpen = ref(false)
const anchor = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const { portal, style, reveal, position } = useOptionPopup(anchor, list, isOpen)
const query = ref('')
const index = ref(-1)
const id = useId()
const filtered = computed(() =>
  props.options.filter((name) => name.toLowerCase().includes(query.value.toLowerCase())),
)
watch(
  filtered,
  () => {
    if (index.value >= filtered.value.length) {
      index.value = -1
    }
    position()
  },
  { flush: 'post' },
)
const show = () => {
  isOpen.value = true
  query.value = ''
  index.value = -1
  emit('open')
}
const filter = (event: Event) => {
  query.value = (event.target as HTMLInputElement).value
  isOpen.value = true
  index.value = -1
}
const choose = (name: string) => {
  model.value = name
  isOpen.value = false
  emit('confirm', name)
}
const key = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  if (event.key === 'Escape' && isOpen.value && filtered.value.length) {
    event.preventDefault()
    event.stopPropagation()
    isOpen.value = false
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    choose((isOpen.value && filtered.value[index.value]) || model.value)
  }
  if (
    (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
    (props.options.length || !isOpen.value)
  ) {
    event.preventDefault()
    if (!isOpen.value) {
      show()
    }
    event.stopPropagation()
    const length = filtered.value.length
    if (!length) return
    const step = event.key === 'ArrowDown' ? 1 : -1
    if (index.value < 0) {
      index.value = step > 0 ? 0 : length - 1
    } else {
      index.value = (index.value + step + length) % length
    }
    reveal(index.value)
  }
}
</script>

<style lang="less" scoped>
:where(.view--model-field) {
  &.model-field {
    position: relative;
  }

  &.model-field .field-input {
    width: 100%;
  }

  &.model-list .control-btn {
    display: block;
    width: 100%;
    border: 0;
    background: transparent;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  &.model-list .control-btn:hover,
  &.model-list [aria-selected='true'] {
    background: var(--control-hover);
    color: var(--accent);
  }
}
</style>
