<script setup lang="ts">
import PromptModal from './PromptModal.vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Save, Download, Plug, Undo2, Redo2, Settings2 } from 'lucide-vue-next'
import {
  aiSettingsOpen,
  execute,
  file,
  addFolder,
  importDraftPage,
  mcpDialogOpen,
  notice,
  run,
  selected,
  state,
} from '../editor'
import { canPasteLayers, copyLayer, duplicateLayer, pasteLayers } from '../layer-clipboard'

const props = defineProps<{
  pageEditor?: boolean
  legacy?: boolean
}>()
const emit = defineEmits<{
  fit: []
  zoom: [value: number]
  export: []
  layers: []
  legacy: []
}>()

const menu = ref('')
const renaming = ref(false)
const container = ref<HTMLElement>()

const pendingProposals = computed(
  () => state.value?.proposals.filter((proposal) => proposal.status === 'pending').length ?? 0,
)
const menus = computed(() => {
  if (props.pageEditor) {
    return ['文件', '编辑', '图层', '视图']
  }
  return ['文件', '编辑', '画布', '帮助']
})

function clipboardAction(action: 'copy' | 'paste' | 'duplicate'): void {
  menu.value = ''
  if (action === 'copy') {
    copyLayer()
  }
  if (action === 'paste') {
    void pasteLayers()
  }
  if (action === 'duplicate') {
    void duplicateLayer()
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

function folder(): void {
  menu.value = ''
  emit('layers')
  addFolder()
}

function showLayers(): void {
  menu.value = ''
  emit('layers')
}

function view(value: number | 'fit'): void {
  menu.value = ''
  if (value === 'fit') {
    emit('fit')
  } else {
    emit('zoom', value)
  }
}

function exportPage(): void {
  menu.value = ''
  emit('export')
}

function openLegacy(): void {
  menu.value = ''
  emit('legacy')
}

function openAiSettings(): void {
  menu.value = ''
  aiSettingsOpen.value = true
}

function openMcp(): void {
  menu.value = ''
  mcpDialogOpen.value = true
}

async function exportBook(): Promise<void> {
  menu.value = ''
  await run(async () => {
    const result = await window.chiyo.exportBook()
    if (result) {
      notice.value = `整册漫画已导出：${result}`
    }
  })
}

async function triggerImportDraft(): Promise<void> {
  menu.value = ''
  const revision = state.value?.project.revision
  await importDraftPage()
  if (!props.pageEditor && state.value?.project.revision !== revision) {
    emit('legacy')
  }
}

function dismiss() {
  menu.value = ''
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape' && menu.value) {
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
      alt="千代"
    />
    <nav
      ref="container"
      class="app-menubar"
      aria-label="应用菜单"
    >
      <div
        v-for="name in menus"
        :key="name"
        class="file-menu"
        @mouseenter="menu && (menu = name)"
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
                新建作品
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('open')"
              >
                打开工程…<kbd>Ctrl+O</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('save')"
              >
                保存<kbd>Ctrl+S</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="fileAction('saveAs')"
              >
                另存为…
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="startRename"
              >
                重命名作品…
              </button>
              <button
                v-if="legacy"
                role="menuitem"
                :disabled="state?.busy"
                @click="triggerImportDraft"
              >
                导入 NAI 整页底稿…
              </button>
              <button
                v-if="pageEditor"
                role="menuitem"
                :disabled="state?.busy"
                @click="exportPage"
              >
                导出当前页 PNG…
              </button>
              <button
                v-if="legacy"
                role="menuitem"
                :disabled="state?.busy"
                @click="exportBook"
              >
                导出整册 CBZ…
              </button>
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="openLegacy"
              >
                旧版漫画页
              </button>
              <button
                role="menuitem"
                @click="openAiSettings"
              >
                设置
              </button>
              <button
                role="menuitem"
                @click="openMcp"
              >
                MCP
              </button>
            </template>
            <template v-else-if="name === '编辑'">
              <button
                v-if="pageEditor"
                role="menuitem"
                :disabled="!selected || state?.busy"
                @click="clipboardAction('copy')"
              >
                复制图层<kbd>Ctrl+C</kbd>
              </button>
              <button
                v-if="pageEditor"
                role="menuitem"
                :disabled="!canPasteLayers || state?.busy"
                @click="clipboardAction('paste')"
              >
                粘贴图层<kbd>Ctrl+V</kbd>
              </button>
              <button
                v-if="pageEditor"
                role="menuitem"
                :disabled="!selected || state?.busy"
                @click="clipboardAction('duplicate')"
              >
                创建副本<kbd>Ctrl+D</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="!state?.canUndo || state.busy"
                @click="execute({ type: 'history.undo' })"
              >
                撤销<kbd>Ctrl+Z</kbd>
              </button>
              <button
                role="menuitem"
                :disabled="!state?.canRedo || state.busy"
                @click="execute({ type: 'history.redo' })"
              >
                重做<kbd>Ctrl+Y</kbd>
              </button>
            </template>
            <template v-else-if="name === '图层'">
              <button
                role="menuitem"
                :disabled="state?.busy"
                @click="folder"
              >
                新建文件夹
              </button>
              <button
                role="menuitem"
                @click="showLayers"
              >
                显示图层面板
              </button>
            </template>
            <template v-else-if="name === '帮助'">
              <button
                role="menuitem"
                @click="openLegacy"
              >
                旧版漫画页
              </button>
              <button
                role="menuitem"
                @click="openAiSettings"
              >
                设置
              </button>
              <button
                role="menuitem"
                @click="openMcp"
              >
                MCP 连接
              </button>
            </template>
            <template v-else>
              <button
                role="menuitem"
                @click="view('fit')"
              >
                适合窗口<kbd>Ctrl+0</kbd>
              </button>
              <button
                role="menuitem"
                @click="view(1)"
              >
                实际大小 100%<kbd>Ctrl+1</kbd>
              </button>
              <button
                role="menuitem"
                @click="view(2)"
              >
                放大到 200%
              </button>
            </template>
          </div>
        </Transition>
      </div>
    </nav>
    <div class="header-actions">
      <span
        v-if="state?.dirty"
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
        aria-label="保存"
        title="保存 Ctrl+S"
        :disabled="state?.busy"
        @click="file('save')"
      >
        <Save :size="14" />
      </button>
      <button
        v-if="pageEditor"
        class="primary"
        :disabled="state?.busy"
        @click="exportPage"
      >
        <Download :size="14" />导出 PNG
      </button>
    </div>
  </header>
  <PromptModal
    v-if="renaming && state"
    :initial-value="state.project.name"
    @close="renaming = false"
    @submit="rename"
  />
</template>
