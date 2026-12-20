<template>
  <dialog
    ref="dialog"
    class="view--recent-projects-dialog recent-projects dialog-panel"
    aria-label="最近工程"
    @cancel.prevent="dismiss"
    @keydown.stop="navigate"
  >
    <header class="section-heading-row">
      <h2 class="section-title"><History :size="18" />最近工程</h2>
      <button
        class="ghost control-btn"
        aria-label="刷新列表"
        data-tooltip="刷新文件状态"
        :disabled="isBlocked || isClearing"
        @click="load()"
      >
        <RefreshCw :size="15" />
      </button>
      <button
        class="ghost control-btn"
        aria-label="关闭"
        @click="close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="recent-search">
      <Search :size="16" />
      <input
        ref="input"
        v-model="query"
        class="field-input"
        type="search"
        placeholder="搜索作品名称或路径"
        aria-label="搜索最近工程"
        aria-controls="recent-items"
        :readonly="isClearing"
      />
      <small
        class="tip-text"
        aria-live="polite"
        >{{ visible.length }} 项</small
      >
    </div>
    <p
      v-if="failure"
      class="failure desc-text"
      role="alert"
    >
      {{ failure }}
    </p>
    <ul
      id="recent-items"
      class="bullet-list"
      aria-label="最近打开或保存的工程"
      :aria-busy="isLoading"
    >
      <li
        v-for="item of visible"
        :key="item.id"
        class="list-item"
      >
        <button
          class="recent-entry ghost control-btn"
          :class="{ 'is-active': item.id === selected, 'is-unavailable': !item.available }"
          :disabled="isBlocked || isClearing || item.current || !item.available"
          :data-tooltip="item.path"
          :aria-label="projectLabel(item)"
          @focus="selected = item.id"
          @click="open(item.id)"
        >
          <FileText :size="19" />
          <span class="labels item-text"
            ><strong class="emphasis-text">{{ item.name }}</strong
            ><span class="item-text">{{ displayPath(item.path) }}</span></span
          >
          <small
            v-if="item.current"
            class="current tip-text"
            >当前工程</small
          >
          <small
            v-else-if="!item.available"
            class="missing tip-text"
            >无法访问</small
          >
          <time
            v-else
            class="time-text"
            :datetime="new Date(item.usedAt).toISOString()"
            >{{ date.format(item.usedAt) }}</time
          >
        </button>
        <button
          class="ghost remove control-btn"
          :aria-label="'从列表移除 ' + item.name"
          data-tooltip="仅移除记录，保留文件"
          :disabled="isBlocked || isClearing"
          @click="load({ type: 'remove', id: item.id })"
        >
          <X :size="14" />
        </button>
      </li>
      <li
        v-if="!visible.length"
        class="empty list-item"
      >
        <span
          v-if="isLoading"
          class="item-text"
          role="status"
          >正在读取最近工程…</span
        >
        <template v-else-if="query"
          ><strong class="emphasis-text">没有找到匹配的工程</strong
          ><button
            class="ghost control-btn"
            @click="dismiss"
          >
            清空搜索
          </button></template
        >
        <template v-else
          ><strong class="emphasis-text">暂无最近工程</strong
          ><span class="item-text">打开或保存漫画后，这里会列出最近的 10 个工程。</span></template
        >
      </li>
    </ul>
    <footer
      v-if="isClearing"
      class="section-footer"
    >
      <span class="item-text">清空全部记录？工程文件会保留。</span>
      <button
        ref="cancelClear"
        class="control-btn"
        @click="dismiss"
      >
        取消
      </button>
      <button
        class="danger control-btn"
        :disabled="isBlocked"
        @click="load({ type: 'clear' })"
      >
        确认清空
      </button>
    </footer>
    <footer
      v-else
      class="section-footer"
    >
      <button
        class="ghost control-btn"
        :disabled="isBlocked || !items.length"
        @click="startClear"
      >
        清空记录
      </button>
      <span class="key-help item-text">↑ ↓ 选择 · Enter 打开</span>
      <button
        class="control-btn"
        :disabled="isBlocked"
        @click="open()"
      >
        <FolderOpen :size="15" />打开工程…
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 列出最近访问的工程，区分同名路径、当前工程和不可访问的文件。 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { FileText, FolderOpen, History, RefreshCw, Search, X } from 'lucide-vue-next'

