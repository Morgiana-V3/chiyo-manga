<template>
  <dialog
    ref="dialog"
    class="view--file-review-dialog command-dialog file-review dialog-panel"
    aria-labelledby="review-title"
    @cancel.prevent="close()"
    @keydown.stop
    @contextmenu.stop
  >
    <header class="section-heading-row">
      <h2
        id="review-title"
        class="section-title"
      >
        <GitMerge :size="17" />对比保存
      </h2>
      <span class="book item-text">{{ review.name }}</span>
      <button
        class="icon-button control-btn"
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
        class="control-btn"
        :aria-pressed="filter === tab.id"
        @click="filter = tab.id"
      >
        {{ tab.label }} <span class="item-text">{{ tab.count }}</span>
      </button>
    </div>
    <div
      ref="list"
      class="changes"
    >
      <div class="line headings">
        <span class="item-text">修改位置</span>
        <span class="item-text">窗口版 · {{ review.localPages }} 页</span>
        <span class="item-text">{{ other }} · {{ review.incomingPages }} 页</span>
      </div>
      <section
        v-for="group in groups.slice(0, limit)"
        :key="group.name"
        class="content-section"
      >
        <button
          v-if="isGrouped"
          class="group-title control-btn"
          :aria-expanded="expanded.has(group.name)"
          @click="toggle(group.name)"
        >
          <ChevronRight :size="14" />
          <b>{{ group.name }}</b>
          <span class="item-text">{{ group.summary }}</span>
          <small class="tip-text">{{ group.changes.length }} 项</small>
        </button>
        <template v-if="!isGrouped || expanded.has(group.name)">
          <div
            v-for="row in group.changes.slice(0, visibleChanges(group.name))"
            :key="row.index"
            class="line"
            :class="{ 'is-overlap': row.side === 'conflict' }"
          >
            <div class="where">
              <small class="tip-text">{{ row.location }}</small>
              <b>{{ row.field }}</b>
              <small
                v-if="row.side === 'conflict' && !review.blocked"
                class="original tip-text"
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
                class="pick control-btn"
                :aria-pressed="picks[row.index] === side"
                :aria-label="
                  row.location + ' ' + row.field + ' 采用' + names[side] + ' ' + row[side]
                "
                @click="picks[row.index] = side"
              >
                <span class="marker item-text"
                  ><Check
                    v-if="picks[row.index] === side"
                    :size="12"
                /></span>
                <span class="item-text">{{ row[side] }}</span>
              </button>
              <span
                v-else
                class="content item-text"
                :class="{ 'is-kept': chosen(row, side) }"
                >{{ row[side] }}</span
              >
            </template>
          </div>
          <button
            v-if="group.changes.length > visibleChanges(group.name)"
            class="more control-btn"
            @click="expandChanges(group.name)"
          >
            展开此组更多修改
          </button>
        </template>
      </section>
      <button
        v-if="groups.length > limit"
        class="more control-btn"
        @click="limit += 40"
      >
        继续查看 · 还剩 {{ groups.length - limit }} 组
      </button>
      <p
        v-if="!rows.length"
        class="desc-text"
      >
        两版画稿内容相同。
      </p>
    </div>
    <div
      class="hint"
      role="status"
    >
      <span
        v-if="review.blocked"
        class="item-text"
        >{{ review.blocked }}</span
      >
      <span
        v-else-if="mode !== 'merge'"
        class="item-text"
        >将整份采用{{ names[mode] }}，另一版保留在本机备份中。</span
      >
      <span
        v-else-if="remaining"
        class="item-text"
        >还有 {{ remaining }} 处需要点选一侧，其余修改将自动合并。</span
      >
      <span
        v-else
        class="item-text"
        >两边独立的修改都会保留。相同的修改只保存一次。</span
      >
      <small
        class="tip-text"
        :title="review.backupDirectory"
        >保存前备份双方原稿</small
      >
    </div>
    <footer class="section-footer">
      <div
        class="segmented"
        role="group"
        aria-label="保存方式"
      >
        <button
          class="control-btn"
          :aria-pressed="mode === 'merge' && !review.blocked"
          :disabled="!!review.blocked"
          @click="mode = 'merge'"
        >
          合并双方
        </button>
        <button
          v-for="side in sides"
          :key="side"
          class="control-btn"
          :aria-pressed="mode === side"
          @click="mode = side"
        >
          只用{{ names[side] }}
        </button>
      </div>
      <div class="actions">
        <button
          class="control-btn"
          @click="close()"
        >
          取消
        </button>
        <button
          class="primary control-btn"
          :disabled="mode === 'merge' && (!!remaining || !!review.blocked)"
          @click="confirm"
        >
          {{ primary }}
        </button>
      </div>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 对照本地编辑和外部工程版本，收集作者的合并或保留决定。 */
