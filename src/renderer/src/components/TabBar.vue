<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, X } from 'lucide-vue-next'
import { openMenu, type MenuItem } from '../context-menu'
import { execute, state } from '../editor'
import {
  activeTabId,
  closeTab,
  openBoardsOverview,
  createBoard,
  deleteBoard,
  openBoardTab,
  tabs,
  type ViewTab,
} from '../session'

const project = computed(() => state.value?.project)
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
  if (tab.kind === 'board') return tab.name
  if (tab.kind === 'asset')
    return project.value?.assets.find((a) => a.id === tab.assetId)?.name ?? '参考图'
  return '总览'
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

async function removeTab(tab: ViewTab) {
  if (tab.kind !== 'board') {
    closeTab(tab.id)
    return
  }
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
        run: () => removeTab(tab),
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
      @click="openBoardsOverview()"
    >
      总览
    </button>
    <i
      aria-hidden="true"
      class="tab-divider"
    />
    <div
      class="doc-tabs-scroll"
      @wheel.prevent="scrollTabs"
    >
      <div
        v-for="tab in tabs"
        :key="tab.id"
        class="doc-tab"
        :class="{ active: tab.id === activeTabId }"
        role="tab"
        tabindex="0"
        :aria-selected="tab.id === activeTabId"
        @contextmenu.stop="tabMenu($event, tab)"
        @click="activate(tab)"
        @dblclick="beginRename(tab)"
        @keydown.f2.prevent="beginRename(tab)"
        @keydown.enter.prevent="activate(tab)"
        @keydown.space.prevent="activate(tab)"
        @auxclick.middle.prevent="removeTab(tab)"
      >
        <input
          v-if="renamingId === tab.id"
          v-model="draftName"
          v-focus
          spellcheck="false"
          class="tab-name-input"
          aria-label="画布名称"
          maxlength="80"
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
          >{{ tabLabel(tab) }}</span
        >
        <button
          v-if="tab.kind !== 'board' || tab.boardId"
          type="button"
          class="tab-close"
          :aria-label="tab.kind === 'board' ? '删除画布' : '关闭标签'"
          :disabled="tab.kind === 'board' && state?.busy"
          @pointerdown.prevent
          @click.stop="removeTab(tab)"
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
</template>

<style scoped lang="less">
.doc-tabbar {
  display: flex;
  align-items: stretch;
  min-width: 0;
  flex: none;
  height: 34px;
  padding: 0 8px;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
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
  padding: 0 10px;
  font-size: 11px;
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

  &.active {
    color: #faf8fa;
    background: #ffffff07;
    box-shadow: inset 0 -2px var(--accent);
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
