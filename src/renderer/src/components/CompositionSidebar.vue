<script setup lang="ts">
import { creationOptions } from '../board/composition-create'
import CompositionCreateTools from './CompositionCreateTools.vue'
import ArtLayerInspector from './ArtLayerInspector.vue'
import AppSelect from './AppSelect.vue'
import { computed, nextTick, ref, watch } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  LocateFixed,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  LockKeyhole,
  Settings2,
  Search,
  Trash2,
  UnlockKeyhole,
} from 'lucide-vue-next'
import { childrenOf, isLayerLocked, isLayerVisible, subtreeIds } from '../../../shared/layers'
import type { Layer } from '../../../shared/model'
import { openMenu, pasteMenuItem, renameRequest, type MenuItem } from '../context-menu'
import {
  addFolder,
  addLayer,
  createAnnotationAt,
  notice,
  run,
  execute,
  page,
  selected,
  selectedAnnotation,
  state,
} from '../editor'
import { canPasteLayers, copyLayer, duplicateLayer, pasteLayers } from '../layer-clipboard'
import AnnotationInspector from './AnnotationInspector.vue'
import BalloonInspector from './BalloonInspector.vue'
import { panelVertices } from '../../../shared/panel-geometry'
import { renderPrintPage } from '../print-page'
import LayerTree from './LayerTree.vue'

const props = defineProps<{
  editing?: { itemId: string; pageId: string; title: string }
  boardId?: string
  compositions: { value: string; label: string }[]
}>()
const emit = defineEmits<{
  focus: [id: string]
  choose: [id: string]
  close: []
  finish: []
  edit: [id: string]
  create: []
  assets: []
}>()
const query = ref('')
const searchOpen = ref(false)
const searchField = ref<HTMLInputElement>()
async function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    await nextTick()
    searchField.value?.focus()
  } else {
    query.value = ''
  }
}
const activePage = computed(() =>
  props.editing?.pageId === page.value?.id ? page.value : undefined,
)
const layer = computed(() => (activePage.value ? selected.value : undefined))
const annotation = computed(() => (activePage.value ? selectedAnnotation.value : undefined))
const textLayer = computed(() =>
  ['text', 'balloon'].includes(layer.value?.kind ?? '') ? layer.value : undefined,
)
const parentLocked = computed(() => {
  const layers = activePage.value?.layers ?? []
  const parent = layers.find((entry) => entry.id === layer.value?.folderId)
  return !!parent && isLayerLocked(layers, parent)
})
const locked = computed(() => !!layer.value && (layer.value.locked || parentLocked.value))
const visible = computed(
  () => !!layer.value && isLayerVisible(activePage.value?.layers ?? [], layer.value),
)
const disabled = computed(() => !activePage.value || !!state.value?.busy)
const canRemove = computed(() => {
  const target = layer.value
  const layers = activePage.value?.layers ?? []
  if (!target || locked.value) {
    return false
  }
  const descendants = subtreeIds(layers, target.id)
  return !layers.some((entry) => descendants.has(entry.id) && entry.locked)
})
const order = computed(() => {
  const target = layer.value
  const layers = activePage.value?.layers ?? []
  if (!target || locked.value) {
    return { up: false, down: false }
  }
  const siblings = childrenOf(layers, target.folderId)
  const index = siblings.findIndex(({ id }) => id === target.id)
  const canMovePast = (sibling?: Layer) => !!sibling && !isLayerLocked(layers, sibling)
  return { up: canMovePast(siblings[index + 1]), down: canMovePast(siblings[index - 1]) }
})
const folderDisabled = computed(
  () => disabled.value || parentLocked.value || (layer.value?.kind === 'group' && locked.value),
)

watch(
  () => props.editing?.itemId,
  () => {
    query.value = ''
    searchOpen.value = false
  },
)

