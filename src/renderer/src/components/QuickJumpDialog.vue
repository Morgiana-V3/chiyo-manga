<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Search, X } from 'lucide-vue-next'
import { manuscriptPageRows, isAdoptedPage } from '../../../shared/model'
import { folioLabel } from '../../../shared/book-spreads'
import { storyboardTechniques } from '../../../shared/storyboard-techniques'
import { useAnimatedDialog } from '../backdrop-close'
import { elementTypeLabels, useBoardItems } from '../board/board-items'
import { state } from '../editor'
import {
  activeTab,
  createBoard,
  locateComposition,
  openBoardsOverview,
  openBoardTab,
  openStoryBatch,
  readerOpen,
  tabs,
} from '../session'

const emit = defineEmits<{ close: []; help: []; element: [id: string]; technique: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const query = ref('')
const index = ref(0)
const close = useAnimatedDialog(dialog, () => emit('close'))
const model = useBoardItems(() =>
  activeTab.value?.kind === 'board' ? activeTab.value.boardId : undefined,
)
type Entry = { id: string; group: string; label: string; keywords?: string; run: () => unknown }
async function newBoard() {
  const tab = await createBoard()
  if (tab?.kind === 'board') {
    openBoardTab(tab.boardId)
  }
}
const entries = computed<Entry[]>(() => {
  const project = state.value?.project
  if (!project) {
    return []
  }
  const commands: Entry[] = [
    { id: 'create', group: '命令', label: '新建画布', run: newBoard },
    {
      id: 'book',
      group: '命令',
      label: '打开书稿总览',
      run: () => openBoardsOverview('manuscript'),
    },
    {
      id: 'reader',
      group: '命令',
      label: '打开试读阅读器',
      keywords: 'F5',
      run: () => {
        readerOpen.value = true
      },
    },
    { id: 'help', group: '命令', label: '快捷键速查', run: () => emit('help') },
  ]
  if (project.pages.length < 100 && project.pages.some(isAdoptedPage)) {
    commands.push({ id: 'batch', group: '命令', label: '从剧本批量建页', run: openStoryBatch })
  }
  return [
    ...commands,
    ...tabs.value
      .filter((tab) => tab.kind === 'board')
      .map((tab) => ({
        id: tab.id,
        group: '画布',
        label: tab.name,
        run: () => openBoardTab(tab.boardId),
      })),
    ...manuscriptPageRows(project).map(({ page, number, end }) => ({
      id: 'page:' + page.id,
      group: '书稿页',
      label: (number ? folioLabel(number, end) : '独立备选') + ' · ' + page.name,
      run: () => locateComposition(page.id),
    })),
    ...(activeTab.value?.kind === 'board'
      ? model.elementList.value.map((item) => ({
          id: 'element:' + item.id,
          group: '画布元素',
          label: item.name,
          keywords: item.kind + ' ' + elementTypeLabels[item.kind],
          run: () => emit('element', item.id),
        }))
      : []),
    ...storyboardTechniques.map((technique) => ({
      id: 'technique:' + technique.id,
      group: '分镜技法',
      label: technique.name,
      keywords: [technique.group, technique.id, ...technique.aliases, technique.use].join(' '),
      run: () => emit('technique', technique.id),
    })),
  ]
})

function matchScore(entry: Entry, terms: string[]) {
  const name = entry.label.toLowerCase()
  const text = [name, entry.group, entry.keywords].join(' ').toLowerCase()
  let score = 0
  for (const term of terms) {
    if (name.includes(term)) {
      score += name.startsWith(term) ? 4 : 3
    } else if (text.includes(term)) {
      score += 2
    } else {
      let cursor = 0
      for (const character of term) {
        cursor = text.indexOf(character, cursor) + 1
        if (!cursor) {
          return -1
        }
      }
      score++
    }
  }
  return score
}
const results = computed(() => {
  const terms = query.value.toLowerCase().trim().split(/\s+/u).filter(Boolean)
  if (!terms.length) {
    return entries.value
  }
  return entries.value
    .map((entry) => ({ entry, score: matchScore(entry, terms) }))
    .filter(({ score }) => score >= 0)
    .sort((a, b) => b.score - a.score)
    .map(({ entry }) => entry)
})
watch(results, () => {
  index.value = 0
})
async function move(step: number) {
  index.value = Math.max(0, Math.min(results.value.length - 1, index.value + step))
  await nextTick()
  list.value?.children[index.value]?.scrollIntoView({ block: 'nearest' })
}
function choose(entry?: Entry) {
  if (entry && !state.value?.busy) {
    close(() => {
      const projectId = state.value?.project.id
      if (projectId === openedProject) {
        entry.run()
      }
      emit('close')
    })
  }
}
const openedProject = state.value?.project.id
function keys(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    void move(event.key === 'ArrowDown' ? 1 : -1)
  } else if (event.key === 'Enter' && event.target === input.value) {
    event.preventDefault()
    choose(results.value[index.value])
  }
}
onMounted(() => {
  dialog.value?.showModal()
  input.value?.focus()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="command-dialog quick-jump"
    aria-labelledby="jump-heading"
    @cancel.prevent="close()"
    @keydown.stop="keys"
  >
    <header>
      <h2 id="jump-heading">快速跳转</h2>
      <button
        class="icon-button"
        aria-label="关闭快速跳转"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <label class="jump-search"
      ><Search :size="16" /><input
        ref="input"
        v-model="query"
        type="search"
        role="combobox"
        aria-label="搜索画布、书稿、元素、技法或命令"
        placeholder="搜索画布、书稿、元素、技法或命令"
        aria-controls="jump-results"
        aria-expanded="true"
        :aria-activedescendant="results[index] ? 'jump-' + results[index].id : undefined"
    /></label>
    <div
      id="jump-results"
      ref="list"
      class="jump-results"
      role="listbox"
      aria-label="搜索结果"
    >
      <button
        v-for="(entry, position) in results"
        :id="'jump-' + entry.id"
        :key="entry.id"
        role="option"
        :aria-selected="position === index"
        tabindex="-1"
        @click="choose(entry)"
      >
        <span>{{ entry.label }}</span
        ><small>{{ entry.group }}</small>
      </button>
    </div>
    <p
      v-if="!results.length"
      role="status"
    >
      没有匹配的结果
    </p>
  </dialog>
</template>
<style scoped lang="less">
.quick-jump {
  width: min(500px, 92vw);
}

.jump-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
}

.jump-search input {
  width: 100%;
}

.jump-results {
  overflow: auto;
  max-height: min(45vh, 360px);
  padding: 0 6px 6px;
}

.jump-results button {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 6px 8px;
  background: transparent;
  border-color: transparent;
}

.jump-results button[aria-selected='true'],
.jump-results button:hover {
  background: var(--surface-raised);
}

.jump-results span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.jump-results small {
  flex: none;
  color: var(--text-muted);
}

.quick-jump p {
  margin: 8px 14px 14px;
}
</style>
