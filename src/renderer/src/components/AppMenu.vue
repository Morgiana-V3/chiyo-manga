<script setup lang="ts">
import PromptModal from './PromptModal.vue'
import ScriptDraftDialog from './ScriptDraftDialog.vue'
import {
  scriptDrafts,
  draftCount,
  openScriptDrafts,
  scriptDraftView,
  cacheFailure,
  review,
} from '../lettering-session'
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  BookOpen,
  Check,
  FilePlus2,
  FileOutput,
  FolderOpen,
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
import {
  aiSettingsOpen,
  execute,
  file,
  exportManuscript,
  manuscriptExportFormat,
  mcpDialogOpen,
  savingProject,
  state,
} from '../editor'
import { activeTab, readerOpen, openBoardsOverview } from '../session'
const emit = defineEmits<{
  shortcuts: []
  jump: []
  fit: []
  zoom: [value: number]
}>()

const menu = ref('')
const renaming = ref(false)
const container = ref<HTMLElement>()

const pendingProposals = computed(
  () => state.value?.proposals.filter((proposal) => proposal.status === 'pending').length ?? 0,
)
const menus = ['文件', '编辑', '视图', '帮助']
function viewDrafts() {
  if (scriptDrafts.size) openScriptDrafts(state.value?.project.activePageId)
  else {
    Object.assign(review, { open: true, filter: 'drafts', find: '', speaker: '', page: '' })
    openBoardsOverview('manuscript')
  }
}

function close(event: Event): void {
  if (!container.value?.contains(event.target as Node)) {
    menu.value = ''
  }
}

async function fileAction(command: 'new' | 'open' | 'save' | 'saveAs'): Promise<void> {
  menu.value = ''
  await file(command)
}

function startRename() {
  menu.value = ''
  renaming.value = true
}
async function rename(name: string) {
  if (name !== state.value?.project.name) {
    await execute({ type: 'project.rename', name })
  }
  renaming.value = false
}

function view(value: number | 'fit'): void {
  menu.value = ''
  if (value === 'fit') {
    emit('fit')
  } else {
    emit('zoom', value)
  }
}

function openCommand(command: 'shortcuts' | 'jump') {
  menu.value = ''
  if (command === 'shortcuts') {
    emit('shortcuts')
  } else {
    emit('jump')
  }
}

function openReader() {
  menu.value = ''
  readerOpen.value = true
}

function openAiSettings(): void {
  menu.value = ''
  aiSettingsOpen.value = true
}

function openMcp(): void {
  menu.value = ''
  mcpDialogOpen.value = true
}

function exportFile(format: 'cbz' | 'pdf' | 'html' | 'social' | 'confirmed-cbz') {
  menu.value = ''
  if (format === 'confirmed-cbz') {
    void exportManuscript('pdf')
  } else {
    manuscriptExportFormat.value = format
  }
}

async function navigate(event: KeyboardEvent, name: string) {
  if (event.key === 'Tab') {
    dismiss()
    return
  }
  const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  if (!horizontal && !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    return
  }
  event.preventDefault()
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
  if (horizontal) {
    const next = (menus.indexOf(name) + step + menus.length) % menus.length
    container.value?.querySelectorAll<HTMLButtonElement>('.file-menu > button')[next]?.focus()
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
  if (current < 0) target = step > 0 || horizontal ? 0 : items.length - 1
  if (event.key === 'Home') target = 0
  if (event.key === 'End') target = items.length - 1
  items[target].focus()
}

function closeAfterAction(event: MouseEvent) {
  if (event.target instanceof Element && event.target.closest('[role="menuitem"]')) dismiss()
}
function dismiss() {
  menu.value = ''
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape' && menu.value) {
    container.value?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus()
    event.stopPropagation()
    dismiss()
  }
}
onMounted(() => {
  window.addEventListener('pointerdown', close, true)
  window.addEventListener('contextmenu', close, true)
  window.addEventListener('blur', dismiss)
  window.addEventListener('keydown', escape, true)
})
onUnmounted(() => {
  window.removeEventListener('pointerdown', close, true)
  window.removeEventListener('contextmenu', close, true)
  window.removeEventListener('blur', dismiss)
  window.removeEventListener('keydown', escape, true)
})
</script>

