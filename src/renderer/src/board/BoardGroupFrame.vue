<script setup lang="ts">
import { Group, Ungroup } from 'lucide-vue-next'
import type { BoardGroup } from '../../../shared/board'
import { boxStyle } from './geometry'
import { ref, watch } from 'vue'

defineProps<{
  group: BoardGroup & { highlight: boolean }
  selected: boolean
  renaming: boolean
}>()
const emit = defineEmits<{ edit: []; title: [value: string]; ungroup: [] }>()
const input = ref<HTMLInputElement>()
watch(
  input,
  (field) => {
    field?.focus()
    field?.select()
  },
  { flush: 'post' },
)
</script>
<template>
  <section
    class="canvas-group"
    :data-board-group="group.id"
    :style="boxStyle(group)"
    :class="{ 'is-selected': selected, 'is-drop-target': group.highlight }"
    :aria-label="group.title"
  >
    <div
      class="group-heading"
      @dblclick.stop="emit('edit')"
    >
      <Group :size="14" />
      <input
        v-if="renaming"
        ref="input"
        class="group-title-input"
        :value="group.title"
        maxlength="100"
        aria-label="分组名称"
        @pointerdown.stop
        @keydown.enter.prevent.stop="input?.blur()"
        @keydown.esc.stop.prevent="emit('title', '')"
        @blur="emit('title', input?.value ?? '')"
      />
      <span v-else>{{ group.title }}</span
      ><small>{{ group.memberIds.length }}</small>
      <button
        v-if="selected && !renaming"
        type="button"
        data-canvas-control
        aria-label="取消编组"
        data-tooltip="取消编组，保留内容"
        data-shortcut="Ctrl+Shift+G"
        @pointerdown.stop
        @click.stop="emit('ungroup')"
      >
        <Ungroup :size="14" />
      </button>
    </div>
    <template v-if="selected">
      <i
        v-for="corner in ['nw', 'ne', 'sw', 'se']"
        :key="corner"
        class="group-corner-handle"
        :data-corner="corner"
      />
    </template>
  </section>
</template>
<style scoped>
.canvas-group {
  position: absolute;
  cursor: grab;
  border: calc(1px * var(--board-tool-scale)) solid #4a4b50;
  background: color-mix(in srgb, #2a2b2f 62%, transparent);
  transition:
    background-color 0.16s ease,
    border-color 0.16s ease,
    box-shadow 0.16s ease;
}

.canvas-group.is-selected {
  border-color: var(--board-selection);
}

.canvas-group.is-drop-target {
  border-color: var(--text-muted);
  box-shadow: 0 0 0 3px rgb(255 255 255 / 10%);
  background: rgb(255 255 255 / 8%);
}

.group-heading {
  position: absolute;
  display: flex;
  bottom: calc(100% + 6px);
  gap: 6px;
  align-items: center;
  color: var(--text-muted);
  min-width: 110px;
  max-width: 100%;
  height: 24px;
  white-space: nowrap;
}

.group-heading span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.group-heading button {
  padding: 3px;
  min-height: 22px;
  border: 0;
  background: transparent;
}

.group-heading button:hover {
  background: var(--control-hover);
}

.group-title-input {
  min-width: 110px;
  padding: 3px 6px;
}

.group-corner-handle {
  position: absolute;
  z-index: 2;
  width: 11px;
  height: 11px;
  border: 2px solid var(--workspace);
  border-radius: 50%;
  background: color-mix(in srgb, var(--text) 78%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 40%, transparent);
  transform: translate(-50%, -50%) scale(var(--board-tool-scale));
}

.group-corner-handle[data-corner^='n'] {
  top: 0;
}

.group-corner-handle[data-corner^='s'] {
  top: 100%;
}

.group-corner-handle[data-corner$='w'] {
  left: 0;
}

.group-corner-handle[data-corner$='e'] {
  left: 100%;
}

.group-corner-handle:is([data-corner='nw'], [data-corner='se']) {
  cursor: nwse-resize;
}

.group-corner-handle:is([data-corner='ne'], [data-corner='sw']) {
  cursor: nesw-resize;
}

.group-corner-handle:hover {
  background: var(--text);
  box-shadow: 0 0 0 3px rgb(255 255 255 / 18%);
}
</style>
