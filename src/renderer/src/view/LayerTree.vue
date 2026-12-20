<template>
  <section
    ref="tree"
    class="view--layer-tree layers-section content-section"
    :class="{ 'is-embedded': embedded }"
    aria-label="图层管理"
    @contextmenu="menuService.open($event, menuService.getFolderItems())"
    @click.capture="drag.click"
  >
    <div
      v-if="!embedded"
      class="section-heading"
    >
      <h2 class="section-title">图层</h2>
      <div class="tool-group">
        <button
          class="icon-button control-btn"
          aria-label="新建文件夹"
          title="新建文件夹"
          :disabled="state?.busy"
          @click="layerService.addFolder"
        >
          <FolderPlus :size="16" />
        </button>
      </div>
    </div>
    <div
      class="layer-root-drop"
      :class="{ 'is-drop-inside': dropTarget?.id === null }"
    >
      页面根目录
    </div>
    <p
      v-if="!rows.length"
      class="empty-state desc-text"
    >
      {{ search ? '没有匹配的图层' : '暂无图层' }}
    </p>
    <div
      v-for="row in rows"
      :key="row.layer.id"
      class="layer-row toggle-option"
      :aria-current="row.layer.id === selected?.id ? 'true' : undefined"
      :data-layer-id="row.layer.id"
      :data-match="!search || row.layer.name.toLocaleLowerCase().includes(search)"
      :data-folder-id="row.layer.folderId ?? ''"
      :class="{
        'is-active': row.layer.id === selected?.id,
        'is-layer-hidden': !row.visible,
        'is-layer-dragging': dragging === row.layer.id,
        'is-drop-above': dropTarget?.id === row.layer.id && dropTarget?.placement === 'above',
        'is-drop-below': dropTarget?.id === row.layer.id && dropTarget?.placement === 'below',
        'is-drop-inside': dropTarget?.id === row.layer.id && dropTarget?.placement === 'inside',
      }"
      :style="{ paddingLeft: `${row.depth * 15 + 3}px` }"
      @pointerdown="drag.start($event, row.layer)"
      @contextmenu.stop="menu($event, row.layer)"
    >
      <GripVertical
        class="layer-grip"
        :size="11"
      />
      <button
        v-if="row.layer.kind === 'group'"
        class="icon-button folder-toggle control-btn"
        :disabled="!!search"
        :aria-expanded="!!search || !collapsed.has(row.layer.id)"
        :aria-label="`${collapsed.has(row.layer.id) ? '展开' : '折叠'} ${row.layer.name}`"
        @click="toggle(row.layer.id)"
      >
        <component
          :is="!search && collapsed.has(row.layer.id) ? ChevronRight : ChevronDown"
          :size="12"
        />
      </button>
      <span
        v-else
        class="folder-toggle item-text"
      />
      <input
        v-if="renaming === row.layer.id"
        v-model="renameValue"
        class="layer-rename field-input"
        aria-label="图层名称"
        maxlength="160"
        @keydown.enter.stop.prevent="finishRename({ isCommitRequested: true })"
        @keydown.esc.stop.prevent="finishRename({ isCommitRequested: false })"
        @blur="finishRename({ isCommitRequested: true })"
        @pointerdown.stop
      />
      <button
        v-else
        class="layer-select control-btn"
        :aria-pressed="row.layer.id === selected?.id"
        :title="row.layer.name"
        @keydown="moveFocus"
        @click="inspectLayer(row.layer.id)"
        @dblclick="menuService.requestRename(row.layer.id)"
      >
        <component
          :is="
            row.layer.kind === 'group' && (search || !collapsed.has(row.layer.id))
              ? FolderOpen
              : icons[row.layer.kind]
          "
          :size="14"
        /><span class="item-text">{{ row.layer.name }}</span
        ><small
          v-if="row.layer.draft"
          class="tip-text"
          title="草稿层（不导出）"
          >草稿</small
        >
      </button>
      <button
        class="icon-button control-btn"
        title="草稿层（不导出）"
        :aria-label="row.layer.name + ' · 草稿层（不导出）'"
        :aria-pressed="!!row.layer.draft"
        :disabled="row.locked || state?.busy"
        @click="toggleLayerFlag(row.layer, 'draft')"
      >
        <Pencil :size="12" />
      </button>
      <button
        class="icon-button control-btn"
        :aria-label="`${row.layer.visible ? '隐藏' : '显示'} ${row.layer.name}`"
        :disabled="state?.busy"
        @click="toggleLayerFlag(row.layer, 'visible')"
      >
        <component
          :is="row.visible ? Eye : EyeOff"
          :size="13"
        />
      </button>
      <button
        class="icon-button control-btn"
        :aria-label="`${row.layer.locked ? '解锁' : '锁定'} ${row.layer.name}`"
        :disabled="state?.busy"
        @click="toggleLayerFlag(row.layer, 'locked')"
      >
        <component
          :is="row.locked ? LockKeyhole : UnlockKeyhole"
          :size="12"
        />
      </button>
    </div>
    <Teleport to="body"
      ><div
        v-if="dragging"
        class="view--layer-tree layer-drag-ghost"
        :style="{ transform: `translate3d(${drag.ghost.value.x}px, ${drag.ghost.value.y}px, 0)` }"
      >
        {{ drag.ghost.value.name }}<small class="tip-text">{{ dropLabel }}</small>
      </div></Teleport
    >
  </section>