const pageSettings = ref(false)
watch(
  () => annotation.value?.id,
  (id) => {
    if (id) pageSettings.value = false
  },
)
watch(
  () => props.editing?.pageId,
  () => {
    pageSettings.value = false
  },
)
const pageFields = [
  { key: 'width', label: '宽度 · px', min: 256, max: 6000 },
  { key: 'height', label: '高度 · px', min: 256, max: 6000 },
  { key: 'dpi', label: 'DPI', min: 72, max: 1200 },
  { key: 'margin', label: '安全边距 · px', min: 0, max: 300 },
] as const
const shapes = [
  { value: 'rectangle', label: '矩形' },
  { value: 'slant', label: '斜格' },
  { value: 'polygon', label: '自定义多边形' },
] as const
const clipOptions = computed(() => [
  { value: '', label: '不裁切' },
  ...(activePage.value?.layers
    .filter((l) => l.kind === 'panel')
    .map((l) => ({ value: l.id, label: l.name })) ?? []),
])
function valueOf(event: Event) {
  return (event.target as HTMLInputElement).value
}
function setShape(shape: Layer['shape']) {
  if (layer.value)
    patch(shape === 'polygon' ? { shape, vertices: panelVertices(layer.value) } : { shape })
}
function addAnnotation(mode: 'local' | 'whole-panel') {
  const panel = layer.value
  if (panel?.kind === 'panel')
    void createAnnotationAt(panel.x + panel.width / 2, panel.y + panel.height / 2, {
      mode,
      panelId: panel.id,
    })
}
async function exportPng(panel?: Layer) {
  const target = activePage.value
  if (!target) return
  await run(async () => {
    const image = await renderPrintPage(target, panel, 'final')
    const path = panel
      ? await window.chiyo.exportPanelPng(image, target.name + '-' + panel.name)
      : await window.chiyo.exportPng(image)
    if (path) notice.value = '已导出：' + path
  })
}

function rename(): void {
  if (layer.value && !locked.value && !disabled.value) {
    query.value = ''
    renameRequest.value = layer.value.id
  }
}

function remove(): void {
  if (props.editing && layer.value && canRemove.value && !disabled.value) {
    void execute({ type: 'layer.remove', pageId: props.editing.pageId, id: layer.value.id })
  }
}

function move(direction: 'up' | 'down'): void {
  if (props.editing && layer.value && order.value[direction] && !disabled.value) {
    void execute({
      type: 'layer.order',
      pageId: props.editing.pageId,
      id: layer.value.id,
      direction,
    })
  }
}

function duplicate(): void {
  if (layer.value && !disabled.value && !locked.value) {
    void duplicateLayer(layer.value.id)
  }
}

function patch(patch: Partial<Layer>): void {
  const target = layer.value
  if (!props.editing || !target || disabled.value || parentLocked.value) {
    return
  }
  void execute({ type: 'layer.update', pageId: props.editing.pageId, id: target.id, patch })
}

function changeFont(event: Event): void {
  const field = event.target as HTMLInputElement
  const size = field.valueAsNumber
  if (Number.isFinite(size)) {
    const fontSize = Math.max(8, Math.min(300, size))
    field.value = String(fontSize)
    patch({ fontSize })
  } else {
    field.value = String(textLayer.value?.fontSize ?? 28)
  }
}

