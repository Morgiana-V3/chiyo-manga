<template>
  <dialog
    ref="dialog"
    class="view--script-layout-dialog paper-dialog script-layout dialog-panel"
    tabindex="-1"
    aria-label="剧本上页"
    @keydown.stop="keydown"
    @cancel.prevent="requestCancel"
    @contextmenu.prevent
  >
    <header class="section-heading-row">
      <BookOpenText :size="18" />
      <h2 class="section-title">剧本上页</h2>
      <span class="item-text">{{ paper.name }} · {{ lines.length }} 句待放入</span>
      <div
        class="segmented"
        role="group"
        aria-label="文字方向"
      >
        <button
          class="control-btn"
          :aria-pressed="!isVertical"
          @click="isVertical = false"
        >
          横排
        </button>
        <button
          class="control-btn"
          :aria-pressed="isVertical"
          @click="isVertical = true"
        >
          竖排
        </button>
      </div>
      <button
        aria-label="关闭"
        class="icon-button control-btn"
        :disabled="isCommitting"
        @click="close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section class="content-section">
        <PanelMap
          :page="preview"
          :assets="assets"
          :panels="frames"
          :active="assignments[active]"
          preview
          :numbers-hidden="isHidden || dragging !== undefined"
          @choose="assign($event.id)"
        >
          <ScriptLineHandles
            ref="handles"
            :page="paper"
            :frames="frames"
            :entries="plan.entries"
            :active="isHidden ? undefined : lines[active]?.from"
            :disabled="isCommitting || isStale"
            @select="selectLine"
            @dragging="dragging = $event"
            @drop="drop"
          />
        </PanelMap>
        <div class="numbering">
          <button
            class="control-btn"
            :aria-pressed="!isHidden"
            @click="isHidden = !isHidden"
          >
            <ListOrdered :size="14" />画格编号
          </button>
          <p class="desc-text">点击画格放入当前句，拖动新台词调整位置</p>
        </div>
      </section>
      <aside class="side-content">
        <div class="arrange">
          <Dropdown
            v-if="choices.length"
            aria-label="按读序分配的起始格"
            :model-value="first"
            :options="choices.map((c) => ({ ...c, label: '从' + c.label + '起' }))"
            @update:model-value="setStart"
          />
          <span
            v-else
            class="item-text"
            >没有可用画格</span
          >
          <div
            class="segmented"
            role="group"
            aria-label="每格台词数"
          >
            <button
              v-for="n in [1, 2, 3]"
              :key="n"
              class="control-btn"
              :aria-pressed="n === perFrame"
              @click="distribute(n)"
            >
              每格 {{ n }} 句
            </button>
          </div>
        </div>
        <ol
          ref="list"
          class="sequence-list"
          aria-label="待上页台词"
        >
          <li
            v-for="(line, i) of lines"
            :key="line.from"
            class="list-item"
            :aria-current="i === active"
          >
            <button
              class="line control-btn"
              @click="select(i)"
            >
              <strong class="emphasis-text">{{ i + 1 }} · {{ line.speaker || '对白' }}</strong>
              <span class="item-text">{{ line.text }}</span>
              <small
                v-if="plan.failed.has(line.from)"
                class="warning tip-text"
                >{{ plan.failed.get(line.from) }}</small
              >
            </button>
            <Dropdown
              :aria-label="'第 ' + (i + 1) + ' 句放入位置'"
              :model-value="assignments[i] ?? ''"
              :options="options"
              @update:model-value="chooseLine(i, $event)"
            />
          </li>
        </ol>
        <p class="desc-text">
          ↑ ↓ 切换台词，数字键 1–9 指定画格。可用退格键跳过当前句。已有台词和锁定画格保持原样。
        </p>
      </aside>
    </div>
    <footer class="section-footer">
      <button
        class="control-btn"
        :disabled="isCommitting"
        @click="clear"
      >
        <RotateCcw :size="14" />清空分配
      </button>
      <span
        class="item-text"
        role="status"
        :class="{ 'is-warning': isStale || failure || plan.failed.size }"
        >{{ hint }}</span
      >
      <button
        class="control-btn"
        :disabled="isCommitting"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary control-btn"
        :disabled="!canApply"
        title="放入台词（Ctrl+Enter）"
        @click="apply"
      >
        放入 {{ count }} 句
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 按剧本段落规划分页与画格，预览并调整分段后生成对应画页。 */
import { computed, onMounted, ref } from 'vue'
import { BookOpenText, ListOrdered, RotateCcw, X } from 'lucide-vue-next'

