<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import {
  BookOpen,
  Command,
  Frame,
  Keyboard,
  Layers,
  LibraryBig,
  Plus,
  ScrollText,
  PanelsTopLeft,
  Search,
  X,
  CornerDownLeft,
} from 'lucide-vue-next'
import {
  manuscriptPageRows,
  isAdoptedPage,
  adoptedPages,
  maxBookPages,
  maxPageVersions,
} from '../../../shared/model'
import { productionWorkflows } from '../../../shared/production-workflows'
import { folioLabel } from '../../../shared/book-spreads'
import { linkedPageSequences } from '../../../shared/linked-pages'
import { comicSkills, skillKeywords } from '../../../shared/comic-skills'
import { useAnimatedDialog } from '../backdrop-close'
import { elementTypeLabels, useBoardItems } from '../board/board-items'
import { state } from '../editor'
import {
  activeTab,
  compositionLocation,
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
const groupIcons = {
  命令: Command,
  画布: Frame,
  书稿页: BookOpen,
  三页连读: BookOpen,
  画布元素: Layers,
  漫画技巧: LibraryBig,
  'AI 制作流程': LibraryBig,
}
type Entry = {
  id: string
  group: keyof typeof groupIcons
  icon?: typeof Command
  label: string
  keywords?: string
  run: () => unknown
}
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
    { id: 'create', group: '命令', icon: Plus, label: '新建画布', run: newBoard },
    {
      id: 'book',
      icon: PanelsTopLeft,
      group: '命令',
      label: '打开书稿总览',
      run: () => openBoardsOverview('manuscript'),
    },
    {
      id: 'reader',
      icon: BookOpen,
      group: '命令',
      label: '试读书稿',
      keywords: 'F5',
      run: () => {
        readerOpen.value = true
      },
    },
    {
      id: 'library',
      icon: LibraryBig,
      group: '命令',
      label: '打开漫画资料库',
      keywords: '分镜资料库 漫画技巧 制作指南 修改前 修改后',
      run: () => openBoardsOverview('library'),
    },
    {
      id: 'help',
      group: '命令',
      icon: Keyboard,
      label: '快捷键速查',
      keywords: 'Ctrl+/',
      run: () => emit('help'),
    },
  ]
  if (
    project.pages.length < maxPageVersions &&
    adoptedPages(project).length < maxBookPages &&
    project.pages.some(isAdoptedPage)
  ) {
    commands.push({
      id: 'batch',
      group: '命令',
      icon: ScrollText,
      label: '剧本分镜',
      keywords: '从剧本批量建页',
      run: openStoryBatch,
    })
  }
  return [
    ...commands,
    ...tabs.value
      .filter((tab) => tab.kind === 'board')
      .map((tab) => ({
        id: tab.id,
        group: '画布' as const,
        label: tab.name,
        run: () => openBoardTab(tab.boardId),
      })),
    ...manuscriptPageRows(project).map(({ page, number, end }) => ({
      id: 'page:' + page.id,
      group: '书稿页' as const,
      label: (number ? folioLabel(number, end) : '独立备选') + ' · ' + page.name,
      run: () => locateComposition(page.id),
    })),
    ...linkedPageSequences(project).map((row) => ({
      id: 'sequence:' + row.currentId,
      group: '三页连读' as const,
      label: '连读 ' + folioLabel(row.start, row.end) + ' · ' + row.current.name,
      run: () => {
        compositionLocation.value = {
          projectId: project.id,
          boardId: row.boardId,
          itemId: row.currentId,
          linkedPortals: row.portals,
        }
        openBoardTab(row.boardId)
      },
    })),
    ...(activeTab.value?.kind === 'board'
      ? model.elementList.value.map((item) => ({
          id: 'element:' + item.id,
          group: '画布元素' as const,
          label: item.name,
          keywords: item.kind + ' ' + elementTypeLabels[item.kind],
          run: () => emit('element', item.id),
        }))
      : []),
    ...productionWorkflows.flatMap((flow) =>
      [flow, ...flow.steps].map((s) => ({
        id: 'technique:' + ('tool' in s ? flow.id + '/' : '') + s.id,
        group: 'AI 制作流程' as const,
        label: s.name,
        keywords: 'tool' in s ? s.tool + ' ' + s.action : flow.summary,
        run: () => emit('technique', 'tool' in s ? flow.id + '/' + s.id : flow.id),
      })),
    ),
    ...comicSkills.map((skill) => ({
      id: 'technique:' + skill.id,
      group: '漫画技巧' as const,
      label: skill.name,
      keywords: skillKeywords(skill),
      run: () => emit('technique', skill.id),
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
  list.value?.scrollTo(0, 0)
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
    aria-label="快速跳转"
    @cancel.prevent="close()"
    @keydown.stop="keys"
  >
    <div class="jump-search">
      <Search :size="19" /><input
        ref="input"
        v-model="query"
        type="search"
        role="combobox"
        aria-label="搜索画布、书稿、元素、资料或命令"
        placeholder="搜索画布、书稿、元素、资料或命令"
        aria-controls="jump-results"
        aria-expanded="true"
        :aria-activedescendant="results[index] ? 'jump-' + results[index].id : undefined"
      />
      <button
        class="icon-button"
        aria-label="关闭快速跳转"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </div>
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
        :disabled="state?.busy"
        @pointermove="index = position"
        @click="choose(entry)"
      >
        <component
          :is="entry.icon ?? groupIcons[entry.group]"
          :size="15"
          aria-hidden="true"
        />
        <span :title="entry.label">{{ entry.label }}</span>
        <small>{{ entry.group }}</small>
        <CornerDownLeft
          v-if="position === index"
          :size="14"
          aria-hidden="true"
        />
      </button>
    </div>
    <p
      v-if="!results.length"
      role="status"
    >
      没有匹配的结果，试试更短的关键词
    </p>
    <footer>
      <span role="status">{{ results.length }} 个结果</span>
      <kbd>↑</kbd><kbd>↓</kbd>选择 <kbd>Enter</kbd>打开 <kbd>Esc</kbd>关闭
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.quick-jump {
  width: min(570px, 92vw);
  margin: 15vh auto auto;
  border-radius: 14px;
}

.jump-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 10px 18px;
  color: var(--text-muted);
  border-bottom: 1px solid var(--line);
}

.jump-search input,
.jump-search input:focus-visible {
  flex: 1;
  font-size: 15px;
  height: 36px;
  background: transparent;
  border: 0;
  outline: none;
}

.jump-results {
  overflow: auto;
  max-height: min(45vh, 360px);
  padding: 8px;
  overscroll-behavior: contain;
}

.jump-results button {
  display: flex;
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  min-height: 38px;
  font-size: 13px;
  background: transparent;
  border-color: transparent;
}

.jump-results button svg {
  color: var(--text-muted);
}

.jump-results button[aria-selected='true'] {
  background: var(--accent-soft);
}

.jump-search:focus-within > svg,
.jump-results button[aria-selected='true'] svg {
  color: var(--accent);
}

.jump-results span {
  margin-right: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.jump-results small {
  flex: none;
  color: var(--text-muted);
}

.quick-jump p {
  margin: 30px 14px 44px;
  color: var(--text-muted);
  text-align: center;
}

footer {
  display: flex;
  align-items: center;
  gap: 5px;
  border-top: 1px solid var(--line);
  color: var(--text-muted);
  padding: 11px 18px;
  font-size: 11px;
}

.quick-jump footer span {
  margin-right: auto;
}

kbd {
  color: var(--text);
  padding: 2px 6px;
  font: inherit;
  background: var(--surface-raised);
  border-radius: 4px;
  border: 1px solid var(--line);
}

kbd:not(kbd + kbd) {
  margin-left: 8px;
}
</style>
