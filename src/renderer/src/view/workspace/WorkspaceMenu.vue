<template>
  <header
    class="view--workspace-menu app-header section-heading-row"
    :class="{ 'is-menu-open': menu }"
    @keydown.esc="menu = ''"
  >
    <img
      width="96"
      height="96"
      class="app-icon media-img"
      src="/icon.png"
      alt=""
    />
    <strong class="wordmark emphasis-text">千代</strong>
    <nav
      ref="container"
      class="app-menubar"
      aria-label="应用菜单"
      @click="closeAfterAction"
    >
      <div
        v-for="name in menus"
        :key="name"
        class="file-menu"
        @mouseenter="hoverMenu(name)"
        @keydown="navigate($event, name)"
      >
        <button
          class="toggle-option control-btn"
          :class="{ 'is-active': menu === name }"
          :aria-expanded="menu === name"
          aria-haspopup="menu"
          @click="toggleMenu($event, name)"
        >
          {{ name }}
        </button>
        <Transition name="app-menu">
          <div
            v-if="menu === name"
            class="menu-popup"
            role="menu"
            :aria-label="name"
          >
            <template v-if="name === '文件'">
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="fileAction('new')"
              >
                <FilePlus2 :size="15" />新建作品
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="fileAction('open')"
              >
                <FolderOpen :size="15" />打开工程…<kbd class="shortcut-key">Ctrl+O</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="editorDialog.openRecent()"
              >
                <History :size="15" />最近工程…<kbd class="shortcut-key">Ctrl+Shift+O</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="fileAction('save')"
              >
                <Save :size="15" />保存<kbd class="shortcut-key">Ctrl+S</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="fileAction('saveAs')"
              >
                <SaveAll :size="15" />另存为…<kbd class="shortcut-key">Ctrl+Shift+S</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="startRename"
              >
                <Pencil :size="15" />重命名作品…
              </button>
              <div
                class="menu-break"
                role="separator"
              />
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="exportFile('html')"
              >
                <BookOpenCheck :size="15" />导出离线试读 HTML…
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="exportFile('social')"
              >
                <GalleryVerticalEnd :size="15" />导出长图与图集…
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="exportFile('cbz')"
              >
                <FileArchive :size="15" />导出漫画 CBZ…
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="exportFile('pdf')"
              >
                <FileText :size="15" />印刷 PDF…
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="state?.busy"
                @click="exportFile('confirmed-cbz')"
              >
                <FileOutput :size="15" />从定稿 CBZ 生成印刷 PDF…
              </button>
              <div
                class="menu-break"
                role="separator"
              />
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                @click="openAiSettings"
              >
                <Settings2 :size="15" />设置
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                @click="openMcp"
              >
                <Plug :size="15" />MCP 连接
              </button>
            </template>
            <template v-else-if="name === '编辑'">
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="!state?.canUndo || state.busy"
                @click="commandService.execute({ type: 'history.undo' })"
              >
                <Undo2 :size="15" />撤销<kbd class="shortcut-key">Ctrl+Z</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="!state?.canRedo || state.busy"
                @click="commandService.execute({ type: 'history.redo' })"
              >
                <Redo2 :size="15" />重做<kbd class="shortcut-key">Ctrl+Y</kbd>
              </button>
            </template>
            <template v-else-if="name === '帮助'">
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                @click="openCommand('shortcuts')"
              >
                <Keyboard :size="15" />快捷键速查<kbd class="shortcut-key">Ctrl+/</kbd>
              </button>
              <div
                class="menu-break"
                role="separator"
              />
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                @click="openAiSettings"
              >
                <Settings2 :size="15" />设置
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                @click="openMcp"
              >
                <Plug :size="15" />MCP 连接
              </button>
            </template>
            <template v-else>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="!state || state.busy"
                @click="openReader"
              >
                <BookOpen :size="15" />试读书稿<kbd class="shortcut-key">F5</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="!state"
                @click="openCommand('jump')"
              >
                <Search :size="15" />快速跳转<kbd class="shortcut-key">Ctrl+K</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="activeTab?.kind !== 'board'"
                @click="view('fit')"
              >
                <Maximize2 :size="15" />适合窗口<kbd class="shortcut-key">Ctrl+0</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="activeTab?.kind !== 'board'"
                @click="view(1)"
              >
                <Scan :size="15" />实际大小 100%<kbd class="shortcut-key">Ctrl+1</kbd>
              </button>
              <button
                class="control-btn"
                role="menuitem"
                tabindex="-1"
                :disabled="activeTab?.kind !== 'board'"
                @click="view(2)"
              >
                <ZoomIn :size="15" />放大到 200%
              </button>
            </template>
          </div>
        </Transition>
      </div>
    </nav>
    <button
      v-if="state"
      class="project-name control-btn"
      :disabled="state.busy"
      :aria-label="'重命名作品 ' + state.project.name"
      :data-tooltip="state.project.name + ' · 重命名作品'"
      @click="startRename"
    >
      <span class="item-text">{{ state.project.name }}</span>
      <Pencil :size="12" />
    </button>
    <div class="header-actions">
      <button
        v-if="draftCount"
        class="save-indicator has-drafts control-btn"
        :aria-label="hasCacheFailure ? '本机恢复副本写入失败，查看文稿草稿' : '查看文稿草稿'"
        :title="
          hasCacheFailure ? '本机恢复副本写入失败，请及时保存工程' : '查看未应用的剧本或台词修改'
        "
        @click="viewDrafts"
      >
        {{ hasCacheFailure ? '恢复副本写入失败' : '草稿 · ' + draftCount }}
      </button>
      <span
        v-if="state?.fileIssue && !isSavingProject"
        class="save-indicator file-issue item-text"
        role="status"
        :title="state.fileIssue.message"
      >
        {{ state.fileIssue.kind === 'review' ? '有新版本' : '同步暂停' }}
      </span>
      <span
        v-else-if="state?.dirty && !draftCount && !isSavingProject"
        class="save-indicator item-text"
        >未保存</span
      >
      <button
        class="control-btn"
        aria-label="撤销"
        data-tooltip="撤销"
        data-shortcut="Ctrl+Z"
        :disabled="!state?.canUndo || state.busy"
        @click="commandService.execute({ type: 'history.undo' })"
      >
        <Undo2 :size="15" />
      </button>
      <button
        class="control-btn"
        aria-label="重做"
        data-tooltip="重做"
        data-shortcut="Ctrl+Y"
        :disabled="!state?.canRedo || state.busy"
        @click="commandService.execute({ type: 'history.redo' })"
      >
        <Redo2 :size="15" />
      </button>
      <i class="header-divider" />
      <button
        class="control-btn"
        aria-label="设置"
        data-tooltip="设置"
        @click="openAiSettings"
      >
        <Settings2 :size="15" />
      </button>
      <button
        v-if="pendingProposals"
        class="toggle-option is-active control-btn"
        aria-label="查看待审阅的 MCP 方案"
        title="查看待审阅的 MCP 方案"
        @click="openMcp"
      >
        <Plug :size="14" /><span class="mcp-name">MCP</span>
        <span class="pending-dot item-text" />
      </button>
      <button
        v-if="isSavingProject"
        class="save-action is-dirty control-btn"
        aria-busy="true"
        disabled
      >
        <Save :size="15" />
        {{ state?.fileReview ? '待确认' : '保存中…' }}
      </button>
      <button
        v-else-if="state?.fileIssue?.kind === 'review'"
        class="save-action is-dirty control-btn"
        :data-tooltip="state.fileIssue.message"
        :disabled="state.busy"
        data-shortcut="Ctrl+S"
        @click="documentService.dispatchFileCommand('save')"
      >
        <Save :size="15" />
        对比保存
      </button>
      <button
        v-else-if="state?.fileIssue"
        aria-label="另存当前版本"
        class="save-action is-dirty control-btn"
        :data-tooltip="state.fileIssue.message"
        :disabled="state.busy"
        @click="documentService.dispatchFileCommand('saveAs')"
      >
        <SaveAll :size="15" />
        另存为
      </button>
      <button
        v-else
        aria-label="保存"
        class="save-action control-btn"
        :class="{ 'is-dirty': state?.dirty || draftCount }"
        :data-tooltip="draftCount ? '应用文稿修改并保存工程' : '保存工程'"
        data-shortcut="Ctrl+S"
        :disabled="state?.busy"
        @click="documentService.dispatchFileCommand('save')"
      >
        <Check
          v-if="state?.filePath && !state.dirty && !draftCount"
          :size="15"
        /><Save
          v-else
          :size="15"
        />
        <template v-if="state?.filePath && !state.dirty && !draftCount">
          {{ state.activities.at(-1)?.source === '同步' ? '已同步' : '已保存' }}
        </template>
        <template v-else>保存</template>
      </button>
    </div>
  </header>
  <ScriptDraftDialog v-if="scriptDraftView && state" />
  <PromptDialog
    v-if="isRenaming && state"
    title="重命名作品"
    label="作品名称"
    :initial-value="state.project.name"
    @close="isRenaming = false"
    @submit="rename"
  />
