<script setup lang="ts">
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
import { treeHover } from '../board/card-tree-drop'
import { composition } from '../board/composition-context'
import { useLayerDrag } from '../layer-drag'
import { openMenu, layerMenu, folderMenu, renameRequest } from '../context-menu'
import type { Layer } from '../../../shared/model'
import { childrenOf, isLayerLocked, isLayerVisible } from '../../../shared/layers'
import { page, state, selected, execute, addFolder } from '../editor'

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
function revealLayer(layer?: Layer) {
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
    const row = tree.value?.querySelector<HTMLElement>('.layer-row.active')
    const scroll = row?.closest<HTMLElement>('.composition-layer-tree')
    if (!row || !scroll || dragging.value) return
    const bounds = row.getBoundingClientRect()
    const clip = scroll.getBoundingClientRect()
    if (bounds.top < clip.top) scroll.scrollTop += bounds.top - clip.top - 3
    else if (bounds.bottom > clip.bottom) scroll.scrollTop += bounds.bottom - clip.bottom + 3
  },
  { immediate: true },
)
watch(
  renameRequest,
  async (id) => {
    if (!id) return
    const layer = page.value?.layers.find((entry) => entry.id === id)
    if (!layer || state.value?.busy || isLayerLocked(page.value!.layers, layer)) {
      renameRequest.value = undefined
      return
    }
    revealLayer(layer)
    renaming.value = id
    renameValue.value = layer.name
    window.chiyo.setEditing(true)
    await nextTick()
    const input = tree.value?.querySelector<HTMLInputElement>('.layer-rename')
    input?.focus()
    input?.select()
  },
  { immediate: true },
)
async function finishRename(commit: boolean): Promise<void> {
  const id = renaming.value
  if (!id) return
  const name = renameValue.value.trim()
  renaming.value = undefined
  renameRequest.value = undefined
  const layer = page.value?.layers.find((entry) => entry.id === id)
  if (commit && name && name !== layer?.name)
    await execute({ type: 'layer.update', pageId: page.value?.id, id, patch: { name } })
  window.chiyo.setEditing(false)
}
function menu(event: MouseEvent, layer: Layer): void {
  if (selected.value?.id !== layer.id) void execute({ type: 'selection.set', id: layer.id })
  openMenu(event, layerMenu(layer))
}
onUnmounted(() => {
  if (renaming.value) {
    renameRequest.value = undefined
    window.chiyo.setEditing(false)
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
  function visit(folderId: string | null, depth: number): void {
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
function inspectLayer(id: string) {
  composition.settingsPage = undefined
  composition.inspectPage = page.value?.id
  if (page.value && composition.pageId === page.value.id && !composition.activeGesture) {
    composition.tool = 'select'
  }
  if (selected.value?.id !== id) void execute({ type: 'selection.set', id })
}
function toggle(id: string): void {
  const next = new Set(collapsed.value)
  if (next.has(id)) {
    next.delete(id)
  } else {
    next.add(id)
  }
  collapsed.value = next
}
</script>

<template>
  <section
    ref="tree"
    class="layers-section"
    :class="{ 'is-embedded': embedded }"
    aria-label="图层管理"
    @contextmenu="openMenu($event, folderMenu())"
    @click.capture="drag.click"
  >
    <div
      v-if="!embedded"
      class="section-heading"
    >
      <h2>图层</h2>
      <div class="tool-group">
        <button
          class="icon-button"
          aria-label="新建文件夹"
          title="新建文件夹"
          :disabled="state?.busy"
          @click="addFolder"
        >
          <FolderPlus :size="16" />
        </button>
      </div>
    </div>
    <div
      class="layer-root-drop"
      :class="{ 'drop-inside': dropTarget?.id === null }"
    >
      页面根目录
    </div>
    <p
      v-if="!rows.length"
      class="empty-state"
    >
      {{ search ? '没有匹配的图层' : '暂无图层' }}
    </p>
    <div
      v-for="row in rows"
      :key="row.layer.id"
      class="layer-row"
      :data-layer-id="row.layer.id"
      :data-folder-id="row.layer.folderId ?? ''"
      :class="{
        active: row.layer.id === selected?.id,
        'layer-hidden': !row.visible,
        'layer-dragging': dragging === row.layer.id,
        'drop-above': dropTarget?.id === row.layer.id && dropTarget?.placement === 'above',
        'drop-below': dropTarget?.id === row.layer.id && dropTarget?.placement === 'below',
        'drop-inside': dropTarget?.id === row.layer.id && dropTarget?.placement === 'inside',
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
        class="icon-button folder-toggle"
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
        class="folder-toggle"
      />
      <input
        v-if="renaming === row.layer.id"
        v-model="renameValue"
        class="layer-rename"
        aria-label="图层名称"
        maxlength="160"
        @keydown.enter.stop.prevent="finishRename(true)"
        @keydown.esc.stop.prevent="finishRename(false)"
        @blur="finishRename(true)"
        @pointerdown.stop
      />
      <button
        v-else
        class="layer-select"
        :aria-pressed="row.layer.id === selected?.id"
        :title="row.layer.name"
        @click="inspectLayer(row.layer.id)"
        @dblclick="renameRequest = row.layer.id"
      >
        <component
          :is="
            row.layer.kind === 'group' && (search || !collapsed.has(row.layer.id))
              ? FolderOpen
              : icons[row.layer.kind]
          "
          :size="14"
        /><span>{{ row.layer.name }}</span
        ><small
          v-if="row.layer.draft"
          title="草稿层（不导出）"
          >草稿</small
        >
      </button>
      <button
        class="icon-button"
        title="草稿层（不导出）"
        :aria-label="row.layer.name + ' · 草稿层（不导出）'"
        :aria-pressed="!!row.layer.draft"
        :disabled="row.locked || state?.busy"
        @click="
          execute({ type: 'layer.update', id: row.layer.id, patch: { draft: !row.layer.draft } })
        "
      >
        <Pencil :size="12" />
      </button>
      <button
        class="icon-button"
        :aria-label="`${row.layer.visible ? '隐藏' : '显示'} ${row.layer.name}`"
        :disabled="state?.busy"
        @click="
          execute({
            type: 'layer.update',
            id: row.layer.id,
            patch: { visible: !row.layer.visible },
          })
        "
      >
        <component
          :is="row.visible ? Eye : EyeOff"
          :size="13"
        />
      </button>
      <button
        class="icon-button"
        :aria-label="`${row.layer.locked ? '解锁' : '锁定'} ${row.layer.name}`"
        :disabled="state?.busy"
        @click="
          execute({ type: 'layer.update', id: row.layer.id, patch: { locked: !row.layer.locked } })
        "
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
        class="layer-drag-ghost"
        :style="{ transform: `translate3d(${drag.ghost.value.x}px, ${drag.ghost.value.y}px, 0)` }"
      >
        {{ drag.ghost.value.name
        }}<small>{{
          dropTarget ? (dropTarget.placement === 'inside' ? '移入目录' : '调整顺序') : '无法放置'
        }}</small>
      </div></Teleport
    >
  </section>
</template>

<style scoped lang="less">
.layer-row.active:not(.drop-inside) {
  background: color-mix(in srgb, var(--layer-selection) 11%, transparent);
  box-shadow: inset 3px 0 0 var(--layer-selection);
  color: var(--text);
}

.layer-row.active .layer-select svg {
  color: var(--layer-selection);
}

.layer-row.active .layer-select {
  font-weight: 600;
}

.layers-section.is-embedded {
  padding: 0 10px 10px;
}
</style>
