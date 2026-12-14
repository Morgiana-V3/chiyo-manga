<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BookOpen, Frame, Image, LayoutGrid, Plus, Search, X } from 'lucide-vue-next'
import { openMenu, type MenuItem } from '../context-menu'
import { execute, state } from '../editor'
import { composition } from '../board/composition-context'
import PageNavigation from './PageNavigation.vue'
import WorkspacePanelBar from './WorkspacePanelBar.vue'
import type { WorkspacePanel } from './WorkspaceLeftDock.vue'
import {
  activeTabId,
  activeTab,
  closeTab,
  openBoardsOverview,
  overviewMode,
  readerOpen,
  createBoard,
  deleteBoard,
  openBoardTab,
  tabs,
  type ViewTab,
} from '../session'

import { portalDragType } from '../board/portal-options'

defineProps<{ panel?: WorkspacePanel }>()
defineEmits<{ jump: []; togglePanel: [panel?: WorkspacePanel] }>()
const tabStrip = ref<HTMLElement>()
watch(
  activeTabId,
  () => {
    tabStrip.value
      ?.querySelector('.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
  { flush: 'post' },
)
const project = computed(() => state.value?.project)
const canvasPage = computed(() =>
  activeTab.value.kind === 'board' ? activeTab.value.homePageId : undefined,
)
const pageTabs = computed(() => tabs.value.filter((t) => t.kind === 'board' && t.folio))
const recentPages = ref<string[]>([])
watch(
  () => project.value?.id,
  () => {
    recentPages.value = []
  },
)
watch(
  [activeTabId, canvasPage],
  ([id, page]) => {
    if (page) recentPages.value = [id, ...recentPages.value.filter((old) => old !== id)].slice(0, 3)
  },
  { immediate: true },
)
// The full list is available in the page switcher. Keep this strip for working tabs.
const stripTabs = computed(() => {
  if (pageTabs.value.length <= 4) return tabs.value
  const recent = new Set(recentPages.value)
  if (!pageTabs.value.some((t) => recent.has(t.id))) recent.add(pageTabs.value[0].id)
  return tabs.value.filter(
    (t) => t.kind !== 'board' || !t.folio || t.id === activeTabId.value || recent.has(t.id),
  )
})
const newBoardId = ref<string>()
const renamingId = ref<string>()
const draftName = ref('')
const vFocus = {
  mounted(element: HTMLInputElement) {
    element.focus()
    element.select()
  },
}

function tabLabel(tab: ViewTab): string {
  if (tab.kind === 'board') return [tab.folio, tab.name].filter(Boolean).join(' · ')
  if (tab.kind === 'asset')
    return project.value?.assets.find((a) => a.id === tab.assetId)?.name ?? '参考图'
  return '总览'
}
function canLink(tab: ViewTab) {
  return (
    tab.kind === 'board' &&
    activeTab.value.kind === 'board' &&
    tab.id !== activeTabId.value &&
    !renamingId.value &&
    !state.value?.busy
  )
}
function dragSource(event: DragEvent, tab: ViewTab) {
  if (tab.kind !== 'board' || !canLink(tab) || !event.dataTransfer || !project.value) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(portalDragType, project.value.id + '/' + (tab.boardId ?? 'default'))
}
function activate(tab: ViewTab) {
  if (tab.kind === 'board') openBoardTab(tab.boardId)
  else activeTabId.value = tab.id
}

async function addBoard(): Promise<void> {
  const board = await createBoard()
  if (board?.kind === 'board') {
    openBoardTab(board.boardId)
    beginRename(board)
    newBoardId.value = board.boardId
  }
}

async function removeBoard(tab: Extract<ViewTab, { kind: 'board' }>) {
  if (!tab.boardId || state.value?.busy) {
    return
  }
  if (renamingId.value === tab.id) {
    renamingId.value = undefined
    newBoardId.value = undefined
  }
  await deleteBoard(tab.boardId, tab.name)
}

function scrollTabs(event: WheelEvent) {
  const container = event.currentTarget as HTMLElement
  container.scrollLeft +=
    Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
}

function tabMenu(event: MouseEvent, tab?: ViewTab) {
  const entries: MenuItem[] = [{ label: '新建画布', disabled: state.value?.busy, run: addBoard }]
  if (tab?.kind === 'board') {
    if (tab.boardId) {
      entries.push({
        label: '删除画布',
        danger: true,
        dividerBefore: true,
        disabled: state.value?.busy,
        run: () => removeBoard(tab),
      })
    }
    entries.unshift({
      label: '重命名画布',
      disabled: state.value?.busy,
      run: () => beginRename(tab),
    })
  } else if (tab) {
    entries.push({ label: '关闭该标签', run: () => closeTab(tab.id) })
  }
  openMenu(event, entries)
}
function beginRename(tab: ViewTab): void {
  if (tab.kind === 'board' && !state.value?.busy) {
    newBoardId.value = undefined
    renamingId.value = tab.id
    draftName.value = tab.name
  }
}

function undoNewBoard(event: KeyboardEvent, tab: ViewTab) {
  if (
    tab.kind === 'board' &&
    !!newBoardId.value &&
    tab.boardId === newBoardId.value &&
    draftName.value === tab.name &&
    !event.shiftKey &&
    state.value?.canUndo
  ) {
    event.preventDefault()
    event.stopPropagation()
    renamingId.value = undefined
    newBoardId.value = undefined
    void execute({ type: 'history.undo' })
  }
}
function finishRename(tab: ViewTab): void {
  if (tab.kind !== 'board' || renamingId.value !== tab.id) {
    return
  }
  renamingId.value = undefined
  const name = draftName.value.trim()
  if (name && name !== tab.name) {
    void execute({ type: 'board.rename', boardId: tab.boardId, name })
  }
}
</script>

<template>
  <div class="tab-row">
    <WorkspacePanelBar
      :panel="panel"
      :on-board="activeTab.kind === 'board'"
      @toggle="$emit('togglePanel', $event)"
    />
    <nav
      class="doc-tabbar"
      role="tablist"
      aria-label="画布标签栏"
      @contextmenu.stop="tabMenu($event)"
    >
      <button
        class="doc-tab overview-tab"
        role="tab"
        :aria-selected="activeTabId === 'boards-overview'"
        :class="{ active: activeTabId === 'boards-overview' }"
        @click="openBoardsOverview(overviewMode)"
      >
        <LayoutGrid :size="15" />总览
      </button>
      <i
        aria-hidden="true"
        class="tab-divider"
      />
      <div
        ref="tabStrip"
        class="doc-tabs-scroll"
        @wheel.prevent="scrollTabs"
      >
        <div
          v-for="tab in stripTabs"
          :key="tab.id"
          class="doc-tab"
          :class="{ active: tab.id === activeTabId }"
          role="tab"
          tabindex="0"
          :aria-selected="tab.id === activeTabId"
          :draggable="canLink(tab)"
          @dragstart="dragSource($event, tab)"
          @contextmenu.stop="tabMenu($event, tab)"
          @click="activate(tab)"
          @dblclick="beginRename(tab)"
          @keydown.f2.prevent="beginRename(tab)"
          @keydown.enter.prevent="activate(tab)"
          @keydown.space.prevent="activate(tab)"
          @auxclick.middle.prevent="closeTab(tab.id)"
        >
          <component
            :is="tab.kind === 'board' ? Frame : Image"
            :size="14"
          />
          <input
            v-if="renamingId === tab.id"
            v-model="draftName"
            v-focus
            spellcheck="false"
            class="tab-name-input"
            aria-label="画布名称"
            maxlength="100"
            @click.stop
            @dblclick.stop
            @keydown.enter.stop.prevent="finishRename(tab)"
            @keydown.ctrl.z="undoNewBoard($event, tab)"
            @keydown.space.stop
            @keydown.esc.stop.prevent="renamingId = undefined"
            @blur="finishRename(tab)"
          />
          <span
            v-else
            class="doc-tab-title"
            :title="canLink(tab) ? tabLabel(tab) + ' · 拖入画布创建联动' : tabLabel(tab)"
            >{{ tabLabel(tab) }}</span
          >
          <button
            v-if="tab.kind === 'asset'"
            type="button"
            class="tab-close"
            aria-label="关闭标签"
            @pointerdown.prevent
            @click.stop="closeTab(tab.id)"
            @keydown.stop
          >
            <X :size="11" />
          </button>
        </div>
      </div>
      <button
        type="button"
        class="add-tab-btn"
        :disabled="state?.busy"
        aria-label="新建画布"
        data-tooltip="新建画布"
        @click="addBoard"
      >
        <Plus :size="15" />
      </button>
    </nav>
    <div class="tab-commands">
      <template
        v-if="
          project &&
          project.pages.length > 1 &&
          (composition.pageId || (pageTabs.length && activeTab.kind === 'board'))
        "
      >
        <PageNavigation
          :project="project"
          :page-id="composition.pageId || canvasPage || ''"
          :canvas="!composition.pageId"
        />
        <i
          aria-hidden="true"
          class="tab-divider"
        />
      </template>
      <button
        class="ghost quick-find"
        aria-label="快速跳转"
        @click="$emit('jump')"
      >
        <Search :size="14" />快速跳转 <kbd>Ctrl K</kbd>
      </button>
      <i
        aria-hidden="true"
        class="tab-divider"
      />
      <button
        class="ghost"
        data-shortcut="F5"
        data-tooltip="试读书稿"
        :disabled="state?.busy"
        @click="readerOpen = true"
      >
        <BookOpen :size="15" />试读
      </button>
    </div>
  </div>
</template>

<style scoped lang="less">
.tab-row {
  display: flex;
  flex: none;
  height: 40px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
  padding: 0 10px;
}

.tab-commands {
  display: flex;
  align-items: center;
  flex: none;
  color: var(--text-muted);
}

.tab-commands button:hover {
  color: var(--text);
}

.quick-find kbd {
  padding: 1px 5px;
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  font: inherit;
  font-size: 10px;
}

.doc-tabbar {
  display: flex;
  align-items: stretch;
  min-width: 0;
  flex: 1 1 0;
  gap: 2px;
  -webkit-app-region: no-drag;
}

.tab-divider {
  width: 1px;
  height: 14px;
  align-self: center;
  flex: none;
  background: var(--line);
  margin: 0 4px;
}

.doc-tabs-scroll {
  display: flex;
  align-items: stretch;
  flex: 0 1 auto;
  min-width: 0;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.doc-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 210px;
  padding: 0 14px;
  font-size: 12px;
  transition: var(--button-transition);
  color: var(--text-muted);
  background: transparent;
  border-radius: 0;
  border: 0;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;

  &:hover {
    color: #e3e3e7;
    background: #ffffff05;
  }

  &:focus-visible {
    outline-offset: -2px;
  }

  &.active {
    color: var(--text);
    background: linear-gradient(transparent, #f6a9bc0e);
    position: relative;
  }
}

.doc-tab.active::after {
  content: '';
  position: absolute;
  inset: auto 0 -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  animation: select-tab var(--motion-panel) var(--ease-out);
}

.doc-tab.active > svg {
  color: var(--accent);
}

@keyframes select-tab {
  from {
    transform: scaleX(0.35);
    opacity: 0;
  }
}

.doc-tab-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-name-input {
  width: 124px;
  padding: 3px 5px;
  border-color: var(--accent);
}

.tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 16px;
  width: 16px;
  height: 16px;
  padding: 0;
  margin-left: 2px;
  background: transparent;
  border: 0;
  border-radius: 3px;
  opacity: 0;

  &:hover {
    opacity: 1;
    background: #42434c;
  }
}

.doc-tab.active .tab-close,
.doc-tab:hover .tab-close,
.doc-tab:focus-within .tab-close {
  opacity: 0.8;
}

.add-tab-btn {
  align-self: center;
  min-height: 27px;
  margin-left: 4px;
  padding: 0 8px;
  background: transparent;
  border-color: transparent;
  flex-shrink: 0;
}
</style>