function blankMenu(event: MouseEvent) {
  const busy = !!state.value?.busy
  const entries: MenuItem[] = []
  if (activePage.value) {
    entries.push({
      label: '新建图层',
      children: [
        { label: '拟声字', disabled: busy, children: creationOptions('sound') },
        { label: '效果层', disabled: busy, children: creationOptions('effect') },
        { label: '文件夹', disabled: folderDisabled.value, run: addFolder },
        { label: '画格', disabled: busy, run: () => addLayer('panel') },
        { label: '气泡', disabled: busy, run: () => addLayer('balloon') },
        { label: '文字', disabled: busy, run: () => addLayer('text') },
      ],
    })
    if (canPasteLayers.value) {
      entries.push(pasteMenuItem())
    }
    entries.push({ label: '完成构图编辑', run: () => emit('finish') })
  } else {
    entries.push(
      { label: '新建空白构图', disabled: busy, run: () => emit('create') },
      { label: '切换到素材库', run: () => emit('assets') },
    )
  }
  entries.push({ label: '收起左侧栏', dividerBefore: true, run: () => emit('close') })
  openMenu(event, entries)
}
function treeMenu(event: MouseEvent) {
  if (!(event.target as Element).closest('.layer-row')) {
    blankMenu(event)
  }
}
let inputOnFocus: { field: HTMLInputElement | HTMLTextAreaElement; value: string } | undefined
function rememberInput(event: FocusEvent) {
  const field = event.target
  inputOnFocus =
    (field instanceof HTMLInputElement && ['text', 'number', 'search'].includes(field.type)) ||
    field instanceof HTMLTextAreaElement
      ? { field, value: field.value }
      : undefined
}
function shortcuts(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) {
    return
  }
  const target = event.target as HTMLElement
  if (target.matches('input, textarea, select') || target.isContentEditable) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (inputOnFocus?.field === target) {
        inputOnFocus.field.value = inputOnFocus.value
        inputOnFocus.field.dispatchEvent(new Event('input', { bubbles: true }))
      }
      target.blur()
      ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
    }
    return
  }
  if (event.key === 'Escape') {
    event.stopPropagation()
    if (props.editing) {
      emit('finish')
    } else {
      emit('close')
    }
  } else if (!disabled.value && event.key === 'F2') {
    event.preventDefault()
    event.stopPropagation()
    rename()
  } else if (!disabled.value && ['Backspace', 'Delete'].includes(event.key)) {
    event.preventDefault()
    event.stopPropagation()
    remove()
  } else if (!disabled.value && (event.ctrlKey || event.metaKey)) {
    const key = event.key.toLowerCase()
    if (['c', 'v', 'd'].includes(key)) {
      event.preventDefault()
      event.stopPropagation()
      if (key === 'c') {
        copyLayer(layer.value?.id)
      } else if (key === 'v') {
        void pasteLayers()
      } else {
        duplicate()
      }
    }
  }
}
</script>