</template>

<script lang="ts" setup>
/** 组织桌面应用菜单、工程名和保存操作，处理菜单导航及文件状态反馈。 */
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  BookOpen,
  Check,
  FilePlus2,
  FileOutput,
  FolderOpen,
  History,
  SaveAll,
  BookOpenCheck,
  FileArchive,
  GalleryVerticalEnd,
  FileText,
  Maximize2,
  Pencil,
  Search,
  Keyboard,
  ZoomIn,
  Scan,
  Save,
  Plug,
  Undo2,
  Redo2,
  Settings2,
} from 'lucide-vue-next'

import { workspaceService, activeTab } from '@/renderer/src/store/workspace'
import {
  letteringSession,
  scriptDrafts,
  draftCount,
  scriptDraftView,
  hasCacheFailure,
} from '@/renderer/src/store/lettering-session'
import {
  editorReview,
  editorDialog,
  exportManuscript,
  isSavingProject,
  state,
  commandService,
  documentService,
} from '@/renderer/src/service/editor'
import { contextMenu } from '@/renderer/src/store/context-menu'
import PromptDialog from '@/renderer/src/component/PromptDialog.vue'
import ScriptDraftDialog from '@/renderer/src/view/script/ScriptDraftDialog.vue'

const emit = defineEmits<{
  shortcuts: []
  jump: []
  fit: []
  zoom: [value: number]
}>()