import { Check, ChevronRight, GitMerge, X } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'

import {
  groupFileChanges,
  type ChangeSide,
  type FileDecision,
  type FileReview,
} from '@/shared/desktop/file-review'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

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
const isGrouped = computed(() => matching.value.length > 10)
const limit = ref(40)
const expanded = ref(new Set<string>())
const shown = ref(new Map<string, number>())
const toggle = (name: string) => {
  if (!expanded.value.delete(name)) {
    expanded.value.add(name)
  }
}
const primary = computed(() => {
  if (mode.value !== 'merge') return '采用' + names[mode.value]
  return props.review.blocked ? '请选择版本' : '合并保存'
})

const submit = (choice: FileDecision) => {
  window.chiyo.decideFile(props.review.ticket, choice)
}

const close = useAnimatedDialog(dialog, () => submit({ action: 'cancel' }))

const confirm = () => {
  const action = mode.value
  if (action === 'merge' && (remaining.value || props.review.blocked)) return
  close(() => submit(action === 'merge' ? { action, picks: { ...picks.value } } : { action }))
}
const chosen = (row: (typeof rows)[number], side: 'local' | 'incoming') => {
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
    if (next[0]?.priority === 0) {
      expanded.value.add(next[0].name)
    }
    if (list.value) {
      list.value.scrollTop = 0
    }
  },
  { immediate: true },
)
onMounted(() => dialog.value?.showModal())

const changesPerGroup = 60
const visibleChanges = (name: string) => shown.value.get(name) ?? changesPerGroup
const expandChanges = (name: string) => {
  shown.value.set(name, visibleChanges(name) + changesPerGroup)
}
</script>

<style lang="less" scoped>
:where(.view--file-review-dialog) {
  &.file-review[open] {
    display: flex;
    flex-direction: column;
    width: min(890px, 94vw);
    max-height: min(82vh, 800px);
    overflow: hidden;
  }

  &.file-review .section-heading-row,
  .filters,
  .section-footer,
  .actions,
  .section-title,
  .hint {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  &.file-review .section-heading-row {
    padding: 14px 18px;
  }

  .section-title :where(.vector-img, .lucide),
  .original {
    color: var(--accent);
  }

  .book {
    flex: 1;
    overflow: hidden;
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .filters,
  .section-footer,
  .hint {
    flex-wrap: wrap;
    padding: 12px 18px;
  }

  .filters .control-btn {
    border-color: transparent;
    background: transparent;
    color: var(--text-muted);
  }

  .filters .control-btn[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .filters .item-text {
    font-variant-numeric: tabular-nums;
  }

  .changes {
    min-height: 84px;
    overflow: auto;
    border-block: 1px solid var(--line);
    font-size: 13px;
    line-height: 1.6;
    user-select: text;
  }

  .line {
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(130px, 1.05fr) repeat(2, minmax(0, 1.5fr));
    padding: 10px 18px;
    overflow-wrap: anywhere;
  }

  .content-section + .content-section,
  .group-title + .line,
  .line + .line {
    border-top: 1px solid var(--line);
  }

  .group-title {
    display: grid;
    align-items: center;
    gap: 8px;
    grid-template-columns: 14px minmax(0, 1fr) minmax(0, 1fr) auto;
    width: 100%;
    padding: 10px 18px;
    border: none;
    border-radius: 0;
    background: transparent;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .group-title .item-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .group-title[aria-expanded='true'] :where(.vector-img, .lucide) {
    color: var(--accent);
    transform: rotate(90deg);
  }

  .headings {
    position: sticky;
    z-index: 1;
    top: 0;
    background: var(--surface-sunken);
    font-size: 12px;
    color: var(--text-muted);
  }

  .where {
    display: grid;
    gap: 3px;
    align-content: start;
  }

  .tip-text {
    font-size: 11px;
    color: var(--text-muted);
  }

  .original,
  .content,
  .pick .item-text:last-child {
    max-height: 9em;
    overflow: auto;
    white-space: pre-wrap;
  }

  .content {
    align-self: center;
    color: var(--text-muted);
  }

  :where(.content).is-kept {
    color: var(--success-text);
  }

  .pick {
    display: grid;
    align-items: start;
    grid-template-columns: 16px minmax(0, 1fr);
    min-height: 46px;
    padding: 10px;
    line-height: 1.6;
    text-align: left;
  }

  .marker {
    display: grid;
    place-items: center;
    width: 15px;
    height: 15px;
    margin-top: 3px;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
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
  .section-footer {
    justify-content: space-between;
  }

  .hint {
    padding-bottom: 0;
    color: var(--text-muted);
  }

  .section-footer {
    padding-block: 14px 18px;
  }

  .actions .primary {
    min-width: 94px;
  }

  .more,
  .changes .desc-text {
    display: block;
    margin: 14px auto;
    text-align: center;
  }
}
</style>
