<template>
  <div
    class="view--board-view-bar board-view-bar"
    role="group"
    aria-label="画布视图"
    data-canvas-control
    @wheel.stop
    @contextmenu.stop.prevent
    @click="handleViewClick"
  >
    <span
      v-if="hint || zoomError"
      class="board-area-hint item-text"
      role="status"
      >{{ zoomError || hint }}</span
    >
    <button
      type="button"
      class="pointer-mode-toggle control-btn"
      :aria-pressed="selectMode"
      :aria-label="selectMode ? '切换到抓手模式' : '切换到框选模式'"
      :data-tooltip="selectMode ? '框选 · 按住空格拖动平移' : '抓手 · 按住 Shift 或 Ctrl 拖动框选'"
      data-shortcut="V"
      aria-keyshortcuts="V"
      @click="selectMode = !selectMode"
    >
      <span
        class="pointer-mode-icons item-text"
        :data-mode="selectMode ? 'select' : 'pan'"
        aria-hidden="true"
      >
        <Hand
          class="pointer-mode-icon pointer-mode-icon--pan"
          :size="15"
        />
        <MousePointer2
          class="pointer-mode-icon pointer-mode-icon--select"
          :size="15"
        />
      </span>
    </button>
    <span
      class="board-bar-divider item-text"
      aria-hidden="true"
    />
    <button
      class="control-btn"
      type="button"
      aria-label="小地图"
      :data-tooltip="empty ? '添加画布内容后可查看小地图' : '小地图'"
      :aria-pressed="minimapVisible"
      @click="minimapVisible = !minimapVisible"
    >
      <MapIcon :size="15" />
    </button>
    <button
      class="control-btn"
      type="button"
      :aria-pressed="focusEnabled"
      :aria-label="focusEnabled ? '关闭连线焦点高亮' : '开启连线焦点高亮'"
      :data-tooltip="focusEnabled ? '关闭连线焦点高亮' : '开启连线焦点高亮'"
      @click="focusEnabled = !focusEnabled"
    >
      <Focus :size="15" />
    </button>
    <button
      class="control-btn"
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
      class="board-bar-divider item-text"
      aria-hidden="true"
    />
    <button
      class="control-btn"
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
      class="board-zoom-input field-input"
      inputmode="decimal"
      aria-label="画布缩放百分比"
      :aria-invalid="!!zoomError"
      data-tooltip="输入百分比，方向键微调"
      data-shortcut="↑ ↓"
      @input="zoomError = ''"
      @keydown.up.down.stop="adjustZoom"
      @keydown.enter.stop.prevent="finishZoom({ isApplyRequested: true })"
      @keydown.esc.stop.prevent="finishZoom({ isApplyRequested: false })"
      @click.stop
      @blur="finishZoom({ isApplyRequested: true, isRestoreRequested: false })"
    />
    <button
      v-else
      type="button"
      class="board-zoom-reset control-btn"
      aria-label="输入缩放百分比"
      data-tooltip="输入缩放百分比"
      @click.stop="editZoom"
    >
      {{ Math.round(zoom * 100) }}%
    </button>

    <button
      class="control-btn"
      type="button"
      aria-label="放大画布"
      data-tooltip="放大画布"
      data-shortcut="Ctrl++"
      @click="emit('zoom', zoom * 1.2)"
    >
      +
    </button>
    <button
      class="control-btn"
      type="button"
      aria-label="适合窗口"
      data-tooltip="适合窗口"
      data-shortcut="Ctrl+0"
      :class="{ 'is-returning': offscreen }"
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

