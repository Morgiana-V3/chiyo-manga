<script setup lang="ts">
import { computed, ref, useId } from 'vue'
const props = defineProps<{
  options: string[]
  label: string
  placeholder?: string
  maxLength?: number
}>()
const emit = defineEmits<{ open: []; confirm: [name: string] }>()
const model = defineModel<string>({ required: true })
const open = ref(false)
const query = ref('')
const index = ref(-1)
const id = useId()
const filtered = computed(() =>
  props.options.filter((name) => name.toLowerCase().includes(query.value.toLowerCase())),
)
function show() {
  open.value = true
  query.value = ''
  index.value = -1
  emit('open')
}
function filter(event: Event) {
  query.value = (event.target as HTMLInputElement).value
  open.value = true
  index.value = -1
}
function choose(name: string) {
  model.value = name
  open.value = false
  emit('confirm', name)
}
function key(event: KeyboardEvent) {
  if (event.isComposing) {
    return
  }
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    open.value = false
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    choose((open.value && filtered.value[index.value]) || model.value)
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open.value) {
      show()
    }
    index.value = Math.max(
      0,
      Math.min(filtered.value.length - 1, index.value + (event.key === 'ArrowDown' ? 1 : -1)),
    )
    document.getElementById(id + '-' + index.value)?.scrollIntoView({ block: 'nearest' })
  }
}
</script>
<template>
  <div class="model-field">
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      v-model="model"
      role="combobox"
      :aria-expanded="open && !!filtered.length"
      :aria-controls="id + '-list'"
      :aria-activedescendant="index >= 0 ? id + '-' + index : undefined"
      autocomplete="off"
      spellcheck="false"
      :maxlength="maxLength ?? 120"
      :placeholder="placeholder"
      @input="filter"
      @focus="show"
      @click="show"
      @blur="open = false"
      @keydown="key"
    />
    <Transition name="dialog-popup"
      ><div
        v-if="open && filtered.length"
        :id="id + '-list'"
        role="listbox"
        class="model-list"
      >
        <button
          v-for="(name, i) in filtered"
          :id="id + '-' + i"
          :key="name"
          type="button"
          role="option"
          :aria-selected="i === index"
          @pointerdown.prevent
          @click="choose(name)"
        >
          {{ name }}
        </button>
      </div></Transition
    >
  </div>
</template>
<style scoped lang="less">
.model-field {
  position: relative;
}

.model-field input {
  width: 100%;
}

.model-list {
  position: absolute;
  z-index: 4;
  top: 100%;
  width: 100%;
  max-height: 144px;
  overflow: auto;
  padding: 4px;
  background: var(--surface-raised);
  border: 1px solid var(--line);
  border-radius: 6px;
}

.model-list button {
  display: block;
  width: 100%;
  text-align: left;
  background: transparent;
  border: 0;
}

.model-list button:hover,
.model-list [aria-selected='true'] {
  background: var(--surface);
}
</style>