const menu = ref('')
const isRenaming = ref(false)
const container = ref<HTMLElement>()

const pendingProposals = computed(
  () => state.value?.proposals.filter((proposal) => proposal.status === 'pending').length ?? 0,
)
const menus = ['文件', '编辑', '视图', '帮助']
const viewDrafts = () => {
  if (scriptDrafts.size) {
    letteringSession.openScriptDrafts(state.value?.project.activePageId)
  } else {
    letteringSession.updateView({ open: true, filter: 'drafts', find: '', speaker: '', page: '' })
    workspaceService.openBoardsOverview('manuscript')
  }
}

const close = (event: Event): void => {
  if (!container.value?.contains(event.target as Node)) {
    dismiss()
    priorFocus = undefined
  }
}

const fileAction = async (command: 'new' | 'open' | 'save' | 'saveAs'): Promise<void> => {
  menu.value = ''
  await documentService.dispatchFileCommand(command)
}

const startRename = () => {
  menu.value = ''
  isRenaming.value = true
}
const rename = async (name: string) => {
  if (name !== state.value?.project.name) {
    await commandService.execute({ type: 'project.rename', name })
  }
  isRenaming.value = false
}

const view = (value: number | 'fit'): void => {
  menu.value = ''
  if (value === 'fit') {
    emit('fit')
  } else {
    emit('zoom', value)
  }
}

const openCommand = (command: 'shortcuts' | 'jump') => {
  menu.value = ''
  if (command === 'shortcuts') {
    emit('shortcuts')
  } else {
    emit('jump')
  }
}

const openReader = () => {
  menu.value = ''
  workspaceService.openReader()
}

const openAiSettings = (): void => {
  menu.value = ''
  editorDialog.openSettings()
}

const openMcp = (): void => {
  menu.value = ''
  editorDialog.openMcp()
}

