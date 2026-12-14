<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useCurrentRow } from '../board/use-current-row'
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
import { isLayerLocked } from '../../../shared/layers'
import type { Layer, Page, Asset } from '../../../shared/model'
import { panelReadingOrder, readingPanels, type Direction } from '../../../shared/panel-order'
import { useAnimatedDialog } from '../backdrop-close'
import { cloneEditorSnapshot, error, execute, notifyUndo, state } from '../editor'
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
const committing = ref(false)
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
    if (layer.kind === 'panel' && layer.prompt.trim())
      descriptions.set(layer.id, layer.prompt.trim())
    if (
      (layer.kind === 'balloon' || layer.kind === 'text') &&
      layer.parentId &&
      layer.visible &&
      !layer.draft &&
      layer.text.trim() &&
      !descriptions.has(layer.parentId)
    )
      descriptions.set(layer.parentId, layer.text.trim())
  }
  return descriptions
})
const sequence = ref([...current.value])
const activeId = ref<string | undefined>(
  props.initialId && byId.value.has(props.initialId) ? props.initialId : current.value[0],
)
const kind = ref<'current' | 'automatic' | 'manual'>('current')
const marking = computed(() => sequence.value.length < panels.value.length)
const changes = computed(() =>
  sequence.value.filter(
    (id, index) =>
      (byId.value.get(id)?.readingOrder ?? null) !==
      (kind.value === 'automatic' ? null : index + 1),
  ),
)
const stale = computed(
  () =>
    !committing.value &&
    (revision.value !== state.value?.project.revision || props.page.id !== paper.value.id),
)
const blocked = computed(() =>
  kind.value === 'current' ? undefined : changes.value.find((id) => locked.value.has(id)),
)
const canApply = computed(
  () =>
    kind.value !== 'current' &&
    !marking.value &&
    changes.value.length &&
    !blocked.value &&
    !stale.value &&
    !state.value?.busy &&
    !committing.value,
)
function select(id?: string) {
  activeId.value = id
  if (id) reveal()
}
function reset() {
  if (stale.value) {
    paper.value = cloneEditorSnapshot(props.page)
    revision.value = state.value?.project.revision
  }
  sequence.value = [...current.value]
  kind.value = 'current'
  select(sequence.value[0])
}
function start() {
  sequence.value = []
  kind.value = 'manual'
  select()
}
function automatic() {
  sequence.value = panelReadingOrder(panels.value, props.direction, true).map((p) => p.id)
  kind.value = 'automatic'
  select(sequence.value[0])
}
function choose(panel: Layer) {
  if (marking.value && !sequence.value.includes(panel.id)) sequence.value.push(panel.id)
  select(panel.id)
}
function back() {
  if (kind.value !== 'manual' || !sequence.value.length) return
  sequence.value.pop()
  select(sequence.value.at(-1))
}
function move(index: number, delta: number) {
  if (index < 0 || index + delta < 0 || index + delta >= sequence.value.length) return
  const [id] = sequence.value.splice(index, 1)
  sequence.value.splice(index + delta, 0, id)
  kind.value = 'manual'
  select(id)
}
async function apply() {
  if (!canApply.value) return
  committing.value = true
  try {
    const follow = kind.value === 'automatic'
    await execute(
      { type: 'panel.order', pageId: paper.value.id, ids: [...sequence.value], automatic: follow },
      revision.value,
    )
    if (error.value) return
    notifyUndo(
      follow ? '本页画格将随版面自动排序' : '已更新本页 ' + sequence.value.length + ' 格的读序',
    )
    revision.value = state.value?.project.revision
    close()
  } finally {
    committing.value = false
  }
}
function handleKey(event: KeyboardEvent) {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
  if (event.key === 'Backspace') back()
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const delta = event.key === 'ArrowDown' ? 1 : -1
    const index = sequence.value.indexOf(activeId.value ?? '')
    if (event.shiftKey) move(index, delta)
    else if (sequence.value[index + delta]) select(sequence.value[index + delta])
  } else if (
    event.key === 'Enter' &&
    !(event.target instanceof HTMLElement && event.target.closest('button:focus-visible'))
  )
    void apply()
  else return
  event.preventDefault()
}
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.focus()
  select(activeId.value)
})
</script>
<template>
  <dialog
    ref="dialog"
    class="panel-order-dialog paper-dialog"
    tabindex="-1"
    aria-label="画格读序"
    @keydown.stop="handleKey"
    @cancel.prevent="!committing && close()"
    @contextmenu.prevent
  >
    <header>
      <ListOrdered :size="18" />
      <h2>画格读序</h2>
      <span>{{ paper.name }}</span>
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
          :page="paper"
          :assets="assets"
          :panels="panels"
          :active="activeId"
          :sequence="sequence"
          @choose="choose"
        />
        <p
          v-if="marking"
          aria-live="polite"
        >
          请点选第 {{ sequence.length + 1 }} 格 · 还剩 {{ panels.length - sequence.length }} 格
        </p>
        <p v-else>
          {{ direction === 'rtl' ? '从右向左' : '从左向右' }} · {{ panels.length }} 格 ·
          {{ kind === 'automatic' ? '将随版面自动排序' : '点击画格查看位置' }}
        </p>
      </section>
      <aside>
        <div class="order-tools">
          <button
            :disabled="!panels.length || committing"
            @click="start"
          >
            <MousePointer2 :size="14" />{{ marking ? '重新点选' : '依次点选' }}
          </button>
          <button
            v-if="marking"
            :disabled="!sequence.length"
            @click="back"
          >
            <CornerUpLeft :size="14" />退一格
          </button>
          <button
            v-else
            :disabled="!panels.length || committing"
            title="清除这些画格的手动序号，按当前书稿方向自动排序"
            @click="automatic"
          >
            按版面排序
          </button>
        </div>
        <ol ref="list">
          <li
            v-for="(id, i) in sequence"
            :key="id"
            :aria-current="activeId === id"
            @click="select(id)"
          >
            <button
              class="record"
              :title="byId.get(id)?.name"
            >
              <strong>{{ i + 1 }}</strong>
              <span
                >{{ byId.get(id)?.name
                }}<small v-if="summaries.get(id)">{{ summaries.get(id) }}</small></span
              >
              <LockKeyhole
                v-if="locked.has(id)"
                :size="13"
              />
            </button>
            <button
              class="icon-button"
              :aria-label="'上移第 ' + (i + 1) + ' 格'"
              title="上移（Shift+↑）"
              :disabled="i === 0"
              @click.stop="move(i, -1)"
            >
              <ArrowUp :size="14" />
            </button>
            <button
              class="icon-button"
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
            class="empty"
          >
            {{ panels.length ? '从左侧原稿点选第一格' : '本页没有可见画格' }}
          </li>
        </ol>
        <p>
          {{
            marking
              ? '按阅读顺序点选画格，按退格键撤回上一步。'
              : '用 ↑ ↓ 浏览，Shift + ↑ ↓ 调整顺序。只更改读序，画面和图层位置保持原样。'
          }}
        </p>
      </aside>
    </div>
    <footer>
      <button
        :disabled="committing || (!stale && kind === 'current')"
        @click="reset"
      >
        <RotateCcw :size="14" />{{ stale ? '重新载入' : '还原' }}
      </button>
      <span
        role="status"
        :class="{ warning: stale || !!blocked }"
        >{{
          stale
            ? '原稿已变化，请重新载入。'
            : blocked
              ? '请先解锁「' + byId.get(blocked)?.name + '」'
              : ''
        }}</span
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
        @click="apply"
      >
        应用读序
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.order-tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

:where(.order-tools) button {
  flex: 1;
}

li button {
  background: transparent;
  border: 0;
}

.panel-order-dialog button:focus-visible {
  outline: 1px solid var(--board-selection);
  outline-offset: -2px;
}

.record {
  justify-content: flex-start;
  min-width: 0;
  text-align: left;
  padding: 0 5px;
  flex: 1;
  gap: 10px;
}

.record strong {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border-radius: 50%;
  width: 24px;
  height: 24px;
  font-size: 12px;
  background: #17181b;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.record span,
small {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

small {
  margin-top: 3px;
  font-weight: 400;
  color: var(--text-muted);
}

li[aria-current='true'] strong {
  background: #f0f0f3;
  color: #202026;
}

.empty {
  justify-content: center;
  height: 100%;
  color: var(--text-muted);
}
</style>