</template>

<script lang="ts" setup>
/** 按文件夹层级展开构图图层，协调搜索、选择、拖动排序与状态切换。 */
import { computed, ref, watch, nextTick, onUnmounted } from 'vue'
import {
  Folder,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  LockKeyhole,
  UnlockKeyhole,
  Pencil,
  GripVertical,
  Frame,
  Type,
  Image,
  MessageCircle,
  PenLine,
  ScanLine,
} from 'lucide-vue-next'

import { compositionService, composition } from '@/renderer/src/store/composition-context'
import { menuService, renameRequest } from '@/renderer/src/store/context-menu'
import { treeHover } from '@/renderer/src/service/card-tree-drop'
import { useLayerDrag } from '@/renderer/src/hook/layer-drag'
import type { Layer } from '@/shared/model'
import { childrenOf, isLayerLocked, isLayerVisible } from '@/shared/layers'
import { page, state, selected, commandService, layerService } from '@/renderer/src/service/editor'

const props = defineProps<{ embedded?: boolean; query?: string }>()
const tree = ref<HTMLElement>()
const collapsed = ref(new Set<string>())
const drag = useLayerDrag((id) => collapsed.value.delete(id))
const dragging = drag.dragging
const dropTarget = computed(() => {
  const hover = treeHover.value
  return hover && !hover.blocked && hover.pageId === page.value?.id ? hover : drag.target.value
})
const renaming = ref<string>()
const renameValue = ref('')
const revealLayer = (layer?: Layer) => {
  let folder = layer?.folderId
  while (folder) {
    collapsed.value.delete(folder)
    folder = page.value?.layers.find((entry) => entry.id === folder)?.folderId
  }
}
watch(
  () => selected.value?.id,
  async () => {
    revealLayer(selected.value)
    await nextTick()
    const row = tree.value?.querySelector<HTMLElement>('.layer-row[aria-current="true"]')
    const scroll = row?.closest<HTMLElement>('.composition-layer-tree')
    if (!row || !scroll || dragging.value) return
    const bounds = row.getBoundingClientRect()
    const clip = scroll.getBoundingClientRect()
    if (bounds.top < clip.top) {
      scroll.scrollTop += bounds.top - clip.top - 3
    } else if (bounds.bottom > clip.bottom) {
      scroll.scrollTop += bounds.bottom - clip.bottom + 3
    }
  },
  { immediate: true },
)
watch(
  renameRequest,
  async (id) => {
    if (!id) return
    const layer = page.value?.layers.find((entry) => entry.id === id)
    if (!layer || state.value?.busy || isLayerLocked(page.value!.layers, layer)) {
      menuService.finishRename()
      return
    }
    revealLayer(layer)
    renaming.value = id
    renameValue.value = layer.name
    window.chiyo.setEditing({ isEditing: true })
    await nextTick()
    const input = tree.value?.querySelector<HTMLInputElement>('.layer-rename')
    input?.focus()
    input?.select()
  },
  { immediate: true },
)
const finishRename = async ({
  isCommitRequested,
}: {
  isCommitRequested: boolean
}): Promise<void> => {
  const id = renaming.value
  if (!id) return
  const name = renameValue.value.trim()
  renaming.value = undefined
  menuService.finishRename()
  const layer = page.value?.layers.find((entry) => entry.id === id)
  if (isCommitRequested && name && name !== layer?.name) {
    await commandService.execute({
      type: 'layer.update',
      pageId: page.value?.id,
      id,
      patch: { name },
    })
  }
  window.chiyo.setEditing({ isEditing: false })
}
const menu = (event: MouseEvent, layer: Layer): void => {
  if (selected.value?.id !== layer.id) {
    void commandService.execute({ type: 'selection.set', id: layer.id })
  }
  menuService.open(event, menuService.getLayerItems(layer))
}
onUnmounted(() => {
  if (renaming.value) {
    menuService.finishRename()
    window.chiyo.setEditing({ isEditing: false })
  }
})
const search = computed(() => props.query?.trim().toLocaleLowerCase() ?? '')
const rows = computed(() => {
  const result: { layer: Layer; depth: number; locked: boolean; visible: boolean }[] = []
  const layers = page.value?.layers ?? []
  const matches = new Set<string>()
  if (search.value) {
    const byId = new Map(layers.map((layer) => [layer.id, layer]))
    for (const layer of layers) {
      if (layer.id === renaming.value || layer.name.toLocaleLowerCase().includes(search.value)) {
        let ancestor: Layer | undefined = layer
        while (ancestor && !matches.has(ancestor.id)) {
          matches.add(ancestor.id)
          ancestor = ancestor.folderId ? byId.get(ancestor.folderId) : undefined
        }
      }
    }
  }
  const visit = (folderId: string | null, depth: number): void => {
    for (const layer of [...childrenOf(layers, folderId)].reverse()) {
      if (search.value && !matches.has(layer.id)) {
        continue
      }
      result.push({
        layer,
        depth,
        locked: isLayerLocked(layers, layer),
        visible: isLayerVisible(layers, layer),
      })
      if (layer.kind === 'group' && (search.value || !collapsed.value.has(layer.id))) {
        visit(layer.id, depth + 1)
      }
    }
  }
  visit(null, 0)
  return result
})
const icons = {
  panel: Frame,
  image: Image,
  text: Type,
  balloon: MessageCircle,
  stroke: PenLine,
  effect: ScanLine,
  group: Folder,
}
const inspectLayer = (id: string) => {
  compositionService.closeSettings()
  compositionService.inspectPage(page.value?.id)
  if (page.value && composition.pageId === page.value.id && !composition.activeGesture) {
    compositionService.selectTool('select')
  }
  if (selected.value?.id !== id) {
    void commandService.execute({ type: 'selection.set', id })
  }
}
const moveFocus = (event: KeyboardEvent) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return
  const options = Array.from(tree.value?.querySelectorAll<HTMLButtonElement>('.layer-select') ?? [])
  const current = options.indexOf(event.currentTarget as HTMLButtonElement)
  if (current < 0) return
  let index: number
  switch (event.key) {
    case 'ArrowDown':
      index = Math.min(current + 1, options.length - 1)
      break
    case 'ArrowUp':
      index = Math.max(current - 1, 0)
      break
    case 'Home':
      index = 0
      break
    case 'End':
      index = options.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  event.stopPropagation()
  options[index].focus({ preventScroll: true })
  options[index].scrollIntoView({ block: 'nearest' })
}
const toggle = (id: string): void => {
  const next = new Set(collapsed.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  collapsed.value = next
}

const dropLabel = computed(() => {
  if (!dropTarget.value) return '无法放置'
  return dropTarget.value.placement === 'inside' ? '移入目录' : '调整顺序'
})

const toggleLayerFlag = (layer: Layer, flag: 'draft' | 'locked' | 'visible') =>
  commandService.execute({ type: 'layer.update', id: layer.id, patch: { [flag]: !layer[flag] } })
</script>

<style lang="less" scoped>
:where(.view--layer-tree) {
  .layer-row.is-active:not(.is-drop-inside) {
    background: color-mix(in srgb, var(--layer-selection) 11%, transparent);
    box-shadow: inset 3px 0 0 var(--layer-selection);
    color: var(--text);
  }

  .layer-row.is-active .layer-select :where(.vector-img, .lucide) {
    color: var(--layer-selection);
  }

  .layer-row.is-active .layer-select {
    font-weight: 600;
  }

  &.layers-section {
    padding: 12px 6px 18px;

    .section-heading,
    .empty-state {
      margin-inline: 8px;
    }
  }

  &.layers-section.is-embedded {
    padding: 0 2px 10px;
  }
}
</style>