const exportFile = (format: 'cbz' | 'pdf' | 'html' | 'social' | 'confirmed-cbz') => {
  menu.value = ''
  if (format === 'confirmed-cbz') {
    void exportManuscript('pdf')
  } else {
    editorReview.openExport(format)
  }
}

const menuButton = (name: string) => {
  return container.value?.querySelectorAll<HTMLButtonElement>('.file-menu > button')[
    menus.indexOf(name)
  ]
}
const hoverMenu = (name: string) => {
  if (!menu.value || menu.value === name) return
  // 旧菜单消失时将焦点交给新的菜单标题，让键盘导航继续生效。
  if (container.value?.contains(document.activeElement)) {
    menuButton(name)?.focus({ preventScroll: true })
  }
  menu.value = name
}
const toggleMenu = (event: MouseEvent, name: string) => {
  if (menu.value === name) {
    dismiss()
    return
  }
  menu.value = name
  if (event.detail === 0) {
    void nextTick(() =>
      menuButton(name)
        ?.parentElement?.querySelector<HTMLButtonElement>('[role="menuitem"]:enabled')
        ?.focus(),
    )
  }
}
const navigate = async (event: KeyboardEvent, name: string) => {
  if (event.key === 'Tab') {
    if (menu.value) {
      menuButton(menu.value)?.focus()
    }
    priorFocus = undefined
    dismiss()
    return
  }
  const isHorizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  if (!isHorizontal && !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
  if (isHorizontal) {
    const next = (menus.indexOf(name) + step + menus.length) % menus.length
    menuButton(menus[next])?.focus()
    if (!menu.value) return
    name = menus[next]
  }
  menu.value = name
  await nextTick()
  const parent = container.value?.querySelector('button[aria-expanded="true"]')?.parentElement
  const items = Array.from(
    parent?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? [],
  )
  if (!items.length) return
  const current = items.findIndex((item) => item === document.activeElement)
  let target = (current + step + items.length) % items.length
  if (current < 0) {
    target = step > 0 || isHorizontal ? 0 : items.length - 1
  }
  if (event.key === 'Home') {
    target = 0
  }
  if (event.key === 'End') {
    target = items.length - 1
  }
  items[target].focus()
}

const closeAfterAction = (event: MouseEvent) => {
  if (event.target instanceof Element && event.target.closest('[role="menuitem"]')) {
    dismiss()
  }
}
const dismiss = () => {
  menu.value = ''
}
let priorFocus: HTMLElement | undefined
const leaveMenu = () => {
  const target = priorFocus
  priorFocus = undefined
  dismiss()
  if (target?.isConnected && target !== document.body) {
    target.focus({ preventScroll: true })
  }
  // 画布空白处没有可供恢复的原焦点。
  if (
    container.value?.contains(document.activeElement) &&
    document.activeElement instanceof HTMLElement
  ) {
    document.activeElement.blur()
  }
}
const menuKeys = (event: KeyboardEvent) => {
  if (
    event.isComposing ||
    event.keyCode === 229 ||
    contextMenu.value ||
    document.querySelector('dialog[open]')
  )
    return
  if (event.key === 'F10' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (container.value?.contains(document.activeElement)) {
      leaveMenu()
      return
    }
    priorFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    menuButton(menus[0])?.focus()
    return
  }
  if (
    menu.value &&
    (event.key === 'F5' ||
      event.key === '?' ||
      ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.length === 1))
  ) {
    menuButton(menu.value)?.focus({ preventScroll: true })
    dismiss()
    return
  }
  if (event.key !== 'Escape') return
  if (menu.value) {
    event.preventDefault()
    event.stopPropagation()
    menuButton(menu.value)?.focus()
    dismiss()
  } else if (priorFocus && container.value?.contains(document.activeElement)) {
    event.preventDefault()
    event.stopPropagation()
    leaveMenu()
  }
}
onMounted(() => {
  window.addEventListener('pointerdown', close, true)
  window.addEventListener('contextmenu', close, true)
  window.addEventListener('blur', dismiss)
  window.addEventListener('keydown', menuKeys, true)
})
onUnmounted(() => {
  window.removeEventListener('pointerdown', close, true)
  window.removeEventListener('contextmenu', close, true)
  window.removeEventListener('blur', dismiss)
  window.removeEventListener('keydown', menuKeys, true)
})
</script>

