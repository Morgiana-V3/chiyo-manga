<template>
  <section
    class="view--board-group-frame canvas-group content-section"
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
        class="group-title-input field-input"
        :value="group.title"
        maxlength="100"
        aria-label="分组名称"
        @pointerdown.stop
        @keydown.enter.prevent.stop="input?.blur()"
        @keydown.esc.stop.prevent="emit('title', '')"
        @blur="commitTitle"
      />
      <span
        v-else
        class="item-text"
        >{{ group.title }}</span
      ><small class="tip-text">{{ group.memberIds.length }}</small>
      <button
        v-if="selected && !renaming"
        class="control-btn"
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

<script lang="ts" setup>
/** 显示画布编组的边界和名称，提供整组选择、拖动与尺寸调整入口。 */
import { Group, Ungroup } from 'lucide-vue-next'
import { ref, watch } from 'vue'

import type { BoardGroup } from '@/shared/board'
import { boxStyle } from '@/renderer/src/service/board-geometry'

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

const commitTitle = () => emit('title', input.value?.value ?? '')
</script>

<style lang="less" scoped>
:where(.view--board-group-frame) {
  &.canvas-group {
    position: absolute;
    border: calc(1px * var(--board-tool-scale)) solid #4a4b50;
    background: color-mix(in srgb, #2a2b2f 62%, transparent);
    cursor: grab;
    transition:
      background-color 0.16s ease,
      border-color 0.16s ease,
      box-shadow 0.16s ease;
  }

  &.canvas-group.is-selected {
    border-color: var(--board-selection);
  }

  &.canvas-group.is-drop-target {
    border-color: var(--text-muted);
    background: rgb(255 255 255 / 8%);
    box-shadow: 0 0 0 3px rgb(255 255 255 / 10%);
  }

  .group-heading {
    position: absolute;
    bottom: calc(100% + 6px);
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 110px;
    max-width: 100%;
    height: 24px;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .group-heading .item-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-heading .control-btn {
    min-height: 22px;
    padding: 3px;
    border: 0;
    background: transparent;
  }

  .group-heading .control-btn:hover {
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
}
</style>
