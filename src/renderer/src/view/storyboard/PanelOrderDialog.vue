<template>
  <dialog
    ref="dialog"
    class="view--panel-order-dialog panel-order-dialog paper-dialog dialog-panel"
    tabindex="-1"
    aria-label="画格读序"
    @keydown.stop="handleKey"
    @cancel.prevent="requestCancel"
    @contextmenu.prevent
  >
    <header class="section-heading-row">
      <ListOrdered :size="18" />
      <h2 class="section-title">画格读序</h2>
      <span class="item-text">{{ paper.name }}</span>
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
          :page="paper"
          :assets="assets"
          :panels="panels"
          :active="activeId"
          :sequence="sequence"
          @choose="choose"
        />
        <p
          v-if="isMarking"
          class="desc-text"
          aria-live="polite"
        >
          请点选第 {{ sequence.length + 1 }} 格 · 还剩 {{ panels.length - sequence.length }} 格
        </p>
        <p
          v-else
          class="desc-text"
        >
          {{ direction === 'rtl' ? '从右向左' : '从左向右' }} · {{ panels.length }} 格 ·
          {{ kind === 'automatic' ? '将随版面自动排序' : '点击画格查看位置' }}
        </p>
      </section>
      <aside class="side-content">
        <div class="order-tools">
          <button
            class="control-btn"
            :disabled="!panels.length || isCommitting"
            @click="start"
          >
            <MousePointer2 :size="14" />{{ isMarking ? '重新点选' : '依次点选' }}
          </button>
          <button
            v-if="isMarking"
            class="control-btn"
            :disabled="!sequence.length"
            @click="back"
          >
            <CornerUpLeft :size="14" />退一格
          </button>
          <button
            v-else
            class="control-btn"
            :disabled="!panels.length || isCommitting"
            title="清除这些画格的手动序号，按当前书稿方向自动排序"
            @click="automatic"
          >
            按版面排序
          </button>
        </div>
        <ol
          ref="list"
          class="sequence-list"
        >
          <li
            v-for="(id, i) in sequence"
            :key="id"
            class="list-item"
            :aria-current="activeId === id"
          >
            <button
              class="record control-btn"
              type="button"
              :aria-pressed="activeId === id"
              :title="byId.get(id)?.name"
              @click="select(id)"
            >
              <strong class="emphasis-text">{{ i + 1 }}</strong>
              <span class="item-text"
                >{{ byId.get(id)?.name
                }}<small
                  v-if="summaries.get(id)"
                  class="tip-text"
                  >{{ summaries.get(id) }}</small
                ></span
              >
              <LockKeyhole
                v-if="locked.has(id)"
                :size="13"
              />
            </button>
            <button
              class="icon-button control-btn"
              :aria-label="'上移第 ' + (i + 1) + ' 格'"
              title="上移（Shift+↑）"
              :disabled="i === 0"
              @click.stop="move(i, -1)"
            >
              <ArrowUp :size="14" />
            </button>
            <button
              class="icon-button control-btn"
              :aria-label="'下移第 ' + (i + 1) + ' 格'"
              title="下移（Shift+↓）"
              :disabled="i === sequence.length - 1"
              @click.stop="move(i, 1)"
            >
              <ArrowDown :size="14" />
            </button>
          </li>
          <li
            v-if="!sequence.length"
            class="empty list-item"
          >
            {{ panels.length ? '从左侧原稿点选第一格' : '本页没有可见画格' }}
          </li>
        </ol>
        <p class="desc-text">
          {{
            isMarking
              ? '按阅读顺序点选画格，按退格键撤回上一步。'
              : '用 ↑ ↓ 浏览，Shift + ↑ ↓ 调整顺序。只更改读序，画面和图层位置保持原样。'
          }}
        </p>
      </aside>
    </div>
    <footer class="section-footer">
      <button
        class="control-btn"
        :disabled="isCommitting || (!isStale && kind === 'current')"
        @click="reset"
      >
        <RotateCcw :size="14" />{{ isStale ? '重新载入' : '还原' }}
      </button>
      <span
        class="item-text"
        role="status"
        :class="{ 'is-warning': isStale || !!blocked }"
        >{{ orderWarning }}</span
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
        @click="apply"
      >
        应用读序
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 展示和调整单页的画格阅读顺序，确认后将结果提交给编辑器。 */
import { computed, onMounted, ref, shallowRef } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  CornerUpLeft,
  ListOrdered,
  LockKeyhole,
  MousePointer2,
  RotateCcw,
  X,
} from 'lucide-vue-next'

import { useCurrentRow } from '@/renderer/src/hook/workspace'
import { isLayerLocked } from '@/shared/layer/layers'
import type { Layer, Page, Asset } from '@/shared/model'
import { panelReadingOrder, readingPanels, type Direction } from '@/shared/panel/panel-order'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import {
  cloneEditorSnapshot,
  state,
  commandService,
  editorFeedback,
} from '@/renderer/src/service/editor'

import PanelMap from './PanelMap.vue'

