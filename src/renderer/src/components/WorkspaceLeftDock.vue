<script lang="ts">
export type WorkspacePanel = 'layers' | 'elements' | 'assets' | 'library'
</script>

<script setup lang="ts">
import type { OutlineEntry } from '../board/board-items'
import { PanelLeftClose } from 'lucide-vue-next'
import CanvasElementsPanel from '../board/CanvasElementsPanel.vue'
import TechniqueLibrary from './TechniqueLibrary.vue'
import AssetLibrary from './AssetLibrary.vue'
import CompositionSidebar from './CompositionSidebar.vue'
import type { EditingComposition } from '../board/board-items'
defineProps<{
  panel: WorkspacePanel
  editing?: EditingComposition
  boardId?: string
  outline: OutlineEntry[]
  selectedIds: string[]
  placementSelection: boolean
}>()
const emit = defineEmits<{
  quote: [id: string]
  switch: [panel: WorkspacePanel]
  create: []
  generate: [id: string]
  toggleLock: [id: string]
  focus: [id: string]
  rowMenu: [event: MouseEvent, id: string]
  close: []
  edit: [id: string]
  finish: []
  insert: [id: string]
  assetPointer: [event: PointerEvent, id: string]
}>()
const tabs = { layers: '图层', elements: '元素', assets: '素材', library: '资料库' } as const
</script>
<template>
  <aside
    class="workspace-left-dock"
    aria-label="工作区侧栏"
  >
    <header class="dock-header">
      <nav aria-label="左侧栏面板">
        <button
          v-for="(label, key) in tabs"
          :key="key"
          type="button"
          :aria-pressed="panel === key"
          @click="emit('switch', key)"
        >
          {{ label }}
        </button>
      </nav>
      <button
        class="icon-button"
        type="button"
        aria-label="收起左侧栏"
        title="收起左侧栏"
        @click="emit('close')"
      >
        <PanelLeftClose :size="16" />
      </button>
    </header>
    <CompositionSidebar
      v-if="panel === 'layers'"
      :editing="editing"
      @focus="emit('focus', $event)"
      @close="emit('close')"
      @edit="emit('edit', $event)"
      @create="emit('create')"
      @assets="emit('switch', 'assets')"
      @finish="emit('finish')"
    />
    <CanvasElementsPanel
      v-else-if="panel === 'elements'"
      :outline="outline"
      :selected-ids="selectedIds"
      @toggle-lock="emit('toggleLock', $event)"
      @focus="emit('focus', $event)"
      @edit="emit('edit', $event)"
      @row-menu="(event, id) => emit('rowMenu', event, id)"
    />
    <TechniqueLibrary
      v-else-if="panel === 'library'"
      compact
      @quote="emit('quote', $event)"
    />
    <AssetLibrary
      v-else
      workspace
      :board-id="boardId"
      :placement-selection="placementSelection"
      @close="emit('close')"
      @generate="emit('generate', $event)"
      @insert="emit('insert', $event)"
      @asset-pointer="(event, id) => emit('assetPointer', event, id)"
    />
  </aside>
</template>
<style scoped lang="less">
.workspace-left-dock {
  display: flex;
  width: var(--left-width);
  height: 100%;
  min-height: 0;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  background: var(--surface);
  border-right: 1px solid var(--line);
}

.dock-header {
  height: 40px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 8px;
  border-bottom: 1px solid var(--line);
}

.dock-header nav {
  display: flex;
  gap: 2px;
}

.dock-header nav button {
  padding: 2px 10px;
  min-height: 26px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
}

.dock-header nav button[aria-pressed='true'] {
  color: var(--text);
  background: var(--surface-raised);
}
</style>