import type { RecentProject } from '@/shared/model'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { isRecentProjectsOpen, state, documentService } from '@/renderer/src/service/editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const cancelClear = ref<HTMLButtonElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const items = ref<RecentProject[]>([])
const query = ref('')
const selected = ref('')
const isLoading = ref(false)
const failure = ref('')
const isClearing = ref(false)
const isBlocked = computed(() => !!state.value?.busy || isLoading.value)
const visible = computed(() => {
  const token = query.value.trim().toLowerCase()
  return items.value.filter(({ name, path }) => (name + ' ' + path).toLowerCase().includes(token))
})
const choices = computed(() => visible.value.filter((i) => i.available && !i.current))
watch(choices, (rows) => {
  if (!rows.some((item) => item.id === selected.value)) {
    selected.value = rows[0]?.id ?? ''
  }
})
const displayPath = (path: string) => {
  if (path.length < 46) return path
  const separator = path.includes('\\') ? '\\' : '/'
  const parts = path.split(separator)
  return parts.length > 3 ? [parts[0], '…', ...parts.slice(-2)].join(separator) : path
}
const date = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const load = async (action?: Parameters<typeof window.chiyo.recentProjects>[0]) => {
  if (isLoading.value) return
  isLoading.value = true
  failure.value = ''
  try {
    items.value = await window.chiyo.recentProjects(action)
    if (action?.type === 'clear') {
      query.value = ''
    }
    isClearing.value = false
    await nextTick()
    if (action) {
      input.value?.focus()
    }
  } catch {
    failure.value = '无法更新最近工程记录，请重试。工程文件未被删除。'
  } finally {
    isLoading.value = false
  }
}
const open = async (id?: string) => {
  if (isBlocked.value || isClearing.value || (id && !choices.value.some((i) => i.id === id))) return
  isLoading.value = true
  try {
    await documentService.dispatchFileCommand(id ? 'openRecent' : 'open', id)
  } finally {
    isLoading.value = false
    if (isRecentProjectsOpen.value && dialog.value?.open) {
      await load()
    }
  }
}
const dismiss = () => {
  if (isClearing.value) {
    isClearing.value = false
    void nextTick(() => input.value?.focus())
  } else if (query.value) {
    query.value = ''
    input.value?.focus()
  } else {
    close()
  }
}
const startClear = async () => {
  isClearing.value = true
  await nextTick()
  cancelClear.value?.focus()
}
const navigate = async (e: KeyboardEvent) => {
  if (e.isComposing || isBlocked.value || isClearing.value) return
  const list = choices.value
  if (e.key === 'Enter' && e.target === input.value) {
    e.preventDefault()
    if (!e.repeat && selected.value) {
      void open(selected.value)
    }
    return
  }
  if (!list.length || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
  if (e.target === input.value && query.value && ['Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const current = list.findIndex((item) => item.id === selected.value)
  let index = (current + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length
  if (e.key === 'Home') {
    index = 0
  }
  if (e.key === 'End') {
    index = list.length - 1
  }
  selected.value = list[index].id
  await nextTick()
  const row = dialog.value?.querySelector<HTMLButtonElement>('.recent-entry.is-active')
  row?.scrollIntoView({ block: 'nearest' })
  if (e.target !== input.value) {
    row?.focus({ preventScroll: true })
  }
}
onMounted(() => {
  dialog.value?.showModal()
  input.value?.focus()
  void load()
})

const projectLabel = (item: RecentProject) => {
  const label = item.name + '，' + item.path
  if (item.current) return label + '，当前工程'
  if (!item.available) return label + '，无法访问'
  return label
}
</script>

<style lang="less" scoped>
:where(.view--recent-projects-dialog) {
  &.recent-projects[open] {
    display: flex;
    flex-direction: column;
    width: min(580px, 92vw);
    max-height: 86vh;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-radius: 14px;
    background: var(--surface);
    color: var(--text);
  }

  .section-heading-row,
  .section-title,
  .section-footer,
  .recent-search,
  .list-item {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .section-heading-row {
    padding: 14px 18px 12px;

    .section-title {
      margin: 0 auto 0 0;
      font-size: 16px;
    }

    .control-btn {
      width: 28px;
      padding: 0;
    }
  }

  .recent-search {
    flex-shrink: 0;
    padding: 0 10px;
    margin: 0 18px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface-sunken);
    color: var(--text-muted);

    &:focus-within {
      border-color: var(--focus-ring);
    }

    .field-input,
    .field-input[type='search']:focus {
      flex: 1;
      min-width: 0;
      height: 36px;
      padding: 0;
      border: 0;
      background: transparent;
      box-shadow: none;
    }
  }

  .bullet-list {
    padding: 0 10px 8px;
    margin: 0;
    overflow: auto;
    overscroll-behavior: contain;
    list-style: none;
  }

  .list-item {
    gap: 4px;
    padding: 1px 0;
  }

  .recent-entry {
    justify-content: flex-start;
    gap: 12px;
    flex: 1;
    min-width: 0;
    height: 58px;
    padding: 7px 12px;
    border-radius: 9px;
    color: var(--text);
    text-align: left;

    &:disabled {
      opacity: 0.84;
    }

    &.is-active:enabled {
      background: var(--accent-soft);
      box-shadow: inset 0 0 0 1px var(--line-strong);

      :where(.vector-img, .lucide) {
        color: var(--accent);
      }
    }
  }

  .time-text,
  .tip-text,
  .key-help,
  .empty,
  .section-footer .item-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .labels {
    display: grid;
    gap: 4px;
    flex: 1;
    min-width: 0;
    line-height: 1.35;

    .emphasis-text,
    .item-text {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .emphasis-text {
      font-size: 13px;
      font-weight: 550;
    }

    .item-text {
      font-size: 11px;
      color: var(--text-muted);
      text-align: left;
    }
  }

  .current {
    color: var(--accent);
  }

  .failure,
  .missing {
    color: var(--warn);
  }

  .failure {
    margin: 0 18px 8px;
  }

  .remove {
    width: 26px;
    padding: 0;
    color: var(--text-muted);
  }

  .empty {
    flex-direction: column;
    justify-content: center;
    min-height: 144px;
    text-align: center;

    .emphasis-text {
      font-size: 14px;
      color: var(--text);
    }
  }

  .section-footer {
    justify-content: space-between;
    padding: 12px 18px;
    border-top: 1px solid var(--line);

    .control-btn {
      flex-shrink: 0;
    }

    .item-text:first-child {
      margin-right: auto;
    }

    .danger {
      background: var(--danger-surface);
      color: var(--danger-text);
    }
  }

  @media (width < 520px) {
    .key-help,
    .time-text {
      display: none;
    }
  }
}
</style>