const props = defineProps<{
  page: Page
  assets: Asset[]
  direction: Direction
  initialId?: string
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLOListElement>()
const reveal = useCurrentRow(list)
const close = useAnimatedDialog(dialog, () => emit('close'))
const isCommitting = ref(false)
const paper = shallowRef(cloneEditorSnapshot(props.page))
const revision = ref(state.value?.project.revision)
const panels = computed(() => readingPanels(paper.value, props.direction))
const current = computed(() => panels.value.map((p) => p.id))
const byId = computed(() => new Map(panels.value.map((p) => [p.id, p])))
const locked = computed(
  () => new Set(panels.value.filter((p) => isLayerLocked(paper.value.layers, p)).map((p) => p.id)),
)
const summaries = computed(() => {
  const descriptions = new Map<string, string>()
  for (const layer of paper.value.layers) {
    if (layer.kind === 'panel' && layer.prompt.trim()) {
      descriptions.set(layer.id, layer.prompt.trim())
    }
    if (
      (layer.kind === 'balloon' || layer.kind === 'text') &&
      layer.parentId &&
      layer.visible &&
      !layer.draft &&
      layer.text.trim() &&
      !descriptions.has(layer.parentId)
    ) {
      descriptions.set(layer.parentId, layer.text.trim())
    }
  }
  return descriptions
})
const sequence = ref([...current.value])
const activeId = ref<string | undefined>(
  props.initialId && byId.value.has(props.initialId) ? props.initialId : current.value[0],
)
const kind = ref<'current' | 'automatic' | 'manual'>('current')
const isMarking = computed(() => sequence.value.length < panels.value.length)
const changes = computed(() =>
  sequence.value.filter(
    (id, index) =>
      (byId.value.get(id)?.readingOrder ?? null) !==
      (kind.value === 'automatic' ? null : index + 1),
  ),
)
const isStale = computed(
  () =>
    !isCommitting.value &&
    (revision.value !== state.value?.project.revision || props.page.id !== paper.value.id),
)
const blocked = computed(() =>
  kind.value === 'current' ? undefined : changes.value.find((id) => locked.value.has(id)),
)
const canApply = computed(
  () =>
    kind.value !== 'current' &&
    !isMarking.value &&
    changes.value.length &&
    !blocked.value &&
    !isStale.value &&
    !state.value?.busy &&
    !isCommitting.value,
)
const select = (id?: string) => {
  activeId.value = id
  if (id) {
    reveal()
  }
}
const reset = () => {
  if (isStale.value) {
    paper.value = cloneEditorSnapshot(props.page)
    revision.value = state.value?.project.revision
  }
  sequence.value = [...current.value]
  kind.value = 'current'
  select(sequence.value[0])
}
const start = () => {
  sequence.value = []
  kind.value = 'manual'
  select()
}
const automatic = () => {
  sequence.value = panelReadingOrder({
    panels: panels.value,
    direction: props.direction,
    isByLayout: true,
  }).map((p) => p.id)
  kind.value = 'automatic'
  select(sequence.value[0])
}
const choose = (panel: Layer) => {
  if (isMarking.value && !sequence.value.includes(panel.id)) {
    sequence.value.push(panel.id)
  }
  select(panel.id)
}
const back = () => {
  if (kind.value !== 'manual' || !sequence.value.length) return
  sequence.value.pop()
  select(sequence.value.at(-1))
}
const move = (index: number, delta: number) => {
  if (index < 0 || index + delta < 0 || index + delta >= sequence.value.length) return
  const [id] = sequence.value.splice(index, 1)
  sequence.value.splice(index + delta, 0, id)
  kind.value = 'manual'
  select(id)
}
const apply = async () => {
  if (!canApply.value) return
  isCommitting.value = true
  try {
    const isFollowing = kind.value === 'automatic'
    const operationResult = await commandService.execute(
      {
        type: 'panel.order',
        pageId: paper.value.id,
        ids: [...sequence.value],
        automatic: isFollowing,
      },
      revision.value,
    )
    if (!operationResult.success) return
    editorFeedback.notifyUndo(
      isFollowing
        ? '本页画格将随版面自动排序'
        : '已更新本页 ' + sequence.value.length + ' 格的读序',
    )
    revision.value = state.value?.project.revision
    close()
  } finally {
    isCommitting.value = false
  }
}
const handleKey = (event: KeyboardEvent) => {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
  if (event.key === 'Backspace') {
    back()
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const delta = event.key === 'ArrowDown' ? 1 : -1
    const index = sequence.value.indexOf(activeId.value ?? '')
    if (event.shiftKey) {
      move(index, delta)
    } else if (sequence.value[index + delta]) {
      select(sequence.value[index + delta])
    }
  } else if (
    event.key === 'Enter' &&
    !(event.target instanceof HTMLElement && event.target.closest('button:focus-visible'))
  ) {
    void apply()
  } else {
    return
  }
  event.preventDefault()
}
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.focus()
  select(activeId.value)
})

const orderWarning = computed(() => {
  if (isStale.value) return '原稿已变化，请重新载入。'
  return blocked.value ? '请先解锁「' + byId.value.get(blocked.value)?.name + '」' : ''
})

const requestCancel = createCancelHandler(isCommitting, close)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--panel-order-dialog) {
  .order-tools {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  :where(.order-tools) .control-btn {
    flex: 1;
  }

  .list-item .control-btn {
    border: 0;
    background: transparent;
  }

  &.panel-order-dialog .control-btn:focus-visible {
    outline: 1px solid var(--board-selection);
    outline-offset: -2px;
  }

  .record {
    justify-content: flex-start;
    gap: 10px;
    flex: 1;
    min-width: 0;
    padding: 0 5px;
    text-align: left;
  }

  .record .emphasis-text {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #17181b;
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .record .item-text,
  .tip-text {
    display: block;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tip-text {
    margin-top: 3px;
    font-weight: 400;
    color: var(--text-muted);
  }

  .list-item[aria-current='true'] .emphasis-text {
    background: #f0f0f3;
    color: #202026;
  }

  .empty {
    justify-content: center;
    height: 100%;
    color: var(--text-muted);
  }
}
</style>
