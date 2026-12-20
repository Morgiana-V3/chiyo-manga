<template>
  <div class="view--tab-bar tab-row">
    <WorkspacePanelBar
      :panel="panel"
      :on-board="activeTab.kind === 'board'"
      @toggle="$emit('togglePanel')"
    />
    <nav
      class="doc-tabbar"
      role="tablist"
      aria-label="画布标签栏"
      @keydown="navigateChoices({ event: $event })"
      @contextmenu.stop="tabMenu($event)"
    >
      <button
        class="doc-tab overview-tab toggle-option control-btn"
        aria-label="总览"
        role="tab"
        :aria-selected="activeTabId === 'boards-overview'"
        :tabindex="activeTabId === 'boards-overview' ? 0 : -1"
        :class="{ 'is-active': activeTabId === 'boards-overview' }"
        @click="workspaceService.openBoardsOverview(overviewMode)"
      >
        <LayoutGrid :size="15" /><span class="command-name">总览</span>
      </button>
      <i
        aria-hidden="true"
        class="tab-divider"
      />
      <div class="tab-window">
        <button
          v-if="hasMoreLeft"
          class="tab-scroll left control-btn"
          aria-label="向左滚动标签"
          tabindex="-1"
          @pointerdown.prevent
          @click="moveStrip(-1)"
        >
          <ChevronLeft :size="14" />
        </button>
        <div
          ref="tabStrip"
          class="doc-tabs-scroll"
          @wheel.prevent="scrollTabs"
          @scroll.passive="checkOverflow"
        >
          <div
            v-for="tab in stripTabs"
            :key="tab.id"
            role="presentation"
            class="tab-slot"
          >
            <input
              v-if="renamingId === tab.id"
              v-model="draftName"
              v-focus
              spellcheck="false"
              class="tab-name-input field-input"
              aria-label="画布名称"
              maxlength="100"
              required
              :aria-invalid="!draftName.trim() || undefined"
              :title="draftName.trim() ? '' : '画布名称不能为空'"
              @click.stop
              @dblclick.stop
              @keydown.enter.stop.prevent="
                endRename({ event: $event, tab, isCommitRequested: true })
              "
              @keydown.ctrl.z="undoNewBoard($event, tab)"
              @keydown.space.stop
              @keydown.esc.stop.prevent="
                endRename({ event: $event, tab, isCommitRequested: false })
              "
              @blur="finishRename(tab)"
            />
            <button
              v-else
              type="button"
              :data-closable="tab.kind === 'asset' || undefined"
              class="doc-tab toggle-option control-btn"
              :class="{ 'is-active': tab.id === activeTabId }"
              role="tab"
              :tabindex="tab.id === activeTabId && renamingId !== tab.id ? 0 : -1"
              :aria-selected="tab.id === activeTabId"
              :draggable="canLink(tab)"
              @dragstart="dragSource($event, tab)"
              @contextmenu.stop="tabMenu($event, tab)"
              @click="activate(tab)"
              @dblclick="beginRename(tab)"
              @keydown.f2.self.stop.prevent="beginRename(tab)"
              @auxclick.middle.prevent="workspaceService.closeTab(tab.id)"
            >
              <component
                :is="tab.kind === 'board' ? Frame : Image"
                :size="14"
              />

              <span
                class="doc-tab-title item-text"
                :title="canLink(tab) ? tabLabel(tab) + ' · 拖入画布创建联动' : tabLabel(tab)"
                >{{ tabLabel(tab) }}</span
              >
            </button>
            <button
              v-if="tab.kind === 'asset'"
              type="button"
              class="tab-close control-btn"
              :aria-label="'关闭标签 ' + tabLabel(tab)"
              title="关闭标签"
              :tabindex="tab.id === activeTabId ? 0 : -1"
              @pointerdown.prevent
              @click.stop="workspaceService.closeTab(tab.id)"
              @keydown.stop
            >
              <X :size="11" />
            </button>
          </div>
        </div>
        <button
          v-if="hasMoreRight"
          class="tab-scroll right control-btn"
          aria-label="向右滚动标签"
          tabindex="-1"
          @pointerdown.prevent
          @click="moveStrip(1)"
        >
          <ChevronRight :size="14" />
        </button>
      </div>
      <button
        type="button"
        class="add-tab-btn control-btn"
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
        class="ghost quick-find control-btn"
        aria-label="快速跳转"
        @click="$emit('jump')"
      >
        <Search :size="14" /><span class="command-name">快速跳转</span>
        <kbd class="shortcut-key">Ctrl K</kbd>
      </button>
      <i
        aria-hidden="true"
        class="tab-divider"
      />
      <button
        class="ghost control-btn"
        data-shortcut="F5"
        aria-label="试读"
        data-tooltip="试读书稿"
        :disabled="state?.busy"
        @click="workspaceService.openReader()"
      >
        <BookOpen :size="15" /><span class="command-name">试读</span>
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 管理画布和预览标签的选择、关闭、重命名与滚动，并提供翻页和快速跳转入口。 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Frame,
  Image,
  LayoutGrid,
  Plus,
  Search,
  X,
} from 'lucide-vue-next'

