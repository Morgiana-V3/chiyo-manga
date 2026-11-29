<script setup lang="ts">
import { composition, openCompositionEditor } from '../board/composition-context'
import { creationOptions } from '../board/composition-create'
import { computed, inject, nextTick, ref, watch } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  LocateFixed,
  Copy,
  FolderPlus,
  Settings2,
  Search,
  Trash2,
} from 'lucide-vue-next'
import { childrenOf, isLayerLocked, subtreeIds } from '../../../shared/layers'
import type { Layer } from '../../../shared/model'
import { openMenu, pasteMenuItem, renameRequest, type MenuItem } from '../context-menu'
import {
  deleteSelection,
  addFolder,
  addLayer,
  execute,
  page,
  selected,
  selectedAnnotation,
  state,
} from '../editor'
import { canPasteLayers, copyLayer, duplicateLayer, pasteLayers } from '../layer-clipboard'
import LayerTree from './LayerTree.vue'

const props = defineProps<{
  editing?: { itemId: string; pageId: string; title: string }
  boardId?: string
}>()
const emit = defineEmits<{
  focus: [id: string]
  close: []
  finish: []
  edit: [id: string]
  create: []
  assets: []
}>()
const openEditor = inject(openCompositionEditor)
const sidebar = ref<HTMLElement>()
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
const parentLocked = computed(() => {
  const layers = activePage.value?.layers ?? []
  const parent = layers.find((entry) => entry.id === layer.value?.folderId)
  return !!parent && isLayerLocked(layers, parent)
})
const locked = computed(() => !!layer.value && (layer.value.locked || parentLocked.value))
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

function rename(): void {
  if (layer.value && !locked.value && !disabled.value) {
    query.value = ''
    renameRequest.value = layer.value.id
  }
}

function remove(): void {
  if (props.editing) void deleteSelection(props.editing.pageId)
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
async function shortcuts(event: KeyboardEvent): Promise<void> {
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
  } else if ((annotation.value || !disabled.value) && ['Backspace', 'Delete'].includes(event.key)) {
    event.preventDefault()
    event.stopPropagation()
    remove()
  } else if (!disabled.value && (event.ctrlKey || event.metaKey)) {
    const key = event.key.toLowerCase()
    if (key === 't' && layer.value && props.editing && !locked.value) {
      event.preventDefault()
      event.stopPropagation()
      const id = props.editing.itemId
      await openEditor?.(id)
      if (composition.itemId === id) composition.transforming = true
    } else if (['c', 'v', 'd'].includes(key)) {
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
    ref="sidebar"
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
      <h2 :title="editing.title">{{ editing.title }}</h2>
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
        :aria-pressed="composition.settingsPage === editing.pageId"
        @click="
          composition.settingsPage =
            composition.settingsPage === editing.pageId ? undefined : editing.pageId
        "
      >
        <Settings2 :size="15" />
      </button>
    </header>

    <template v-if="activePage">
      <div class="composition-layer-tools">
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
            :disabled="!annotation && (disabled || !canRemove)"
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
        :data-tree-page="activePage.id"
        :data-tree-item="editing?.itemId"
        @contextmenu.capture="treeMenu"
      >
        <LayerTree
          :key="activePage.id"
          embedded
          :query="query"
        />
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

.composition-sidebar-header {
  display: flex;
  min-height: 34px;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 0 8px 0 12px;
  border-bottom: 1px solid var(--workspace-line, var(--line));
}

.composition-sidebar-header h2 {
  font-size: 13px;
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
.composition-layer-actions {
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

.new-composition {
  margin: 12px;
}
</style>
