<template>
  <section
    ref="sidebar"
    class="view--composition-sidebar composition-sidebar content-section"
    tabindex="-1"
    aria-label="构图图层"
    @contextmenu.stop="blankMenu"
    @focusin="rememberInput"
    @keydown="shortcuts"
  >
    <header
      v-if="editing"
      class="composition-sidebar-header section-heading-row"
    >
      <h2
        class="section-title"
        :title="editing.title"
      >
        {{ editing.title }}
      </h2>
      <button
        class="icon-button control-btn"
        aria-label="定位到画布"
        data-tooltip="定位到画布"
        @click="emit('focus', editing.itemId)"
      >
        <LocateFixed :size="15" />
      </button>
      <button
        class="icon-button control-btn"
        aria-label="页面设置"
        data-tooltip="页面设置"
        :aria-pressed="composition.settingsPage === editing.pageId"
        @click="compositionService.toggleSettings(editing.pageId)"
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
            class="icon-button control-btn"
            aria-label="新建文件夹"
            title="新建文件夹"
            :disabled="isFolderDisabled"
            @click="layerService.addFolder"
          >
            <FolderPlus :size="16" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="上移一层"
            title="上移一层"
            :disabled="isDisabled || !order.up"
            @click="move('up')"
          >
            <ArrowUp :size="16" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="下移一层"
            title="下移一层"
            :disabled="isDisabled || !order.down"
            @click="move('down')"
          >
            <ArrowDown :size="16" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="复制图层"
            title="复制图层 (Ctrl+D)"
            :disabled="isDisabled || !layer || isLocked"
            @click="duplicate"
          >
            <Copy :size="15" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="删除图层"
            title="删除图层 (Backspace)"
            :disabled="!annotation && (isDisabled || !canRemove)"
            @click="remove"
          >
            <Trash2 :size="15" />
          </button>
          <button
            ref="searchToggle"
            class="icon-button control-btn"
            type="button"
            aria-label="搜索图层"
            title="搜索图层"
            :aria-expanded="isSearchOpen"
            @click="toggleSearch"
          >
            <Search :size="15" />
          </button>
        </div>
        <label
          v-if="isSearchOpen"
          class="composition-layer-search field-label"
        >
          <Search :size="15" />
          <input
            ref="searchField"
            v-model="query"
            class="field-input"
            type="search"
            placeholder="搜索图层"
            aria-label="搜索图层"
            @keydown.esc.stop.prevent="toggleSearch"
            @keydown.down.up.enter.stop.prevent="takeResult"
          />
        </label>
      </div>
      <div
        ref="tree"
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
      class="new-composition control-btn"
      @click="emit('create')"
    >
      新建构图
    </button>
  </section>
</template>

<script lang="ts" setup>
/** 汇总构图的图层、元素和属性面板，协调纸面选择与侧栏定位。 */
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

import { menuService, type MenuItem } from '@/renderer/src/store/context-menu'
import {
  compositionService,
  composition,
  openCompositionEditor,
} from '@/renderer/src/store/composition-context'
import { creationOptions } from '@/renderer/src/service/storyboard'
import { childrenOf, isLayerLocked, subtreeIds } from '@/shared/layer/layers'
import type { Layer } from '@/shared/model'
import {
  page,
  selected,
  selectedAnnotation,
  state,
  annotationService,
  layerService,
  commandService,
} from '@/renderer/src/service/editor'
import { canPasteLayers, clipboardService } from '@/renderer/src/store/layer-clipboard'
import { useCurrentRow } from '@/renderer/src/hook/workspace'
import LayerTree from '@/renderer/src/view/layer/LayerTree.vue'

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
const isSearchOpen = ref(false)
const searchField = ref<HTMLInputElement>()
const searchToggle = ref<HTMLButtonElement>()
const tree = ref<HTMLElement>()
const reveal = useCurrentRow(tree, '.layer-row[aria-current="true"]')
watch(
  query,
  () => {
    if (!query.value.trim()) {
      reveal()
    } else if (tree.value) {
      tree.value.scrollTop = 0
    }
  },
  { flush: 'post' },
)
const takeResult = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return
  const results = tree.value?.querySelectorAll<HTMLButtonElement>(
    '.layer-row[data-match="true"] .layer-select',
  )
  if (!results?.length) return
  const button = event.key === 'ArrowUp' ? results[results.length - 1] : results[0]
  button.focus({ preventScroll: true })
  button.scrollIntoView({ block: 'nearest' })
  if (event.key === 'Enter') {
    button.click()
  }
}
const toggleSearch = async () => {
  isSearchOpen.value = !isSearchOpen.value
  if (isSearchOpen.value) {
    await nextTick()
    searchField.value?.focus()
  } else {
    query.value = ''
    searchToggle.value?.focus({ preventScroll: true })
  }
}
const activePage = computed(() =>
  props.editing?.pageId === page.value?.id ? page.value : undefined,
)
const layer = computed(() => (activePage.value ? selected.value : undefined))
const annotation = computed(() => (activePage.value ? selectedAnnotation.value : undefined))
const isParentLocked = computed(() => {
  const layers = activePage.value?.layers ?? []
  const parent = layers.find((entry) => entry.id === layer.value?.folderId)
  return !!parent && isLayerLocked(layers, parent)
})
const isLocked = computed(() => !!layer.value && (layer.value.locked || isParentLocked.value))
const isDisabled = computed(() => !activePage.value || !!state.value?.busy)
const canRemove = computed(() => {
  const target = layer.value
  const layers = activePage.value?.layers ?? []
  if (!target || isLocked.value) {
    return false
  }
  const descendants = subtreeIds(layers, target.id)
  return !layers.some((entry) => descendants.has(entry.id) && entry.locked)
})
const order = computed(() => {
  const target = layer.value
  const layers = activePage.value?.layers ?? []
  if (!target || isLocked.value) {
    return { up: false, down: false }
  }
  const siblings = childrenOf(layers, target.folderId)
  const index = siblings.findIndex(({ id }) => id === target.id)
  const canMovePast = (sibling?: Layer) => !!sibling && !isLayerLocked(layers, sibling)
  return { up: canMovePast(siblings[index + 1]), down: canMovePast(siblings[index - 1]) }
})
const isFolderDisabled = computed(
  () =>
    isDisabled.value || isParentLocked.value || (layer.value?.kind === 'group' && isLocked.value),
)