<style lang="less" scoped>
:where(.view--workspace-menu) {
  &.app-header .menu-popup .control-btn {
    gap: 10px;
    min-height: 32px;
  }

  .menu-popup :where(.vector-img, .lucide) {
    color: var(--text-muted);
  }

  &.app-header .menu-popup .menu-break {
    margin: 4px 6px;
    border-top: 1px solid var(--line);
  }

  &.app-header .menu-popup .control-btn:enabled:hover,
  .file-menu > .control-btn[aria-expanded='true'] {
    background: var(--control-hover);
  }

  .wordmark {
    margin-right: 9px;
    font-size: 15px;
    letter-spacing: 0.08em;
    user-select: none;
  }

  .project-name {
    position: absolute;
    left: 50%;
    max-width: clamp(126px, calc(100% - 950px), 380px);
    border-color: transparent;
    background: transparent;
    font-size: 13px;
    font-weight: 500;
    transform: translateX(-50%);
  }

  .project-name .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .project-name :where(.vector-img, .lucide) {
    color: var(--text-muted);
    opacity: 0;
    transition: opacity var(--motion-fast);
  }

  .project-name:is(:hover, :focus-visible) :where(.vector-img, .lucide) {
    opacity: 1;
  }

  .header-divider {
    width: 1px;
    height: 14px;
    margin-inline: 6px;
    background: var(--line-strong);
  }

  .header-actions {
    color: #c9c7d1;
  }

  .header-actions .save-action {
    min-width: 75px;
    margin-left: 4px;
  }

  .header-actions .save-action.is-dirty {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .header-actions .save-action.is-dirty:hover {
    background: #f6a9bc30;
  }

  // 当草稿或待审提示占用额外宽度时，固定居中的长书名会覆盖右侧操作。
  @media (width > 940px) {
    &.app-header:has(.has-drafts, .file-issue, .pending-dot) {
      .project-name {
        position: static;
        flex: 0 1 auto;
        min-width: 0;
        margin-inline: auto;
        transform: none;
      }

      .header-actions {
        margin-left: 0;
      }
    }
  }

  @media (width <= 1130px) {
    .save-indicator:not(.has-drafts, .file-issue) {
      margin-left: 4px;
      font-size: 0;
    }
  }

  @media (width <= 940px) {
    &.app-header {
      gap: 4px;
    }

    .wordmark,
    .header-divider {
      display: none;
    }

    .project-name {
      position: static;
      flex: 0 1 auto;
      min-width: 0;
      max-width: none;
      margin-inline: auto;
      transform: none;
    }

    .project-name :where(.vector-img, .lucide) {
      display: none;
    }

    .header-actions {
      margin-left: 0;
    }

    .header-actions > .control-btn {
      padding-inline: 6px;
    }
  }

  @media (width <= 880px) {
    .app-icon,
    .mcp-name {
      display: none;
    }

    .file-menu > .control-btn {
      padding-inline: 7px;
      white-space: nowrap;
    }

    .project-name {
      padding-inline: 5px;
    }

    .save-indicator.has-drafts {
      max-width: 64px;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .save-indicator.file-issue {
      font-size: 0;
    }

    .header-actions .save-action {
      min-width: 54px;
      margin-left: 0;
      white-space: nowrap;
    }
  }

  @media (684px < width <= 750px) {
    &.app-header:has(.has-drafts, .file-issue, .pending-dot) {
      padding-left: 6px;

      .file-menu > .control-btn {
        padding-inline: 5px;
      }

      .header-actions > .control-btn {
        padding-inline: 4px;
      }
    }
  }

  @media (width <= 684px) {
    &.app-header {
      position: relative;
      display: grid;
      gap: 0 6px;
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-rows: 38px auto;
      height: auto;
      padding: 0 7px 5px;
    }

    .app-menubar {
      grid-column: 1 / -1;
      justify-self: start;
    }

    .file-menu {
      position: static;
    }

    .menu-popup {
      top: 38px;
      left: 7px;
    }

    .project-name {
      justify-content: flex-start;
      margin-inline: 0;
    }

    .save-indicator.file-issue {
      display: none;
    }
  }
}
</style>