<template>
  <section
    class="composition-sidebar"
    tabindex="-1"
    aria-label="构图图层"
    @contextmenu.stop="blankMenu"
    @focusin="rememberInput"
    @keydown="shortcuts"
  >
    <header
      v-if="editing"
      class="composition-sidebar-header"
    >
      <AppSelect
        :model-value="editing.itemId"
        aria-label="当前构图"
        :options="compositions"
        @update:model-value="emit('choose', $event)"
      />
      <button
        class="icon-button"
        aria-label="定位到画布"
        data-tooltip="定位到画布"
        @click="emit('focus', editing.itemId)"
      >
        <LocateFixed :size="15" />
      </button>
      <button
        class="icon-button"
        aria-label="页面设置"
        data-tooltip="页面设置"
        :aria-pressed="pageSettings"
        @click="pageSettings = !pageSettings"
      >
        <Settings2 :size="15" />
      </button>
    </header>

    <template v-if="activePage">
      <div class="composition-layer-tools">
        <div class="button-row"><CompositionCreateTools /></div>
        <div
          class="composition-layer-actions"
          role="toolbar"
          aria-label="图层操作"
        >
          <button
            type="button"
            class="icon-button"
            aria-label="新建文件夹"
            title="新建文件夹"
            :disabled="folderDisabled"
            @click="addFolder"
          >
            <FolderPlus :size="16" />
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label="上移一层"
            title="上移一层"
            :disabled="disabled || !order.up"
            @click="move('up')"
          >
            <ArrowUp :size="16" />
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label="下移一层"
            title="下移一层"
            :disabled="disabled || !order.down"
            @click="move('down')"
          >
            <ArrowDown :size="16" />
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label="复制图层"
            title="复制图层 (Ctrl+D)"
            :disabled="disabled || !layer || locked"
            @click="duplicate"
          >
            <Copy :size="15" />
          </button>
          <button
            type="button"
            class="icon-button"
            aria-label="删除图层"
            title="删除图层 (Backspace)"
            :disabled="disabled || !canRemove"
            @click="remove"
          >
            <Trash2 :size="15" />
          </button>
          <button
            class="icon-button"
            type="button"
            aria-label="搜索图层"
            title="搜索图层"
            :aria-expanded="searchOpen"
            @click="toggleSearch"
          >
            <Search :size="15" />
          </button>
        </div>
        <label
          v-if="searchOpen"
          class="composition-layer-search"
        >
          <Search :size="15" />
          <input
            ref="searchField"
            v-model="query"
            type="search"
            placeholder="搜索图层"
            aria-label="搜索图层"
            @keydown.esc.stop="toggleSearch"
          />
        </label>
      </div>
      <div
        class="composition-layer-tree sidebar-scroll"
        @contextmenu.capture="treeMenu"
      >
        <LayerTree
          :key="activePage.id"
          embedded
          :query="query"
        />
      </div>
      <div class="composition-layer-properties">
        <fieldset
          v-if="pageSettings || (!layer && !annotation)"
          :disabled="disabled"
        >
          <legend>页面设置</legend>
          <div class="field-grid">
            <label
              v-for="field in pageFields"
              :key="field.key"
              >{{ field.label }}
              <input
                type="number"
                :min="field.min"
                :max="field.max"
                :value="activePage[field.key]"
                @change="
                  execute({
                    type: 'page.update',
                    pageId: activePage.id,
                    patch: { [field.key]: Number(valueOf($event)) },
                  })
                "
              />
            </label>
          </div>
          <button @click="exportPng()">导出当前页 PNG</button>
        </fieldset>
        <AnnotationInspector
          v-else-if="annotation"
          :key="activePage.id + annotation.id"
          :page-id="activePage.id"
          :annotation="annotation"
        />
        <template v-else-if="layer">
          <div class="composition-property-heading">
            <strong :title="layer.name">{{ layer.name }}</strong>
            <button
              type="button"
              class="icon-button"
              :title="visible ? '隐藏图层' : '显示图层'"
              :aria-label="visible ? '隐藏图层' : '显示图层'"
              :aria-pressed="visible"
              :disabled="disabled || parentLocked"
              @click="patch({ visible: !layer.visible })"
            >
              <component
                :is="visible ? Eye : EyeOff"
                :size="15"
              />
            </button>
            <button
              type="button"
              class="icon-button"
              :title="locked ? '解锁图层' : '锁定图层'"
              :aria-label="locked ? '解锁图层' : '锁定图层'"
              :aria-pressed="locked"
              :disabled="disabled || parentLocked"
              @click="patch({ locked: !layer.locked })"
            >
              <component
                :is="locked ? LockKeyhole : UnlockKeyhole"
                :size="15"
              />
            </button>
          </div>
          <template v-if="textLayer">
            <label class="composition-text-field">
              {{ textLayer.kind === 'balloon' ? '对白' : '文字' }}
              <textarea
                :key="textLayer.id"
                :value="textLayer.text"
                rows="2"
                maxlength="4000"
                :disabled="disabled || locked"
                @change="patch({ text: ($event.target as HTMLTextAreaElement).value })"
              />
            </label>
            <div class="composition-text-controls">
              <label
                >字号<input
                  type="number"
                  min="8"
                  max="300"
                  :value="textLayer.fontSize"
                  :disabled="disabled || locked"
                  @change="changeFont"
              /></label>
              <div
                class="composition-text-direction"
                role="group"
                aria-label="文字排版"
              >
                <button
                  type="button"
                  :aria-pressed="!textLayer.vertical"
                  :disabled="disabled || locked"
                  @click="patch({ vertical: false })"
                >
                  横排
                </button>
                <button
                  type="button"
                  :aria-pressed="textLayer.vertical"
                  :disabled="disabled || locked"
                  @click="patch({ vertical: true })"
                >
                  竖排
                </button>
              </div>
            </div>
          </template>
          <fieldset
            v-if="layer.kind !== 'group'"
            :disabled="disabled || locked"
          >
            <ArtLayerInspector
              :layer="layer"
              :page="activePage"
            />
            <BalloonInspector
              v-if="layer.kind === 'balloon' && editing"
              :layer="layer"
              :item-id="editing.itemId"
            />
            <template v-if="layer.kind === 'panel'">
              <label
                >格框形状<AppSelect
                  :model-value="layer.shape"
                  :options="shapes"
                  @update:model-value="setShape"
              /></label>
              <div class="field-grid">
                <label
                  >阅读顺序<input
                    type="number"
                    min="1"
                    max="500"
                    :value="layer.readingOrder ?? ''"
                    @change="patch({ readingOrder: Number(valueOf($event)) || null })"
                /></label>
                <label
                  >线宽<input
                    type="number"
                    min="0"
                    max="40"
                    :value="layer.strokeWidth"
                    @change="patch({ strokeWidth: Number(valueOf($event)) })"
                /></label>
                <label
                  >填充色<input
                    type="color"
                    :value="layer.fill"
                    @change="patch({ fill: valueOf($event) })"
                /></label>
              </div>
            </template>
            <details v-else>
              <summary>外观与位置</summary>
              <div class="field-grid">
                <label
                  v-for="field in ['x', 'y', 'rotation', 'strokeWidth'] as const"
                  :key="field"
                  >{{ { x: 'X', y: 'Y', rotation: '旋转', strokeWidth: '线宽' }[field] }}
                  <input
                    type="number"
                    :value="layer[field]"
                    @change="patch({ [field]: Number(valueOf($event)) })"
                  />
                </label>
              </div>
              <label
                >裁切到漫画格<AppSelect
                  :model-value="layer.parentId ?? ''"
                  :options="clipOptions"
                  @update:model-value="patch({ parentId: $event || null })"
              /></label>
            </details>
          </fieldset>
          <div
            v-if="layer.kind === 'panel'"
            class="button-row"
          >
            <button
              :disabled="disabled"
              @click="addAnnotation('local')"
            >
              添加局部批注
            </button>
            <button
              :disabled="disabled"
              @click="addAnnotation('whole-panel')"
            >
              整格重绘批注
            </button>
            <button
              :disabled="disabled"
              @click="exportPng(layer)"
            >
              导出单格 PNG
            </button>
          </div>
          <label class="composition-opacity">
            <span>不透明度</span>
            <input
              type="range"
              min="0"
              max="100"
              :value="Math.round(layer.opacity * 100)"
              :disabled="disabled || locked"
              @change="patch({ opacity: Number(($event.target as HTMLInputElement).value) / 100 })"
            />
            <span>{{ Math.round(layer.opacity * 100) }}%</span>
          </label>
        </template>
      </div>
    </template>

    <button
      v-else-if="!editing"
      class="new-composition"
      @click="emit('create')"
    >
      新建构图
    </button>
  </section>