import { useCurrentRow } from '@/renderer/src/hook/workspace'
import { balloonPreferences, type Asset, type Page } from '@/shared/model'
import { isLayerLocked } from '@/shared/layer/layers'
import { readingPanels, type Direction } from '@/shared/panel/panel-order'
import { scriptEntries } from '@/shared/script/script-lines'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { planScriptLines } from '@/renderer/src/service/script'
import {
  cloneEditorSnapshot,
  state,
  commandService,
  editorFeedback,
} from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import PanelMap from '@/renderer/src/view/storyboard/PanelMap.vue'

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
const isCommitting = ref(false)
const failure = ref('')
const revision = state.value?.project.revision
const paper = cloneEditorSnapshot(props.page)
const isStale = computed(
  () =>
    !isCommitting.value &&
    (props.page.id !== paper.id || state.value?.project.revision !== revision),
)
const frames = readingPanels(paper, props.direction)
const choices = frames.flatMap((p, i) =>
  isLayerLocked(paper.layers, p) ? [] : [{ value: p.id, label: '第 ' + (i + 1) + ' 格' }],
)
const options = [{ value: '', label: '暂不放入' }, ...choices]
const lines = scriptEntries(paper).filter((line) => !line.placed)
const active = ref(0)
const isHidden = ref(false)
const isVertical = ref(!!balloonPreferences().vertical)
const perFrame = ref(1)
const handles = ref<InstanceType<typeof ScriptLineHandles>>()
const dragging = ref<number>()
const offsets = ref<Record<number, { x: number; y: number }>>({})
const indices = new Map(lines.map((line, i) => [line.from, i]))
const first = ref(
  choices.find((c) => c.value === props.initialId)?.value ?? choices[0]?.value ?? '',
)
const assignments = ref<string[]>([])
const distribute = (count: number) => {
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
const clear = () => {
  perFrame.value = 0
  offsets.value = {}
  failure.value = ''
  assignments.value = lines.map(() => '')
  select(0)
}
const select = (i: number) => {
  active.value = i
  reveal()
}
const assign = (id: string) => {
  if (!choices.some((c) => c.value === id)) {
    failure.value = '这格已锁定，请选择其他画格'
    return
  }
  perFrame.value = 0
  delete offsets.value[active.value]
  failure.value = ''
  assignments.value[active.value] = id
  if (active.value + 1 < lines.length) {
    select(active.value + 1)
  }
}
const chooseLine = (i: number, id: string) => {
  perFrame.value = 0
  delete offsets.value[i]
  failure.value = ''
  assignments.value[i] = id
  select(i)
}
const setStart = (id: string) => {
  first.value = id
  distribute(perFrame.value || 1)
}
const drop = (from: number, id: string, point: { x: number; y: number }) => {
  const index = indices.get(from)
  if (index === undefined) return
  if (!choices.some((c) => c.value === id)) {
    failure.value = '这格已锁定，已保留原位置'
    return
  }
  failure.value = ''
  if (assignments.value[index] !== id) {
    perFrame.value = 0
  }
  offsets.value[index] = point
  assignments.value[index] = id
}
const plan = computed(() =>
  planScriptLines({
    page: paper,
    requests: lines.flatMap((row, i) => {
      const panelId = assignments.value[i]
      return panelId ? [{ row, panelId, point: offsets.value[i] }] : []
    }),
    direction: props.direction,
    isVertical: isVertical.value,
  }),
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
    !isCommitting.value &&
    !isStale.value &&
    count.value > 0 &&
    !plan.value.failed.size,
)
const hint = computed(() => {
  if (isStale.value) return '原稿已变化，请关闭后重新编排'
  if (failure.value) return failure.value
  if (!choices.length) return '请先绘制或解锁画格'
  if (plan.value.failed.size) return plan.value.failed.size + ' 句未能放入，请换格或选「暂不放入」'
  return '本次放入 ' + count.value + ' 句，余下 ' + (lines.length - count.value) + ' 句'
})
const keydown = (e: KeyboardEvent) => {
  if (dragging.value !== undefined) {
    if (e.key === 'Escape') {
      handles.value?.cancel()
    }
    e.preventDefault()
    return
  }
  if (e.isComposing || e.altKey) return
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    void apply()
  } else if (e.ctrlKey || e.metaKey) {
    return
  } else if (e.key === 'ArrowDown' && active.value + 1 < lines.length) {
    select(active.value + 1)
  } else if (e.key === 'ArrowUp' && active.value > 0) {
    select(active.value - 1)
  } else if (e.key === 'Backspace' || e.key === 'Delete') {
    chooseLine(active.value, '')
  } else if (/^[1-9]$/u.test(e.key) && frames[Number(e.key) - 1]) {
    assign(frames[Number(e.key) - 1].id)
  } else {
    return
  }
  e.preventDefault()
}
const apply = async () => {
  if (!canApply.value) return
  isCommitting.value = true
  try {
    const entries = plan.value.entries
    const operationResult = await commandService.execute(
      { type: 'story.place-batch', pageId: paper.id, entries },
      revision,
    )
    if (!operationResult.success) {
      failure.value = operationResult.message
      return
    }
    editorFeedback.notifyUndo(
      '已将 ' +
        entries.length +
        ' 句台词放入 ' +
        new Set(entries.map((entry) => entry.layer.parentId)).size +
        ' 格',
    )
    close()
  } finally {
    isCommitting.value = false
  }
}
onMounted(() => {
  distribute(1)
  if (props.initialOffset !== undefined) {
    select(indices.get(props.initialOffset) ?? 0)
  }
  dialog.value?.showModal()
  dialog.value?.focus()
})

const requestCancel = createCancelHandler(isCommitting, close)

const selectLine = (from: number) => select(indices.get(from) ?? active.value)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--script-layout-dialog) {
  &.script-layout {
    width: min(1060px, 94vw);
  }

  &.script-layout .order-body {
    grid-template-columns: minmax(0, 1fr) clamp(360px, 40%, 440px);
  }

  .numbering,
  .arrange {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .numbering {
    flex-wrap: wrap;
    justify-content: center;
  }

  .arrange .item-text {
    font-weight: 600;
  }

  .arrange > :first-child {
    flex: 1;
    min-width: 0;
  }

  .arrange .segmented .control-btn {
    padding-inline: 6px;
    white-space: nowrap;
  }

  .list-item {
    display: grid;
    gap: 10px;
    grid-template-columns: minmax(0, 1fr) 114px;
    padding: 10px;
  }

  .line {
    display: grid;
    justify-content: stretch;
    gap: 4px;
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    text-align: left;
    white-space: normal;
  }

  .line .emphasis-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .line .item-text {
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .line .tip-text {
    font-size: 12px;
  }

  &.script-layout .control-btn:focus-visible {
    outline: 1px solid var(--board-selection);
    outline-offset: -2px;
  }
}
</style>
