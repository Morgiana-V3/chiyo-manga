<script setup lang="ts">
import { computed, ref } from 'vue'
import { LayoutGrid, Layers, FileText, Image, Plus, X, Star, Pencil } from 'lucide-vue-next'
import { isAdoptedPage, type Page } from '../../../shared/model'
import { execute, state } from '../editor'
import {
  activeTabId,
  adoptedPageNumber,
  closeTab,
  openBoardTab,
  openOverviewTab,
  openPageTab,
  tabs,
  type ViewTab,
} from '../session'

const project = computed(() => state.value?.project)
const renamingId = ref<string>()
const draftName = ref('')
const vFocus = {
  mounted(element: HTMLInputElement) {
    element.focus()
    element.select()
  },
}

function pageById(id: string): Page | undefined {
  return project.value?.pages.find((entry) => entry.id === id)
}

function tabLabel(tab: ViewTab): string {
  if (tab.kind === 'overview') {
    return '页面总览'
  }
  if (tab.kind === 'board') {
    return tab.name
  }
  if (tab.kind === 'page') {
    const entry = pageById(tab.pageId)
    if (!entry) {
      return '漫画页'
    }
    const num = adoptedPageNumber(entry)
    return num ? `P${num} · ${entry.name}` : `[方案] ${entry.name}`
  }
  return project.value?.assets.find((a) => a.id === tab.assetId)?.name ?? '参考图'
}

function isVariantTab(tab: ViewTab): boolean {
  if (tab.kind !== 'page') {
    return false
  }
  const entry = pageById(tab.pageId)
  return !!entry && !isAdoptedPage(entry)
}

function hasVariants(tab: ViewTab): boolean {
  if (tab.kind !== 'page' || !project.value) {
    return false
  }
  const entry = pageById(tab.pageId)
  return !!entry?.variantGroupId && isAdoptedPage(entry)
}

function activate(tab: ViewTab): void {
  if (tab.kind === 'overview') {
    openOverviewTab()
  } else if (tab.kind === 'board') {
    openBoardTab(tab.boardId)
  } else if (tab.kind === 'page') {
    openPageTab(tab.pageId)
  } else {
    activeTabId.value = tab.id
  }
}

async function addBoard(): Promise<void> {
  if (!project.value || state.value?.busy) {
    return
  }
  const names = new Set(tabs.value.filter((tab) => tab.kind === 'board').map((tab) => tab.name))
  let index = (project.value.boards?.length ?? 0) + 2
  while (names.has(`画布 ${index}`)) {
    index += 1
  }
  const id = crypto.randomUUID()
  await execute({ type: 'board.add', id, name: `画布 ${index}` })
  const board = tabs.value.find((tab) => tab.kind === 'board' && tab.boardId === id)
  if (board) {
    openBoardTab(id)
    beginRename(board)
  }
}

function beginRename(tab: ViewTab): void {
  if (tab.kind === 'board' && !state.value?.busy) {
    renamingId.value = tab.id
    draftName.value = tab.name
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
    aria-label="画布标签栏"
  >
    <div
      class="doc-tabs-scroll"
      role="tablist"
    >
      <div
        v-for="tab in tabs"
        :key="tab.id"
        class="doc-tab"
        :class="{ active: tab.id === activeTabId, variant: isVariantTab(tab) }"
        role="tab"
        tabindex="0"
        :aria-selected="tab.id === activeTabId"
        @click="activate(tab)"
        @dblclick="beginRename(tab)"
        @keydown.f2.prevent="beginRename(tab)"
        @keydown.enter.prevent="activate(tab)"
        @keydown.space.prevent="activate(tab)"
        @auxclick.middle.prevent="closeTab(tab.id)"
      >
        <LayoutGrid
          v-if="tab.kind === 'overview'"
          :size="13"
        />
        <Layers
          v-else-if="tab.kind === 'board'"
          :size="13"
        />
        <FileText
          v-else-if="tab.kind === 'page'"
          :size="13"
        />
        <Image
          v-else
          :size="13"
        />
        <input
          v-if="renamingId === tab.id"
          v-model="draftName"
          v-focus
          class="tab-name-input"
          aria-label="画布名称"
          maxlength="80"
          @click.stop
          @dblclick.stop
          @keydown.enter.stop.prevent="finishRename(tab)"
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
          v-if="tab.kind === 'board' && tab.id === activeTabId && renamingId !== tab.id"
          type="button"
          class="tab-close"
          title="重命名画布 F2"
          aria-label="重命名画布"
          @click.stop="beginRename(tab)"
          @keydown.stop
        >
          <Pencil :size="11" />
        </button>
        <Star
          v-if="hasVariants(tab)"
          :size="11"
          class="adopted-star"
          title="正式采用版"
        />
        <button
          v-if="tab.kind !== 'board'"
          type="button"
          class="tab-close"
          aria-label="关闭标签"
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
      @click="addBoard"
    >
      <Plus :size="14" />新建画布
    </button>
  </nav>
</template>

<style scoped lang="less">
.doc-tabbar {
  display: flex;
  align-items: stretch;
  flex-shrink: 0;
  height: 39px;
  padding: 0 6px;
  background: #1e1f24;
  border-bottom: 1px solid var(--line);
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
  background: #24252b;
  border-right: 1px solid #2e3038;
  border-top: 2px solid transparent;
  cursor: pointer;
  user-select: none;
  flex-shrink: 0;

  &:hover {
    color: #e3e3e7;
    background: #2c2d34;
  }

  &.active {
    color: #f3dce3;
    background: #2b2c32;
    border-top-color: var(--accent);
  }

  &.variant {
    color: #d7c38a;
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

.adopted-star {
  color: #e8b86d;
  flex-shrink: 0;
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
  opacity: 0.65;

  &:hover {
    opacity: 1;
    background: #42434c;
  }
}

.add-tab-btn {
  align-self: center;
  min-height: 27px;
  margin-left: 4px;
  padding: 3px 8px;
  background: transparent;
  border-color: transparent;
  flex-shrink: 0;
}
</style>
