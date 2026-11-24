<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { Save, Download } from 'lucide-vue-next'
import { state, selected, execute, file, addFolder, run, notice } from '../editor'
import { canPasteLayers, copyLayer, pasteLayers, duplicateLayer } from '../layer-clipboard'
function clipboardAction(action: 'copy' | 'paste' | 'duplicate'): void {
  menu.value = ''
  if (action === 'copy') copyLayer()
  if (action === 'paste') void pasteLayers()
  if (action === 'duplicate') void duplicateLayer()
}
const emit = defineEmits<{ fit: []; zoom: [value: number]; export: []; layers: [] }>()
import ReprintDialog from './ReprintDialog.vue'
const reprinting = ref(false)
function openReprint() {
  menu.value = ''
  reprinting.value = true
}
import FeatureBoard from './FeatureBoard.vue'
const boardOpen = ref(false)
function openFeatureBoard() {
  menu.value = ''
  boardOpen.value = true
}
import BookPreflight from './BookPreflight.vue'
import BookReader from './BookReader.vue'
import PressDialog from './PressDialog.vue'
const pressOpen = ref(false)
import GrayEdition from './GrayEdition.vue'
const grayProof = ref(false)
function openPress() {
  menu.value = ''
  pressOpen.value = true
}
function openGrayProof() {
  menu.value = ''
  grayProof.value = true
}
const reading = ref(false)
function openReader() {
  menu.value = ''
  reading.value = true
}
const checking = ref(false)
function openPreflight() {
  menu.value = ''
  checking.value = true
}
const menu = ref('')
const container = ref<HTMLElement>()
function close(event: PointerEvent): void {
  if (!container.value?.contains(event.target as Node)) {
    menu.value = ''
  }
}
async function fileAction(command: 'new' | 'open' | 'save' | 'saveAs'): Promise<void> {
  menu.value = ''
  await file(command)
}
function rename(event: Event): void {
  void execute({ type: 'project.rename', name: (event.target as HTMLInputElement).value })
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
async function exportBook(): Promise<void> {
  menu.value = ''
  await run(async () => {
    const result = await window.chiyo.exportBook()
    if (result) notice.value = `整册漫画已导出：${result}`
  })
}
onMounted(() => window.addEventListener('pointerdown', close))
onUnmounted(() => window.removeEventListener('pointerdown', close))
</script>

<template>
  <header
    ref="container"
    class="app-header"
    @keydown.esc="menu = ''"
  >
    <img
      class="app-icon"
      src="/icon.png"
      alt="千代"
    />
    <nav
      class="app-menubar"
      aria-label="应用菜单"
    >
      <div
        v-for="name in ['文件', '编辑', '图层', '视图']"
        :key="name"
        class="file-menu"
      >
        <button
          :class="{ active: menu === name }"
          :aria-expanded="menu === name"
          aria-haspopup="menu"
          @click="menu = menu === name ? '' : name"
        >
          {{ name }}
        </button>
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
              @click="exportPage"
            >
              导出 PNG…
            </button>
            <button
              role="menuitem"
              :disabled="state?.busy"
              @click="openPreflight"
            >
              整册出稿检查…
            </button>
            <button
              role="menuitem"
              :disabled="state?.busy"
              @click="openFeatureBoard"
            >
              设计特征巡检…
            </button>
            <button
              role="menuitem"
              :disabled="state?.busy"
              @click="openGrayProof"
            >
              灰度校样与出稿…
            </button>
            <button
              role="menuitem"
              :disabled="state?.busy"
              @click="openPress"
            >
              印刷 PDF 出稿…
            </button>
            <button
              role="menuitem"
              :disabled="state?.busy"
              @click="openReprint"
            >
              续版出稿…
            </button>
            <button
              role="menuitem"
              :disabled="state?.busy"
              @click="exportBook"
            >
              导出整册 CBZ…
            </button>
          </template>
          <template v-else-if="name === '编辑'">
            <button
              role="menuitem"
              :disabled="!selected || state?.busy"
              @click="clipboardAction('copy')"
            >
              复制图层<kbd>Ctrl+C</kbd>
            </button>
            <button
              role="menuitem"
              :disabled="!canPasteLayers || state?.busy"
              @click="clipboardAction('paste')"
            >
              粘贴图层<kbd>Ctrl+V</kbd>
            </button>
            <button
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
          <template v-else>
            <button
              role="menuitem"
              :disabled="!state || state.busy"
              @click="openReader"
            >
              对页试读…
            </button>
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
      </div>
    </nav>
    <div
      v-if="state"
      class="project-heading"
    >
      <input
        :value="state.project.name"
        aria-label="作品名称"
        maxlength="200"
        @change="rename"
      />
      <span
        class="save-indicator"
        :title="state.dirty ? '修改已自动恢复保存，尚未写入工程文件' : '工程已保存'"
        >{{ state.dirty ? '未保存' : '已保存' }}</span
      >
    </div>
    <div class="header-actions">
      <button
        aria-label="保存"
        title="保存 Ctrl+S"
        :disabled="state?.busy"
        @click="file('save')"
      >
        <Save :size="14" />
      </button>
      <button
        :disabled="state?.busy"
        @click="exportPage"
      >
        <Download :size="14" />导出 PNG
      </button>
    </div>
  </header>
  <PressDialog
    v-if="pressOpen"
    @close="pressOpen = false"
  />
  <GrayEdition
    v-if="grayProof"
    @close="grayProof = false"
  />
  <BookReader
    v-if="reading"
    @close="reading = false"
  />
  <ReprintDialog
    v-if="reprinting"
    @close="reprinting = false"
  />
  <FeatureBoard
    v-if="boardOpen"
    @close="boardOpen = false"
  />
  <BookPreflight
    v-if="checking"
    @close="checking = false"
    @export="exportBook"
  />
</template>