<template>
  <header
    class="app-header"
    :class="{ 'menu-open': menu }"
    @keydown.esc="menu = ''"
  >
    <img
      class="app-icon"
      src="/icon.png"
      alt=""
    />
    <strong class="wordmark">千代</strong>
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
        @mouseenter="menu && (menu = name)"
        @keydown="navigate($event, name)"
      >
        <button
          :class="{ active: menu === name }"
          :aria-expanded="menu === name"
          aria-haspopup="menu"
          @click="menu = menu === name ? '' : name"
        >
          {{ name }}
        </button>
        <Transition name="app-menu">
          <div
            v-if="menu === name"
            class="menu-popup"
            role="menu"
          >
            <template v-if="name === '文件'">
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('new')"
              >
                <FilePlus2 :size="15" />新建作品
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('open')"
              >
                <FolderOpen :size="15" />打开工程…<kbd>Ctrl+O</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('save')"
              >
                <Save :size="15" />保存<kbd>Ctrl+S</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('saveAs')"
              >
                <SaveAll :size="15" />另存为…
              </button>
              <button
                role="menuitem"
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
                role="menuitem"
                :disabled="state?.busy"
                @click="exportFile('html')"
              >
                <BookOpenCheck :size="15" />导出离线试读 HTML…
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="exportFile('social')"
              >
                <GalleryVerticalEnd :size="15" />导出长图与图集…
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="exportFile('cbz')"
              >
                <FileArchive :size="15" />导出漫画 CBZ…
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="exportFile('pdf')"
              >
                <FileText :size="15" />印刷 PDF…
              </button>
              <button
                role="menuitem"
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
                role="menuitem"
                @click="openAiSettings"
              >
                <Settings2 :size="15" />设置
              </button>
              <button
                role="menuitem"
                @click="openMcp"
              >
                <Plug :size="15" />MCP 连接
              </button>
            </template>
            <template v-else-if="name === '编辑'">
              <button
                role="menuitem"
                :disabled="!state?.canUndo || state.busy"
                @click="execute({ type: 'history.undo' })"
              >
                <Undo2 :size="15" />撤销<kbd>Ctrl+Z</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="!state?.canRedo || state.busy"
                @click="execute({ type: 'history.redo' })"
              >
                <Redo2 :size="15" />重做<kbd>Ctrl+Y</kbd>
              </button>
            </template>
            <template v-else-if="name === '帮助'">
              <button
                role="menuitem"
                @click="openCommand('shortcuts')"
              >
                <Keyboard :size="15" />快捷键速查<kbd>Ctrl+/</kbd>
              </button>
              <div
                class="menu-break"
                role="separator"
              />
              <button
                role="menuitem"
                @click="openAiSettings"
              >
                <Settings2 :size="15" />设置
              </button>
              <button
                role="menuitem"
                @click="openMcp"
              >
                <Plug :size="15" />MCP 连接
              </button>
            </template>
            <template v-else>
              <button
                role="menuitem"
                :disabled="!state || state.busy"
                @click="openReader"
              >
                <BookOpen :size="15" />试读书稿<kbd>F5</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="!state"
                @click="openCommand('jump')"
              >
                <Search :size="15" />快速跳转<kbd>Ctrl+K</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="activeTab?.kind !== 'board'"
                @click="view('fit')"
              >
                <Maximize2 :size="15" />适合窗口<kbd>Ctrl+0</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="activeTab?.kind !== 'board'"
                @click="view(1)"
              >
                <Scan :size="15" />实际大小 100%<kbd>Ctrl+1</kbd>
              </button>
              <button
                role="menuitem"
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
      class="project-name"
      :disabled="state.busy"
      :aria-label="'重命名作品 ' + state.project.name"
      :data-tooltip="state.project.name + ' · 重命名作品'"
      @click="startRename"
    >
      <span>{{ state.project.name }}</span>
      <Pencil :size="12" />
    </button>
    <div class="header-actions">
      <button
        v-if="draftCount"
        class="save-indicator has-drafts"
        aria-label="查看文稿草稿"
        :title="
          cacheFailure ? '本机恢复副本写入失败，请及时保存工程' : '查看未应用的剧本或台词修改'
        "
        @click="viewDrafts"
      >
        {{ cacheFailure ? '恢复副本写入失败' : '草稿 · ' + draftCount }}
      </button>
      <span
        v-if="state?.fileIssue && !savingProject"
        class="save-indicator file-issue"
        role="status"
        :title="state.fileIssue.message"
      >
        {{ state.fileIssue.kind === 'review' ? '有新版本' : '同步暂停' }}
      </span>
      <span
        v-else-if="state?.dirty && !draftCount && !savingProject"
        class="save-indicator"
        >未保存</span
      >
      <button
        aria-label="撤销"
        data-tooltip="撤销"
        data-shortcut="Ctrl+Z"
        :disabled="!state?.canUndo || state.busy"
        @click="execute({ type: 'history.undo' })"
      >
        <Undo2 :size="15" />
      </button>
      <button
        aria-label="重做"
        data-tooltip="重做"
        data-shortcut="Ctrl+Y"
        :disabled="!state?.canRedo || state.busy"
        @click="execute({ type: 'history.redo' })"
      >
        <Redo2 :size="15" />
      </button>
      <i class="header-divider" />
      <button
        aria-label="设置"
        data-tooltip="设置"
        @click="openAiSettings"
      >
        <Settings2 :size="15" />
      </button>
      <button
        v-if="pendingProposals"
        class="active"
        title="查看待审阅的 MCP 方案"
        @click="openMcp"
      >
        <Plug :size="14" />MCP
        <span class="pending-dot" />
      </button>
      <button
        v-if="savingProject"
        class="save-action has-changes"
        aria-busy="true"
        disabled
      >
        <Save :size="15" />
        {{ state?.fileReview ? '待确认' : '保存中…' }}
      </button>
      <button
        v-else-if="state?.fileIssue?.kind === 'review'"
        class="save-action has-changes"
        :data-tooltip="state.fileIssue.message"
        :disabled="state.busy"
        data-shortcut="Ctrl+S"
        @click="file('save')"
      >
        <Save :size="15" />
        对比保存
      </button>
      <button
        v-else-if="state?.fileIssue"
        aria-label="另存当前版本"
        class="save-action has-changes"
        :data-tooltip="state.fileIssue.message"
        :disabled="state.busy"
        @click="file('saveAs')"
      >
        <SaveAll :size="15" />
        另存为
      </button>
      <button
        v-else
        aria-label="保存"
        class="save-action"
        :class="{ 'has-changes': state?.dirty || draftCount }"
        :data-tooltip="draftCount ? '应用文稿修改并保存工程' : '保存工程'"
        data-shortcut="Ctrl+S"
        :disabled="state?.busy"
        @click="file('save')"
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
  <PromptModal
    v-if="renaming && state"
    :initial-value="state.project.name"
    @close="renaming = false"
    @submit="rename"
  />
