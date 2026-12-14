<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useCurrentRow } from '../board/use-current-row'
import { BookOpenText, ListOrdered, RotateCcw, X } from 'lucide-vue-next'
import { balloonPreferences, type Asset, type Page } from '../../../shared/model'
import { isLayerLocked } from '../../../shared/layers'
import { readingPanels, type Direction } from '../../../shared/panel-order'
import { scriptEntries } from '../../../shared/script-lines'
import { useAnimatedDialog } from '../backdrop-close'
import { planScriptLines } from '../board/script-plan'
import { cloneEditorSnapshot, error, execute, notifyUndo, state } from '../editor'
import AppSelect from './AppSelect.vue'
import PanelMap from './PanelMap.vue'
import ScriptLineHandles from './ScriptLineHandles.vue'

const props = defineProps<{
  page: Page
  assets: Asset[]
  direction: Direction
  initialId?: string
  initialOffset?: number
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLOListElement>()
const reveal = useCurrentRow(list)
const close = useAnimatedDialog(dialog, () => emit('close'))
const committing = ref(false)
const failure = ref('')
const revision = state.value?.project.revision
const paper = cloneEditorSnapshot(props.page)
const stale = computed(
  () =>
    !committing.value && (props.page.id !== paper.id || state.value?.project.revision !== revision),
)
const frames = readingPanels(paper, props.direction)
const choices = frames.flatMap((p, i) =>
  isLayerLocked(paper.layers, p) ? [] : [{ value: p.id, label: '第 ' + (i + 1) + ' 格' }],
)
const options = [{ value: '', label: '暂不放入' }, ...choices]
const lines = scriptEntries(paper).filter((line) => !line.placed)
const active = ref(0)
const hidden = ref(false)
const vertical = ref(!!balloonPreferences().vertical)
const perFrame = ref(1)
const handles = ref<InstanceType<typeof ScriptLineHandles>>()
const dragging = ref<number>()
const offsets = ref<Record<number, { x: number; y: number }>>({})
const indices = new Map(lines.map((line, i) => [line.from, i]))
const first = ref(
  choices.find((c) => c.value === props.initialId)?.value ?? choices[0]?.value ?? '',
)
const assignments = ref<string[]>([])
function distribute(count: number) {
  failure.value = ''
  offsets.value = {}
  perFrame.value = count
  const start = Math.max(
    0,
    choices.findIndex((c) => c.value === first.value),
  )
  assignments.value = lines.map((_, i) => choices[start + Math.floor(i / count)]?.value ?? '')
  select(0)
}
function clear() {
  perFrame.value = 0
  offsets.value = {}
  failure.value = ''
  assignments.value = lines.map(() => '')
  select(0)
}
function select(i: number) {
  active.value = i
  reveal()
}
function assign(id: string) {
  if (!choices.some((c) => c.value === id)) {
    failure.value = '这格已锁定，请选择其他画格'
    return
  }
  perFrame.value = 0
  delete offsets.value[active.value]
  failure.value = ''
  assignments.value[active.value] = id
  if (active.value + 1 < lines.length) select(active.value + 1)
}
function chooseLine(i: number, id: string) {
  perFrame.value = 0
  delete offsets.value[i]
  failure.value = ''
  assignments.value[i] = id
  select(i)
}
function setStart(id: string) {
  first.value = id
  distribute(perFrame.value || 1)
}
function drop(from: number, id: string, point: { x: number; y: number }) {
  const index = indices.get(from)
  if (index === undefined) return
  if (!choices.some((c) => c.value === id)) {
    failure.value = '这格已锁定，已保留原位置'
    return
  }
  failure.value = ''
  if (assignments.value[index] !== id) perFrame.value = 0
  offsets.value[index] = point
  assignments.value[index] = id
}
const plan = computed(() =>
  planScriptLines(
    paper,
    lines.flatMap((row, i) => {
      const panelId = assignments.value[i]
      return panelId ? [{ row, panelId, point: offsets.value[i] }] : []
    }),
    props.direction,
    vertical.value,
  ),
)
const preview = computed(() => ({
  ...paper,
  layers: [
    ...paper.layers,
    ...plan.value.entries.filter((e) => e.link.anchor.at !== dragging.value).map((e) => e.layer),
  ],
}))
const count = computed(() => plan.value.entries.length)
const canApply = computed(
  () =>
    dragging.value === undefined &&
    !state.value?.busy &&
    !committing.value &&
    !stale.value &&
    count.value > 0 &&
    !plan.value.failed.size,
)
const hint = computed(() => {
  if (stale.value) return '原稿已变化，请关闭后重新编排'
  if (failure.value) return failure.value
  if (!choices.length) return '请先绘制或解锁画格'
  if (plan.value.failed.size) return plan.value.failed.size + ' 句未能放入，请换格或选「暂不放入」'
  return '本次放入 ' + count.value + ' 句，余下 ' + (lines.length - count.value) + ' 句'
})
function keydown(e: KeyboardEvent) {
  if (dragging.value !== undefined) {
    if (e.key === 'Escape') handles.value?.cancel()
    e.preventDefault()
    return
  }
  if (e.isComposing || e.altKey) return
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void apply()
  else if (e.ctrlKey || e.metaKey) return
  else if (e.key === 'ArrowDown' && active.value + 1 < lines.length) select(active.value + 1)
  else if (e.key === 'ArrowUp' && active.value > 0) select(active.value - 1)
  else if (e.key === 'Backspace' || e.key === 'Delete') chooseLine(active.value, '')
  else if (/^[1-9]$/u.test(e.key) && frames[Number(e.key) - 1]) assign(frames[Number(e.key) - 1].id)
  else return
  e.preventDefault()
}
async function apply() {
  if (!canApply.value) return
  committing.value = true
  try {
    const entries = plan.value.entries
    await execute({ type: 'story.place-batch', pageId: paper.id, entries }, revision)
    if (error.value) {
      failure.value = error.value
      return
    }
    notifyUndo(
      '已将 ' +
        entries.length +
        ' 句台词放入 ' +
        new Set(entries.map((entry) => entry.layer.parentId)).size +
        ' 格',
    )
    close()
  } finally {
    committing.value = false
  }
}
onMounted(() => {
  distribute(1)
  if (props.initialOffset !== undefined) select(indices.get(props.initialOffset) ?? 0)
  dialog.value?.showModal()
  dialog.value?.focus()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="paper-dialog script-layout"
    tabindex="-1"
    aria-label="剧本上页"
    @keydown.stop="keydown"
    @cancel.prevent="!committing && close()"
    @contextmenu.prevent
  >
    <header>
      <BookOpenText :size="18" />
      <h2>剧本上页</h2>
      <span>{{ paper.name }} · {{ lines.length }} 句待放入</span>
      <div
        class="segmented"
        role="group"
        aria-label="文字方向"
      >
        <button
          :aria-pressed="!vertical"
          @click="vertical = false"
        >
          横排
        </button>
        <button
          :aria-pressed="vertical"
          @click="vertical = true"
        >
          竖排
        </button>
      </div>
      <button
        aria-label="关闭"
        class="icon-button"
        :disabled="committing"
        @click="close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section>
        <PanelMap
          :page="preview"
          :assets="assets"
          :panels="frames"
          :active="assignments[active]"
          preview
          :numbers-hidden="hidden || dragging !== undefined"
          @choose="assign($event.id)"
        >
          <ScriptLineHandles
            ref="handles"
            :page="paper"
            :frames="frames"
            :entries="plan.entries"
            :active="hidden ? undefined : lines[active]?.from"
            :disabled="committing || stale"
            @select="select(indices.get($event) ?? active)"
            @dragging="dragging = $event"
            @drop="drop"
          />
        </PanelMap>
        <div class="numbering">
          <button
            :aria-pressed="!hidden"
            @click="hidden = !hidden"
          >
            <ListOrdered :size="14" />画格编号
          </button>
          <p>点击画格放入当前句，拖动新台词调整位置</p>
        </div>
      </section>
      <aside>
        <div class="arrange">
          <AppSelect
            v-if="choices.length"
            aria-label="按读序分配的起始格"
            :model-value="first"
            :options="choices.map((c) => ({ ...c, label: '从' + c.label + '起' }))"
            @update:model-value="setStart"
          />
          <span v-else>没有可用画格</span>
          <div
            class="segmented"
            role="group"
            aria-label="每格台词数"
          >
            <button
              v-for="n in [1, 2, 3]"
              :key="n"
              :aria-pressed="n === perFrame"
              @click="distribute(n)"
            >
              每格 {{ n }} 句
            </button>
          </div>
        </div>
        <ol
          ref="list"
          aria-label="待上页台词"
        >
          <li
            v-for="(line, i) of lines"
            :key="line.from"
            :aria-current="i === active"
          >
            <button
              class="line"
              @click="select(i)"
            >
              <strong>{{ i + 1 }} · {{ line.speaker || '对白' }}</strong>
              <span>{{ line.text }}</span>
              <small
                v-if="plan.failed.has(line.from)"
                class="warning"
                >{{ plan.failed.get(line.from) }}</small
              >
            </button>
            <AppSelect
              :aria-label="'第 ' + (i + 1) + ' 句放入位置'"
              :model-value="assignments[i] ?? ''"
              :options="options"
              @update:model-value="chooseLine(i, $event)"
            />
          </li>
        </ol>
        <p>↑ ↓ 切换台词，数字键 1–9 指定画格。可用退格键跳过当前句。已有台词和锁定画格保持原样。</p>
      </aside>
    </div>
    <footer>
      <button
        :disabled="committing"
        @click="clear"
      >
        <RotateCcw :size="14" />清空分配
      </button>
      <span
        role="status"
        :class="{ warning: stale || failure || plan.failed.size }"
        >{{ hint }}</span
      >
      <button
        :disabled="committing"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary"
        :disabled="!canApply"
        title="放入台词（Ctrl+Enter）"
        @click="apply"
      >
        放入 {{ count }} 句
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.script-layout {
  width: min(1060px, 94vw);
}

.script-layout .order-body {
  grid-template-columns: minmax(0, 1fr) clamp(360px, 40%, 440px);
}

.numbering,
.arrange {
  display: flex;
  align-items: center;
  gap: 10px;
  justify-content: space-between;
}

.numbering {
  justify-content: center;
  flex-wrap: wrap;
}

.arrange span {
  font-weight: 600;
}

.arrange > :first-child {
  flex: 1;
  min-width: 0;
}

.arrange .segmented button {
  padding-inline: 6px;
  white-space: nowrap;
}

li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 114px;
  gap: 10px;
  padding: 10px;
}

.line {
  display: grid;
  justify-content: stretch;
  min-width: 0;
  gap: 4px;
  text-align: left;
  white-space: normal;
  background: transparent;
  border: 0;
  padding: 0;
}

.line strong {
  font-size: 12px;
  color: var(--text-muted);
}

.line span {
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.line small {
  font-size: 12px;
}

.script-layout button:focus-visible {
  outline: 1px solid var(--board-selection);
  outline-offset: -2px;
}
</style>