import {
  workspaceService,
  activeTabId,
  activeTab,
  overviewMode,
  tabs,
  type ViewTab,
} from '@/renderer/src/store/workspace'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { type MenuItem, menuService } from '@/renderer/src/store/context-menu'
import { state, commandService } from '@/renderer/src/service/editor'
import { composition } from '@/renderer/src/store/composition-context'
import { portalDragType } from '@/renderer/src/service/board'
import type { WorkspaceLeftDockPanel } from '@/renderer/src/view/workspace/WorkspaceLeftDock'
import PageNavigation from '@/renderer/src/view/book/PageNavigation.vue'

import WorkspacePanelBar from './WorkspacePanelBar.vue'

defineProps<{ panel?: WorkspaceLeftDockPanel }>()
defineEmits<{ jump: []; togglePanel: [panel?: WorkspaceLeftDockPanel] }>()
const tabStrip = ref<HTMLElement>()
const hasMoreLeft = ref(false)
const hasMoreRight = ref(false)
let observer: ResizeObserver | undefined
const checkOverflow = () => {
  const strip = tabStrip.value
  if (!strip) return
  hasMoreLeft.value = strip.scrollLeft > 1
  hasMoreRight.value = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1
}
const moveStrip = (direction: number) => {
  const strip = tabStrip.value
  if (!strip) return
  strip.scrollBy({
    left: direction * Math.max(100, strip.clientWidth * 0.75),
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

const revealActive = () => {
  tabStrip.value
    ?.querySelector('.is-active,.tab-name-input')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  checkOverflow()
}

onMounted(() => {
  if (!tabStrip.value) return
  observer = new ResizeObserver(revealActive)
  observer.observe(tabStrip.value)
})
onUnmounted(() => observer?.disconnect())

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
    if (page) {
      recentPages.value = [id, ...recentPages.value.filter((old) => old !== id)].slice(0, 3)
    }
  },
  { immediate: true },
)
// 完整画页列表由页面选择器提供，这里只保留正在使用的标签。
const stripTabs = computed(() => {
  if (pageTabs.value.length <= 4) return tabs.value
  const recent = new Set(recentPages.value)
  if (!pageTabs.value.some((t) => recent.has(t.id))) {
    recent.add(pageTabs.value[0].id)
  }
  return tabs.value.filter(
    (t) => t.kind !== 'board' || !t.folio || t.id === activeTabId.value || recent.has(t.id),
  )
})
const newBoardId = ref<string>()
const renamingId = ref<string>()
const draftName = ref('')

const tabLabel = (tab: ViewTab): string => {
  if (tab.kind === 'board') return [tab.folio, tab.name].filter(Boolean).join(' · ')
  if (tab.kind === 'asset')
    return project.value?.assets.find((a) => a.id === tab.assetId)?.name ?? '参考图'
  return '总览'
}

watch([activeTabId, () => stripTabs.value.map(tabLabel).join('\n'), renamingId], revealActive, {
  flush: 'post',
})
const endRename = ({
  event,
  tab,
  isCommitRequested,
}: {
  event: KeyboardEvent
  tab: ViewTab
  isCommitRequested: boolean
}) => {
  const input = event.currentTarget as HTMLInputElement
  const slot = input.closest<HTMLElement>('.tab-slot')
  if (isCommitRequested && !draftName.value.trim()) {
    input.select()
    return
  }
  if (isCommitRequested) {
    finishRename(tab)
  } else {
    renamingId.value = undefined
    newBoardId.value = undefined
  }
  void nextTick(() => slot?.querySelector<HTMLButtonElement>('[role="tab"]')?.focus())
}
const vFocus = {
  mounted(element: HTMLInputElement) {
    element.focus()
    element.select()
  },
}

const canLink = (tab: ViewTab) => {
  return (
    tab.kind === 'board' &&
    activeTab.value.kind === 'board' &&
    tab.id !== activeTabId.value &&
    !renamingId.value &&
    !state.value?.busy
  )
}
const dragSource = (event: DragEvent, tab: ViewTab) => {
  if (tab.kind !== 'board' || !canLink(tab) || !event.dataTransfer || !project.value) return
  event.dataTransfer.effectAllowed = 'copy'
  event.dataTransfer.setData(portalDragType, project.value.id + '/' + (tab.boardId ?? 'default'))
}
const activate = (tab: ViewTab) => {
  if (tab.kind === 'board') {
    workspaceService.openBoardTab(tab.boardId)
  } else {
    workspaceService.activateTab(tab.id)
  }
}

const addBoard = async (): Promise<void> => {
  const board = await workspaceService.createBoard()
  if (board?.kind === 'board') {
    workspaceService.openBoardTab(board.boardId)
    beginRename(board)
    newBoardId.value = board.boardId
  }
}

const removeBoard = async (tab: Extract<ViewTab, { kind: 'board' }>) => {
  if (!tab.boardId || state.value?.busy) {
    return
  }
  if (renamingId.value === tab.id) {
    renamingId.value = undefined
    newBoardId.value = undefined
  }
  await workspaceService.deleteBoard(tab.boardId, tab.name)
}

const scrollTabs = (event: WheelEvent) => {
  const container = event.currentTarget as HTMLElement
  container.scrollLeft +=
    Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
}

const tabMenu = (event: MouseEvent, tab?: ViewTab) => {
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
    entries.push({ label: '关闭该标签', run: () => workspaceService.closeTab(tab.id) })
  }
  menuService.open(event, entries)
}
const beginRename = (tab: ViewTab): void => {
  if (tab.kind === 'board' && !state.value?.busy) {
    newBoardId.value = undefined
    renamingId.value = tab.id
    draftName.value = tab.name
  }
}