<script lang="ts" setup>
/** 提供画布指针模式、显示选项和缩放输入，支持恢复视口与返回定位。 */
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
const zoomError = ref('')
const adjustZoom = (event: KeyboardEvent) => {
  if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
  const step = event.shiftKey ? 10 : 1
  const amount = percent() ?? Math.round(props.zoom * 100)
  zoomDraft.value = String(
    Math.max(
      1,
      Math.min(400, Math.round((amount + (event.key === 'ArrowUp' ? step : -step)) * 100) / 100),
    ),
  )
  zoomError.value = ''
  event.preventDefault()
}
const percent = () => {
  const value = zoomDraft.value?.normalize('NFKC').trim().replace(/\s*%$/, '')
  if (!value || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return
  const n = Number(value)
  if (Number.isFinite(n) && n > 0) return n
}
const editZoom = async () => {
  zoomDraft.value = String(Math.round(props.zoom * 100))
  await nextTick()
  zoomInput.value?.focus()
  zoomInput.value?.select()
}
const finishZoom = ({
  isApplyRequested,
  isRestoreRequested = true,
}: {
  isApplyRequested: boolean
  isRestoreRequested?: boolean
}) => {
  if (zoomDraft.value === undefined) return
  const n = percent()
  if (isApplyRequested && n === undefined && isRestoreRequested) {
    zoomError.value = '请输入大于 0 的百分比，例如 125%'
    zoomInput.value?.select()
    return
  }
  const hasChanged = zoomDraft.value !== String(Math.round(props.zoom * 100))
  zoomError.value = ''
  zoomDraft.value = undefined
  if (isApplyRequested && n !== undefined && hasChanged) {
    emit('zoom', n / 100)
  }
  if (isRestoreRequested) {
    emit('focusStage')
  }
}
/** 指针操作后把快捷键焦点交还画布，保留键盘使用者在工具栏里的焦点。 */
const handleViewClick = (event: MouseEvent) => {
  if (!event.detail) return
  emit('focusStage')
}
</script>

<style lang="less" scoped>
:where(.view--board-view-bar) {
  &.board-view-bar {
    position: absolute;
    z-index: 100002;
    bottom: var(--workspace-edge, 12px);
    left: var(--workspace-edge, 12px);
    display: flex;
    align-items: center;
    gap: 2px;
    max-width: calc(100% - 24px - var(--board-right-inset, 0px));
    padding: 3px;
    border: 1px solid var(--workspace-line, var(--line));
    border-radius: 7px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    cursor: default;
  }

  &.board-view-bar > .control-btn {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    font-size: 17px;
    color: var(--text-muted);
    line-height: 1;
  }

  &.board-view-bar > .control-btn[aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--text);
  }

  &.board-view-bar > .control-btn:hover {
    background: var(--control-hover);
    color: var(--text);
  }

  &.board-view-bar > .board-zoom-reset,
  .board-zoom-input {
    width: 44px;
    height: 26px;
    padding: 0;
    font-size: 11px;
    color: var(--text);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  &.board-view-bar > :where(.control-btn).is-returning {
    width: auto;
    padding: 0 6px;
    font-size: 12px;
    white-space: nowrap;
  }

  .board-bar-divider {
    align-self: stretch;
    height: auto;
    margin: 4px 3px;
  }

  .board-area-hint {
    position: absolute;
    bottom: calc(100% + 7px);
    left: 0;
    padding: 6px 9px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface);
    color: var(--text-muted);
    white-space: nowrap;
  }

  .pointer-mode-icons {
    display: grid;
    place-items: center;
  }

  .pointer-mode-icon {
    grid-area: 1 / 1;
    transition:
      opacity 180ms var(--ease-out),
      transform var(--motion-panel) var(--ease-out);
  }

  .pointer-mode-icons[data-mode='pan'] .pointer-mode-icon--select,
  .pointer-mode-icons[data-mode='select'] .pointer-mode-icon--pan {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .pointer-mode-icons[data-mode='pan'] .pointer-mode-icon--select {
      transform: scale(0.85) rotate(16deg);
    }

    .pointer-mode-icons[data-mode='select'] .pointer-mode-icon--pan {
      transform: scale(0.85) rotate(-16deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .pointer-mode-icon {
      transition: none;
    }
  }
}
</style>