</template>

<style scoped lang="less">
.app-header .menu-popup button {
  min-height: 32px;
  gap: 10px;
}

.menu-popup svg {
  color: var(--text-muted);
}

.app-header .menu-popup .menu-break {
  border-top: 1px solid var(--line);
  margin: 4px 6px;
}

.app-header .menu-popup button:enabled:hover,
.file-menu > button[aria-expanded='true'] {
  background: var(--control-hover);
}

.wordmark {
  font-size: 15px;
  letter-spacing: 0.08em;
  margin-right: 9px;
  user-select: none;
}

.project-name {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  max-width: clamp(126px, calc(100% - 950px), 380px);
  background: transparent;
  border-color: transparent;
  font-size: 13px;
  font-weight: 500;
}

.project-name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-name svg {
  color: var(--text-muted);
  opacity: 0;
  transition: opacity var(--motion-fast);
}

.project-name:is(:hover, :focus-visible) svg {
  opacity: 1;
}

.header-divider {
  background: var(--line-strong);
  height: 14px;
  width: 1px;
  margin-inline: 6px;
}

.header-actions {
  color: #c9c7d1;
}

.header-actions .save-action {
  margin-left: 4px;
  min-width: 75px;
}

.header-actions .save-action.has-changes {
  color: var(--accent);
  background: var(--accent-soft);
}

.header-actions .save-action.has-changes:hover {
  background: #f6a9bc30;
}

@media (width <= 1130px) {
  .save-indicator:not(.has-drafts, .file-issue) {
    font-size: 0;
    margin-left: 4px;
  }
}
</style>