const undoNewBoard = (event: KeyboardEvent, tab: ViewTab) => {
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
    void commandService.execute({ type: 'history.undo' })
  }
}
const finishRename = (tab: ViewTab): void => {
  if (tab.kind !== 'board' || renamingId.value !== tab.id) {
    return
  }
  renamingId.value = undefined
  const name = draftName.value.trim()
  if (name && name !== tab.name) {
    void commandService.execute({ type: 'board.rename', boardId: tab.boardId, name })
  }
}
</script>

<style lang="less" scoped>
:where(.view--tab-bar) {
  &.tab-row {
    display: flex;
    flex: none;
    height: 40px;
    padding: 0 10px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }

  .tab-commands {
    display: flex;
    align-items: center;
    flex: none;
    color: var(--text-muted);
  }

  .tab-commands .control-btn:hover {
    color: var(--text);
  }

  .quick-find .shortcut-key {
    padding: 1px 5px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    font: inherit;
    font-size: 10px;
  }

  .doc-tabbar {
    display: flex;
    align-items: stretch;
    gap: 2px;
    flex: 1 1 0;
    min-width: 0;
    -webkit-app-region: no-drag;
  }

  .tab-divider {
    flex: none;
    align-self: center;
    width: 1px;
    height: 14px;
    margin: 0 4px;
    background: var(--line);
  }

  .tab-window {
    position: relative;
    display: flex;
    min-width: 0;
  }

  .tab-scroll {
    position: absolute;
    z-index: 1;
    inset-block: 0;
    padding: 0 3px;
    border: 0;
    border-radius: 0;
    background: var(--surface);
    color: var(--text-muted);
    animation: surface-in var(--motion-fast) var(--ease-out);
  }

  .tab-scroll.left {
    left: 0;
    box-shadow: 4px 0 6px #0003;
  }

  .tab-scroll.right {
    right: 0;
    box-shadow: -4px 0 6px #0003;
  }

  .doc-tabs-scroll {
    display: flex;
    align-items: stretch;
    gap: 2px;
    flex: 0 1 auto;
    min-width: 0;
    overflow-x: auto;
    scroll-padding-inline: 22px;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .tab-slot {
    position: relative;
    display: inline-flex;
    align-items: stretch;
    flex: none;
    min-width: 0;
    max-width: 210px;
  }

  .doc-tab[data-closable] {
    padding-right: 40px;
  }

  .doc-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    max-width: 210px;
    padding: 0 14px;
    border: 0;
    border-radius: 0;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
    cursor: pointer;
    user-select: none;
    transition: var(--button-transition);

    &:hover {
      background: #ffffff05;
      color: #e3e3e7;
    }

    &:focus-visible {
      outline-offset: -2px;
    }

    &.is-active {
      position: relative;
      background: linear-gradient(transparent, #f6a9bc0e);
      color: var(--text);
    }
  }

  .doc-tab.is-active::after {
    content: '';
    position: absolute;
    inset: auto 0 -1px;
    height: 2px;
    border-radius: 2px;
    background: var(--accent);
    animation: tab-bar-select-tab var(--motion-panel) var(--ease-out);
  }

  .doc-tab.is-active > :where(.vector-img, .lucide) {
    color: var(--accent);
  }

  .doc-tab-title {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tab-name-input {
    align-self: center;
    width: 124px;
    padding: 3px 5px;
    margin: 0 14px;
    border-color: var(--accent);
  }

  .tab-close {
    position: absolute;
    top: 50%;
    right: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 20px;
    height: 20px;
    min-height: 16px;
    padding: 0;
    margin-left: 2px;
    border: 0;
    border-radius: 3px;
    background: transparent;
    opacity: 0;
    transform: translateY(-50%);
    transition:
      opacity var(--motion-fast),
      background-color var(--motion-fast);

    &:hover {
      background: #42434c;
      opacity: 1;
    }
  }

  .doc-tab.is-active + .tab-close,
  .tab-slot:hover .tab-close,
  .tab-slot:focus-within .tab-close {
    opacity: 0.8;
  }

  .add-tab-btn {
    flex-shrink: 0;
    align-self: center;
    min-height: 27px;
    padding: 0 8px;
    margin-left: 4px;
    border-color: transparent;
    background: transparent;
  }

  @media (width <= 780px) {
    &.tab-row {
      padding-inline: 4px;
    }

    .command-name,
    .quick-find .shortcut-key,
    .tab-divider {
      display: none;
    }

    .doc-tab,
    .add-tab-btn,
    .tab-commands > .control-btn {
      padding-inline: 7px;
    }

    .tab-slot {
      max-width: min(160px, 100%);
    }

    .doc-tab[data-closable] {
      min-width: 0;
      padding-right: 32px;
    }
  }
}

@keyframes tab-bar-select-tab {
  from {
    opacity: 0;
    transform: scaleX(0.35);
  }
}
</style>