</template>

<style scoped lang="less">
.composition-sidebar {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
}

.composition-sidebar-header,
.composition-property-heading {
  display: flex;
  min-height: 34px;
  flex: none;
  align-items: center;
  gap: 6px;
}

.composition-sidebar-header {
  padding: 0 8px 0 12px;
  border-bottom: 1px solid var(--workspace-line, var(--line));
}

.composition-sidebar-header h2,
.composition-property-heading strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composition-sidebar-header > svg {
  flex: none;
  color: var(--text-muted);
}

.sidebar-finish {
  min-height: 26px;
  flex: none;
  padding: 2px 6px;
  color: var(--accent);
  background: transparent;
  border-color: transparent;
}

.composition-layer-tools {
  flex: none;
  padding: 8px 10px 4px;
}

.composition-layer-search,
.composition-layer-actions,
.composition-text-controls,
.composition-text-controls label,
.composition-text-direction {
  display: flex;
  align-items: center;
  gap: 5px;
}

.composition-layer-search {
  flex-direction: row;
  margin: 5px 0 0;
  padding-inline: 8px;
  color: var(--text-muted);
  background: var(--surface-raised);
  border-radius: 7px;
}

.composition-layer-search input {
  width: 100%;
  min-width: 0;
  background: transparent;
  border: 0;
}

.composition-layer-actions {
  justify-content: space-between;
}

.composition-layer-actions button {
  width: 34px;
  min-height: 33px;
}

.composition-layer-tree {
  min-height: 0;
  flex: 1;
  overflow: auto;
}

.composition-layer-properties {
  max-height: 54%;
  flex: none;
  padding: 4px 11px 9px;
  overflow: auto;
  border-top: 1px solid var(--workspace-line, var(--line));
}

.composition-property-heading {
  min-height: 32px;
}

.composition-text-field {
  display: grid;
  gap: 4px;
  margin: 0 0 6px;
}

.composition-text-field textarea {
  width: 100%;
  resize: vertical;
}

.composition-text-controls {
  justify-content: space-between;
}

.composition-text-controls label {
  flex-direction: row;
  margin: 0;
}

.composition-text-controls input {
  width: 66px;
}

.composition-text-direction button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-raised);
}

.composition-opacity {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 7px;
  margin: 6px 0 0;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.composition-opacity input {
  min-width: 0;
  flex: 1;
}

.new-composition {
  margin: 12px;
}
</style>
