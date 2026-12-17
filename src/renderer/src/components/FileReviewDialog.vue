<script setup lang="ts">
import { Check, ChevronRight, GitMerge, X } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import {
  groupFileChanges,
  type ChangeSide,
  type FileDecision,
  type FileReview,
} from '../../../shared/file-review'
import { useAnimatedDialog } from '../backdrop-close'

const props = defineProps<{ review: FileReview }>()
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLElement>()
const other = props.review.source === 'disk' ? '磁盘版' : 'Agent 版'
const sides = ['local', 'incoming'] as const
const names = { local: '窗口版', incoming: other }
const labels = {
  all: '全部',
  conflict: '需要选择',
  local: '仅窗口修改',
  incoming: props.review.source === 'disk' ? '仅磁盘修改' : '仅 Agent 修改',
  both: '改动相同',
}
const rows = props.review.changes.map((row, index) => ({ ...row, index }))
const conflicts = rows.filter((row) => row.side === 'conflict')
const filters = (['all', 'conflict', 'local', 'incoming', 'both'] as const)
  .map((id) => ({
    id,
    label: labels[id],
    count: id === 'all' ? rows.length : rows.filter((row) => row.side === id).length,
  }))
  .filter((tab) => tab.count)
const filter = ref<ChangeSide | 'all'>(
  conflicts.length && !props.review.blocked ? 'conflict' : 'all',
)
const mode = ref<'local' | 'incoming' | 'merge'>('merge')
const picks = ref<Record<number, 'local' | 'incoming'>>({})
const remaining = computed(() => conflicts.length - Object.keys(picks.value).length)
const matching = computed(() =>
  filter.value === 'all' ? rows : rows.filter((row) => row.side === filter.value),
)
const groups = computed(() => groupFileChanges(matching.value))
const grouped = computed(() => matching.value.length > 10)
const limit = ref(40)
const expanded = ref(new Set<string>())
const shown = ref(new Map<string, number>())
function toggle(name: string) {
  if (!expanded.value.delete(name)) expanded.value.add(name)
}
const primary = computed(() => {
  if (mode.value !== 'merge') return '采用' + names[mode.value]
  return props.review.blocked ? '请选择版本' : '合并保存'
})
const close = useAnimatedDialog(dialog, () => submit({ action: 'cancel' }))
function submit(choice: FileDecision) {
  window.chiyo.decideFile(props.review.ticket, choice)
}
function confirm() {
  const action = mode.value
  if (action === 'merge' && (remaining.value || props.review.blocked)) return
  close(() => submit(action === 'merge' ? { action, picks: { ...picks.value } } : { action }))
}
function chosen(row: (typeof rows)[number], side: 'local' | 'incoming') {
  if (mode.value !== 'merge') return mode.value === side
  return (
    row.side === 'both' ||
    row.side === side ||
    (row.side === 'conflict' && picks.value[row.index] === side)
  )
}
watch(
  groups,
  (next) => {
    limit.value = 40
    expanded.value.clear()
    shown.value.clear()
    if (next[0]?.priority === 0) expanded.value.add(next[0].name)
    if (list.value) list.value.scrollTop = 0
  },
  { immediate: true },
)
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="command-dialog file-review"
    aria-labelledby="review-title"
    @cancel.prevent="close()"
    @keydown.stop
    @contextmenu.stop
  >
    <header>
      <h2 id="review-title"><GitMerge :size="17" />对比保存</h2>
      <span class="book">{{ review.name }}</span>
      <button
        class="icon-button"
        aria-label="取消保存"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <div class="filters">
      <button
        v-for="tab in filters"
        :key="tab.id"
        :aria-pressed="filter === tab.id"
        @click="filter = tab.id"
      >
        {{ tab.label }} <span>{{ tab.count }}</span>
      </button>
    </div>
    <div
      ref="list"
      class="changes"
    >
      <div class="line headings">
        <span>修改位置</span>
        <span>窗口版 · {{ review.localPages }} 页</span>
        <span>{{ other }} · {{ review.incomingPages }} 页</span>
      </div>
      <section
        v-for="group in groups.slice(0, limit)"
        :key="group.name"
      >
        <button
          v-if="grouped"
          class="group-title"
          :aria-expanded="expanded.has(group.name)"
          @click="toggle(group.name)"
        >
          <ChevronRight :size="14" />
          <b>{{ group.name }}</b>
          <span>{{ group.summary }}</span>
          <small>{{ group.changes.length }} 项</small>
        </button>
        <template v-if="!grouped || expanded.has(group.name)">
          <div
            v-for="row in group.changes.slice(0, shown.get(group.name) ?? 60)"
            :key="row.index"
            class="line"
            :class="{ overlap: row.side === 'conflict' }"
          >
            <div class="where">
              <small>{{ row.location }}</small>
              <b>{{ row.field }}</b>
              <small
                v-if="row.side === 'conflict' && !review.blocked"
                class="original"
                :title="row.base"
                >原值　{{ row.base }}</small
              >
            </div>
            <template
              v-for="side in sides"
              :key="side"
            >
              <button
                v-if="row.side === 'conflict' && mode === 'merge' && !review.blocked"
                class="pick"
                :aria-pressed="picks[row.index] === side"
                :aria-label="
                  row.location + ' ' + row.field + ' 采用' + names[side] + ' ' + row[side]
                "
                @click="picks[row.index] = side"
              >
                <span class="marker"
                  ><Check
                    v-if="picks[row.index] === side"
                    :size="12"
                /></span>
                <span>{{ row[side] }}</span>
              </button>
              <span
                v-else
                class="content"
                :class="{ kept: chosen(row, side) }"
                >{{ row[side] }}</span
              >
            </template>
          </div>
          <button
            v-if="group.changes.length > (shown.get(group.name) ?? 60)"
            class="more"
            @click="shown.set(group.name, (shown.get(group.name) ?? 60) + 60)"
          >
            展开此组更多修改
          </button>
        </template>
      </section>
      <button
        v-if="groups.length > limit"
        class="more"
        @click="limit += 40"
      >
        继续查看 · 还剩 {{ groups.length - limit }} 组
      </button>
      <p v-if="!rows.length">两版画稿内容相同。</p>
    </div>
    <div
      class="hint"
      role="status"
    >
      <span v-if="review.blocked">{{ review.blocked }}</span>
      <span v-else-if="mode !== 'merge'"
        >将整份采用{{ names[mode] }}，另一版保留在本机备份中。</span
      >
      <span v-else-if="remaining">还有 {{ remaining }} 处需要点选一侧，其余修改将自动合并。</span>
      <span v-else>两边独立的修改都会保留。相同的修改只保存一次。</span>
      <small :title="review.backupDirectory">保存前备份双方原稿</small>
    </div>
    <footer>
      <div
        class="segmented"
        role="group"
        aria-label="保存方式"
      >
        <button
          :aria-pressed="mode === 'merge' && !review.blocked"
          :disabled="!!review.blocked"
          @click="mode = 'merge'"
        >
          合并双方
        </button>
        <button
          v-for="side in sides"
          :key="side"
          :aria-pressed="mode === side"
          @click="mode = side"
        >
          只用{{ names[side] }}
        </button>
      </div>
      <div class="actions">
        <button @click="close()">取消</button>
        <button
          class="primary"
          :disabled="mode === 'merge' && (!!remaining || !!review.blocked)"
          @click="confirm"
        >
          {{ primary }}
        </button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped lang="less">
