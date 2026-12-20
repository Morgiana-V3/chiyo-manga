<template>
  <div
    class="view--panel-split-bar composition-controls split-bar"
    role="toolbar"
    aria-label="切分画格"
    @wheel.stop
  >
    <button
      v-for="choice of modes"
      :key="choice.id"
      type="button"
      class="text-control control-btn"
      :aria-label="choice.label"
      :disabled="isApplying || state?.busy"
      :aria-pressed="mode === choice.id"
      @click="changeMode(choice.id)"
    >
      <component
        :is="choice.icon"
        :size="15"
      />{{ choice.label }}
    </button>
    <template v-if="mode !== 'free'">
      <span class="board-bar-divider item-text" />
      <button
        v-for="value in [2, 3, 4, 5, 6]"
        :key="value"
        type="button"
        class="split-count control-btn"
        :aria-label="value + ' 等分'"
        :aria-pressed="value === count"
        :disabled="isApplying"
        @click="setCount(value)"
      >
        {{ value }}
      </button>
    </template>
    <span class="board-bar-divider item-text" />
    <label class="field-label"
      >格距
      <input
        class="field-input"
        type="number"
        min="0"
        max="100"
        aria-label="切格间距"
        :disabled="isApplying"
        :value="composition.splitGap"
        @input="setGap"
        @change="setGap"
        @keydown.enter.stop.prevent="confirm"
      />
      px
    </label>
    <span
      v-if="division?.plan"
      class="piece-size item-text"
    >
      {{ mode === 'rows' ? '高' : '宽' }} {{ Number(division.plan.size.toFixed(1)) }} px
    </span>
    <span
      v-else-if="mode === 'free'"
      class="piece-size item-text"
      >{{ panel.storyboardShot ? '蓝格保留镜头 · Alt 换边' : 'Shift 限制方向' }}</span
    >
    <span class="board-bar-divider item-text" />
    <button
      v-if="mode !== 'free'"
      class="control-btn"
      :disabled="isApplying"
      aria-label="取消切分"
      data-tooltip="取消切分"
      data-shortcut="Esc"
      @click="emit('close')"
    >
      <X :size="16" />
    </button>
    <button
      class="finish-composition control-btn"
      :disabled="!!division?.failure || state?.busy || isApplying"
      :aria-label="mode === 'free' ? '结束切分' : '应用切分'"
      data-tooltip="完成"
      data-shortcut="Enter"
      @click="confirm"
    >
      <Check :size="16" />
    </button>
    <div
      v-if="division?.failure"
      class="division-warning"
      role="status"
    >
      {{ division.failure }}
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 提供切格方向、格距和预览控制，展示当前切分工具的操作提示。 */
import { computed, ref, watch } from 'vue'
import { Check, Columns2, Rows2, Scissors, X } from 'lucide-vue-next'

import { compositionService, composition } from '@/renderer/src/store/composition-context'
import type { Layer, Page } from '@/shared/model'
import { defaultBinding } from '@/shared/book/book-spreads'
import { storyboardService, type DivisionAxis } from '@/shared/storyboard'
import { UserIssue } from '@/shared/outcome'
import {
  cloneEditorSnapshot,
  state,
  commandService,
  editorFeedback,
} from '@/renderer/src/service/editor'

const props = defineProps<{ page: Page; panel: Layer }>()
const emit = defineEmits<{ close: []; focusPaper: [] }>()
const mode = ref<DivisionAxis | 'free'>('free')
const count = ref(2)
const isApplying = ref(false)
const modes = [
  { id: 'free', label: '自由切分', icon: Scissors },
  { id: 'rows', label: '分行', icon: Rows2 },
  { id: 'columns', label: '分列', icon: Columns2 },
] as const
const direction = computed(() => (state.value?.project.binding ?? defaultBinding).direction)
const division = computed(() => {
  if (mode.value === 'free') return
  try {
    const plan = storyboardService.planPanelDivision({
      page: props.page,
      clonePage: cloneEditorSnapshot,
      panelId: props.panel.id,
      axis: mode.value,
      count: count.value,
      gapPx: composition.splitGap,
      direction: direction.value,
    })
    return { plan, revision: state.value?.project.revision }
  } catch (failure) {
    return { failure: failure instanceof UserIssue ? failure.message : '当前画格无法等分' }
  }
})
watch(
  () => props.panel.id,
  () => {
    mode.value = 'free'
  },
)
const setGap = (event: Event) => {
  const input = event.target as HTMLInputElement
  if (!Number.isFinite(input.valueAsNumber)) {
    if (event.type === 'change') {
      input.value = String(composition.splitGap)
    }
    return
  }
  compositionService.setSplitGap(input.valueAsNumber)
  if (event.type === 'change') {
    input.value = String(composition.splitGap)
  }
}
const changeMode = (next: typeof mode.value) => {
  mode.value = next
  emit('focusPaper')
}
const setCount = (value: number) => {
  count.value = value
  emit('focusPaper')
}
const confirm = async () => {
  if (isApplying.value || state.value?.busy) return
  if (mode.value === 'free') {
    emit('close')
    return
  }
  const preview = division.value
  if (!preview?.plan) return
  const total = count.value
  const itemId = composition.itemId
  isApplying.value = true
  try {
    const operationResult = await commandService.execute(
      {
        type: 'board.edit',
        boardId: composition.boardId === 'default' ? undefined : composition.boardId,
        actions: preview.plan.actions,
      },
      preview.revision,
    )
    if (operationResult.success && composition.itemId === itemId) {
      emit('close')
      editorFeedback.notifyUndo(
        '已将画格分为 ' + total + ' 格' + (props.panel.storyboardShot ? '，原镜头只保留一份' : ''),
      )
    }
  } finally {
    isApplying.value = false
  }
}
defineExpose({ confirm, division })
</script>

<style lang="less" scoped>
:where(.view--panel-split-bar) {
  &.split-bar .split-count {
    width: 25px;
  }

  &.split-bar .field-input:focus {
    border-color: var(--line);
    background: var(--surface-raised);
    outline: none;
  }

  &.split-bar .text-control {
    gap: 5px;
  }

  &.split-bar .field-label,
  .piece-size {
    margin-inline: 4px;
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .piece-size {
    font-variant-numeric: tabular-nums;
  }

  .division-warning {
    position: absolute;
    top: calc(100% + 6px);
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--surface);
    color: #ebbb7b;
  }

  @container (width < 740px) {
    .piece-size {
      display: none;
    }
  }
}
</style>