watch(
  () => props.editing?.itemId,
  () => {
    query.value = ''
    isSearchOpen.value = false
  },
)

const rename = (): void => {
  if (layer.value && !isLocked.value && !isDisabled.value) {
    query.value = ''
    menuService.requestRename(layer.value.id)
  }
}

const remove = (): void => {
  if (props.editing) {
    void annotationService.deleteSelection(props.editing.pageId)
  }
}

const move = (direction: 'up' | 'down'): void => {
  if (props.editing && layer.value && order.value[direction] && !isDisabled.value) {
    void commandService.execute({
      type: 'layer.order',
      pageId: props.editing.pageId,
      id: layer.value.id,
      direction,
    })
  }
}

const duplicate = (): void => {
  if (layer.value && !isDisabled.value && !isLocked.value) {
    void clipboardService.duplicateLayer(layer.value.id)
  }
}

const blankMenu = (event: MouseEvent) => {
  const isBusy = !!state.value?.busy
  const entries: MenuItem[] = []
  if (activePage.value) {
    entries.push({
      label: '新建图层',
      children: [
        { label: '拟声字', disabled: isBusy, children: creationOptions('sound') },
        { label: '效果层', disabled: isBusy, children: creationOptions('effect') },
        { label: '文件夹', disabled: isFolderDisabled.value, run: layerService.addFolder },
        { label: '画格', disabled: isBusy, run: () => layerService.addLayer('panel') },
        { label: '气泡', disabled: isBusy, run: () => layerService.addLayer('balloon') },
        { label: '文字', disabled: isBusy, run: () => layerService.addLayer('text') },
      ],
    })
    if (canPasteLayers.value) {
      entries.push(menuService.getPasteItem())
    }
    entries.push({ label: '完成构图编辑', run: () => emit('finish') })
  } else {
    entries.push(
      { label: '新建空白构图', disabled: isBusy, run: () => emit('create') },
      { label: '切换到素材库', run: () => emit('assets') },
    )
  }
  entries.push({ label: '收起左侧栏', dividerBefore: true, run: () => emit('close') })
  menuService.open(event, entries)
}
const treeMenu = (event: MouseEvent) => {
  if (!(event.target as Element).closest('.layer-row')) {
    blankMenu(event)
  }
}
let inputOnFocus: { field: HTMLInputElement | HTMLTextAreaElement; value: string } | undefined
const rememberInput = (event: FocusEvent) => {
  const field = event.target
  inputOnFocus =
    (field instanceof HTMLInputElement && ['text', 'number', 'search'].includes(field.type)) ||
    field instanceof HTMLTextAreaElement
      ? { field, value: field.value }
      : undefined
}
const shortcuts = async (event: KeyboardEvent): Promise<void> => {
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
  } else if (!isDisabled.value && event.key === 'F2') {
    event.preventDefault()
    event.stopPropagation()
    rename()
  } else if (
    (annotation.value || !isDisabled.value) &&
    ['Backspace', 'Delete'].includes(event.key)
  ) {
    event.preventDefault()
    event.stopPropagation()
    remove()
  } else if (!isDisabled.value && (event.ctrlKey || event.metaKey)) {
    const key = event.key.toLowerCase()
    if (key === 't' && layer.value && props.editing && !isLocked.value) {
      event.preventDefault()
      event.stopPropagation()
      const id = props.editing.itemId
      await openEditor?.(id)
      if (composition.itemId === id) {
        compositionService.beginTransform()
      }
    } else if (['c', 'v', 'd'].includes(key)) {
      event.preventDefault()
      event.stopPropagation()
      if (key === 'c') {
        clipboardService.copyLayer(layer.value?.id)
      } else if (key === 'v') {
        void clipboardService.pasteLayers()
      } else {
        duplicate()
      }
    }
  }
}
</script>

<style lang="less" scoped>
:where(.view--composition-sidebar) {
  &.composition-sidebar {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  .composition-sidebar-header {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
    min-height: 34px;
    padding: 0 8px 0 12px;
    border-bottom: 1px solid var(--workspace-line, var(--line));
  }

  .composition-sidebar-header .section-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .composition-sidebar-header > :where(.vector-img, .lucide) {
    flex: none;
    color: var(--text-muted);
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
    padding-inline: 8px;
    margin: 5px 0 0;
    border-radius: 7px;
    background: var(--surface-raised);
    color: var(--text-muted);
    animation: surface-in var(--motion-fast) var(--ease-out);
  }

  .composition-layer-search .field-input {
    width: 100%;
    min-width: 0;
    border: 0;
    background: transparent;
  }

  .composition-layer-actions {
    justify-content: space-between;
  }

  .composition-layer-actions .control-btn {
    width: 34px;
    min-height: 33px;
  }

  .composition-layer-tree {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .new-composition {
    margin: 12px;
  }
}
</style>