.file-review[open] {
  width: min(890px, 94vw);
  max-height: min(82vh, 800px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.file-review header,
.filters,
footer,
.actions,
h2,
.hint {
  display: flex;
  align-items: center;
  gap: 8px;
}

.file-review header {
  padding: 14px 18px;
}

h2 svg,
.original {
  color: var(--accent);
}

.book {
  flex: 1;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.filters,
footer,
.hint {
  padding: 12px 18px;
  flex-wrap: wrap;
}

.filters button {
  background: transparent;
  border-color: transparent;
  color: var(--text-muted);
}

.filters button[aria-pressed='true'] {
  background: var(--accent-soft);
  color: var(--accent);
}

.filters span {
  font-variant-numeric: tabular-nums;
}

.changes {
  overflow: auto;
  border-block: 1px solid var(--line);
  min-height: 84px;
  font-size: 13px;
  line-height: 1.6;
  user-select: text;
}

.line {
  display: grid;
  grid-template-columns: minmax(130px, 1.05fr) repeat(2, minmax(0, 1.5fr));
  gap: 12px;
  padding: 10px 18px;
  overflow-wrap: anywhere;
}

section + section,
.group-title + .line,
.line + .line {
  border-top: 1px solid var(--line);
}

.group-title {
  width: 100%;
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  background: transparent;
  border: none;
  border-radius: 0;
  text-align: left;
  overflow-wrap: anywhere;
}

.group-title span {
  font-size: 12px;
  color: var(--text-muted);
}

.group-title[aria-expanded='true'] svg {
  transform: rotate(90deg);
  color: var(--accent);
}

.headings {
  position: sticky;
  top: 0;
  background: var(--surface-sunken);
  color: var(--text-muted);
  font-size: 12px;
  z-index: 1;
}

.where {
  display: grid;
  align-content: start;
  gap: 3px;
}

small {
  color: var(--text-muted);
  font-size: 11px;
}

.original,
.content,
.pick span:last-child {
  max-height: 9em;
  overflow: auto;
  white-space: pre-wrap;
}

.content {
  align-self: center;
  color: var(--text-muted);
}

.kept {
  color: var(--success-text);
}

.pick {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr);
  align-items: start;
  text-align: left;
  line-height: 1.6;
  min-height: 46px;
  padding: 10px;
}

.marker {
  display: grid;
  place-items: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 1px solid var(--line-strong);
  margin-top: 3px;
}

.pick[aria-pressed='true'] {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.pick[aria-pressed='true'] .marker {
  background: var(--accent);
  color: var(--on-accent);
}

.hint,
footer {
  justify-content: space-between;
}

.hint {
  color: var(--text-muted);
  padding-bottom: 0;
}

footer {
  padding-block: 14px 18px;
}

.actions .primary {
  min-width: 94px;
}

.more,
.changes p {
  display: block;
  margin: 14px auto;
  text-align: center;
}
</style>
