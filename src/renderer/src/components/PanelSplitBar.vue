<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Columns2, Rows2, Scissors, X } from 'lucide-vue-next'
import type { Layer, Page } from '../../../shared/model'
import { defaultBinding } from '../../../shared/book-spreads'
import { composition } from '../board/composition-context'
import { planPanelDivision, type DivisionAxis } from '../board/panel-division'
import { cloneEditorSnapshot, error, execute, notifyUndo, state } from '../editor'

const props = defineProps<{ page: Page; panel: Layer }>()
const emit = defineEmits<{ close: []; focusPaper: [] }>()
const mode = ref<DivisionAxis | 'free'>('free')
const count = ref(2)
const applying = ref(false)
const modes = [
  { id: 'free', label: '自由切分', icon: Scissors },
  { id: 'rows', label: '分行', icon: Rows2 },
  { id: 'columns', label: '分列', icon: Columns2 },
] as const
const direction = computed(() => (state.value?.project.binding ?? defaultBinding).direction)
const division = computed(() => {
  if (mode.value === 'free') return
  try {
    const plan = planPanelDivision(
      cloneEditorSnapshot(props.page),
      props.panel,
      mode.value,
      count.value,
      composition.splitGap,
      direction.value,
    )
    return { plan, revision: state.value?.project.revision }
  } catch (failure) {
    return { failure: failure instanceof Error ? failure.message : '当前画格无法等分' }
  }
})
watch(
  () => props.panel.id,
  () => {
    mode.value = 'free'
  },
)
function setGap(event: Event) {
  const input = event.target as HTMLInputElement
  if (!Number.isFinite(input.valueAsNumber)) {
    if (event.type === 'change') input.value = String(composition.splitGap)
    return
  }
  composition.splitGap = Math.min(100, Math.max(0, Math.round(input.valueAsNumber)))
  if (event.type === 'change') input.value = String(composition.splitGap)
}
function changeMode(next: typeof mode.value) {
  mode.value = next
  emit('focusPaper')
}
function setCount(value: number) {
  count.value = value
  emit('focusPaper')
}
async function confirm() {
  if (applying.value || state.value?.busy) return
  if (mode.value === 'free') {
    emit('close')
    return
  }
  const preview = division.value
  if (!preview?.plan) return
  const total = count.value
  const itemId = composition.itemId
  applying.value = true
  try {
    await execute(
      {
        type: 'board.edit',
        boardId: composition.boardId === 'default' ? undefined : composition.boardId,
        actions: preview.plan.actions,
      },
      preview.revision,
    )
    if (!error.value && composition.itemId === itemId) {
      emit('close')
      notifyUndo('已将画格分为 ' + total + ' 格')
    }
  } finally {
    applying.value = false
  }
}
defineExpose({ confirm, division })
</script>
<template>
  <div
    class="composition-controls split-bar"
    role="toolbar"
    aria-label="切分画格"
    @wheel.stop
  >
    <button
      v-for="choice of modes"
      :key="choice.id"
      type="button"
      class="text-control"
      :aria-label="choice.label"
      :disabled="applying || state?.busy"
      :aria-pressed="mode === choice.id"
      @click="changeMode(choice.id)"
    >
      <component
        :is="choice.icon"
        :size="15"
      />{{ choice.label }}
    </button>
    <template v-if="mode !== 'free'">
      <span class="board-bar-divider" />
      <button
        v-for="value in [2, 3, 4, 5, 6]"
        :key="value"
        type="button"
        class="split-count"
        :aria-label="value + ' 等分'"
        :aria-pressed="value === count"
        :disabled="applying"
        @click="setCount(value)"
      >
        {{ value }}
      </button>
    </template>
    <span class="board-bar-divider" />
    <label
      >格距
      <input
        type="number"
        min="0"
        max="100"
        aria-label="切格间距"
        :disabled="applying"
        :value="composition.splitGap"
        @input="setGap"
        @change="setGap"
        @keydown.enter.stop.prevent="confirm"
      />
      px
    </label>
    <span
      v-if="division?.plan"
      class="piece-size"
    >
      {{ mode === 'rows' ? '高' : '宽' }} {{ Number(division.plan.size.toFixed(1)) }} px
    </span>
    <span
      v-else-if="mode === 'free'"
      class="piece-size"
      >Shift 限制方向</span
    >
    <span class="board-bar-divider" />
    <button
      v-if="mode !== 'free'"
      :disabled="applying"
      aria-label="取消切分"
      data-tooltip="取消切分"
      data-shortcut="Esc"
      @click="emit('close')"
    >
      <X :size="16" />
    </button>
    <button
      class="finish-composition"
      :disabled="!!division?.failure || state?.busy || applying"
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
<style scoped lang="less">
.split-bar .split-count {
  width: 25px;
}

.split-bar input:focus {
  background: var(--surface-raised);
  border-color: var(--line);
  outline: none;
}

.split-bar .text-control {
  gap: 5px;
}

.split-bar label,
.piece-size {
  margin-inline: 4px;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-muted);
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
</style>
