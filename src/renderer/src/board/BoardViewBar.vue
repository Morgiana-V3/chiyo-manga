<script setup lang="ts">
import { nextTick, ref } from 'vue'
import {
  Focus,
  Hand,
  Link2,
  Map as MapIcon,
  Maximize2,
  MousePointer2,
  Unlink,
} from 'lucide-vue-next'

const props = defineProps<{ zoom: number; offscreen: boolean; hint?: string; empty?: boolean }>()
const selectMode = defineModel<boolean>('selectMode', { required: true })
const minimapVisible = defineModel<boolean>('minimapVisible', { required: true })
const focusEnabled = defineModel<boolean>('focusEnabled', { required: true })
const wiresVisible = defineModel<boolean>('wiresVisible', { required: true })
const emit = defineEmits<{ zoom: [value: number]; fit: []; focusStage: [] }>()

const zoomInput = ref<HTMLInputElement>()
const zoomDraft = ref<string>()
async function editZoom() {
  zoomDraft.value = String(Math.round(props.zoom * 100))
  await nextTick()
  zoomInput.value?.focus()
  zoomInput.value?.select()
}
function finishZoom(apply: boolean) {
  const draft = zoomDraft.value?.trim()
  if (apply && draft && Number.isFinite(Number(draft))) {
    emit('zoom', Number(draft) / 100)
  }
  zoomDraft.value = undefined
  emit('focusStage')
}
</script>

<template>
  <div
    class="board-view-bar"
    role="group"
    aria-label="画布视图"
    data-canvas-control
    @wheel.stop
    @contextmenu.stop.prevent
    @click="$event.detail && emit('focusStage')"
  >
    <span
      v-if="hint"
      class="board-area-hint"
      role="status"
      >{{ hint }}</span
    >
    <button
      type="button"
      class="pointer-mode-toggle"
      :aria-pressed="selectMode"
      :aria-label="selectMode ? '切换到抓手模式' : '切换到框选模式'"
      :data-tooltip="selectMode ? '框选 · 按住空格拖动平移' : '抓手 · 按住 Shift 或 Ctrl 拖动框选'"
      data-shortcut="V"
      aria-keyshortcuts="V"
      @click="selectMode = !selectMode"
    >
      <span
        class="pointer-mode-icons"
        :data-mode="selectMode ? 'select' : 'pan'"
        aria-hidden="true"
      >
        <Hand
          class="pointer-mode-icon is-pan"
          :size="15"
        />
        <MousePointer2
          class="pointer-mode-icon is-select"
          :size="15"
        />
      </span>
    </button>
    <span
      class="board-bar-divider"
      aria-hidden="true"
    />
    <button
      type="button"
      aria-label="小地图"
      :data-tooltip="empty ? '添加画布内容后可查看小地图' : '小地图'"
      :aria-pressed="minimapVisible"
      @click="minimapVisible = !minimapVisible"
    >
      <MapIcon :size="15" />
    </button>
    <button
      type="button"
      :aria-pressed="focusEnabled"
      :aria-label="focusEnabled ? '关闭连线焦点高亮' : '开启连线焦点高亮'"
      :data-tooltip="focusEnabled ? '关闭连线焦点高亮' : '开启连线焦点高亮'"
      @click="focusEnabled = !focusEnabled"
    >
      <Focus :size="15" />
    </button>
    <button
      type="button"
      :aria-pressed="wiresVisible"
      :aria-label="wiresVisible ? '隐藏连线' : '显示连线'"
      :data-tooltip="wiresVisible ? '隐藏连线' : '显示连线'"
      @click="wiresVisible = !wiresVisible"
    >
      <component
        :is="wiresVisible ? Link2 : Unlink"
        :size="15"
      />
    </button>
    <span
      class="board-bar-divider"
      aria-hidden="true"
    />
    <button
      type="button"
      aria-label="缩小画布"
      data-tooltip="缩小画布"
      data-shortcut="Ctrl+-"
      @click="emit('zoom', zoom / 1.2)"
    >
      −
    </button>
    <input
      v-if="zoomDraft !== undefined"
      ref="zoomInput"
      v-model="zoomDraft"
      class="board-zoom-input"
      inputmode="decimal"
      aria-label="画布缩放百分比"
      @keydown.enter.stop.prevent="finishZoom(true)"
      @keydown.esc.stop.prevent="finishZoom(false)"
      @click.stop
      @blur="zoomDraft = undefined"
    />
    <button
      v-else
      type="button"
      class="board-zoom-reset"
      aria-label="输入缩放百分比"
      data-tooltip="输入缩放百分比"
      @click.stop="editZoom"
    >
      {{ Math.round(zoom * 100) }}%
    </button>

    <button
      type="button"
      aria-label="放大画布"
      data-tooltip="放大画布"
      data-shortcut="Ctrl++"
      @click="emit('zoom', zoom * 1.2)"
    >
      +
    </button>
    <button
      type="button"
      aria-label="适合窗口"
      data-tooltip="适合窗口"
      data-shortcut="Ctrl+0"
      :class="{ 'return-to-content': offscreen }"
      @click="emit('fit')"
    >
      <template v-if="offscreen">回到内容</template>
      <Maximize2
        v-else
        :size="15"
      />
    </button>
  </div>
</template>

<style scoped>
.board-view-bar {
  position: absolute;
  z-index: 100002;
  bottom: var(--workspace-edge, 12px);
  left: var(--workspace-edge, 12px);
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  max-width: calc(100% - 24px - var(--board-right-inset, 0px));
  background: var(--surface);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: 7px;
  box-shadow: var(--popover-shadow);
  cursor: default;
}

.board-view-bar > button {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  font-size: 17px;
  line-height: 1;
}

.board-view-bar > button[aria-pressed='true'] {
  color: var(--text);
  background: var(--surface-raised);
}

.board-view-bar > button:hover {
  background: var(--control-hover);
  color: var(--text);
}

.board-view-bar > .board-zoom-reset,
.board-zoom-input {
  width: 44px;
  height: 26px;
  padding: 0;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--text);
}

.board-view-bar > .return-to-content {
  width: auto;
  padding: 0 6px;
  font-size: 12px;
  white-space: nowrap;
}

.board-bar-divider {
  align-self: stretch;
  margin: 4px 3px;
  height: auto;
}

.board-area-hint {
  position: absolute;
  bottom: calc(100% + 7px);
  left: 0;
  white-space: nowrap;
  background: var(--surface);
  color: var(--text-muted);
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 6px 9px;
}

.pointer-mode-icons {
  display: grid;
  place-items: center;
}

.pointer-mode-icon {
  grid-area: 1 / 1;
  transition:
    opacity 180ms var(--ease-out),
    transform 320ms cubic-bezier(0.34, 1.56, 0.64, 1),
    filter 180ms var(--ease-out);
}

.pointer-mode-icons[data-mode='pan'] .is-select,
.pointer-mode-icons[data-mode='select'] .is-pan {
  opacity: 0;
  filter: blur(2px);
}

.pointer-mode-icons[data-mode='pan'] .is-select {
  transform: scale(0.5) rotate(40deg);
}

.pointer-mode-icons[data-mode='select'] .is-pan {
  transform: scale(0.5) rotate(-40deg);
}

@media (prefers-reduced-motion: reduce) {
  .pointer-mode-icon {
    transition: opacity 120ms linear;
    transform: none !important;
    filter: none !important;
  }
}
</style>
