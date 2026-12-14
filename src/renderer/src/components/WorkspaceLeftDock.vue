<script lang="ts">
export type WorkspacePanel = 'layers' | 'elements' | 'assets' | 'library'
</script>

<script setup lang="ts">
import { ref } from 'vue'
import type { OutlineEntry } from '../board/board-items'
import CanvasElementsPanel from '../board/CanvasElementsPanel.vue'
import TechniqueLibrary from './TechniqueLibrary.vue'
import AssetLibrary from './AssetLibrary.vue'
import CompositionSidebar from './CompositionSidebar.vue'
import CompositionInspectorPanel from './CompositionInspectorPanel.vue'
import type { EditingComposition } from '../board/board-items'
defineProps<{
  panel: WorkspacePanel
  open: boolean
  cardLocked?: boolean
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
const library = ref<InstanceType<typeof TechniqueLibrary>>()
defineExpose({ inspectTechnique: (id: string) => library.value?.inspect(id) })
</script>
<template>
  <aside
    id="workspace-panel"
    class="workspace-left-dock"
    aria-label="工作区侧栏"
  >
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
    <CompositionInspectorPanel
      v-if="panel === 'layers' && editing"
      :editing="editing"
      :board-id="boardId"
      :card-locked="cardLocked"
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
      ref="library"
      compact
      @quote="emit('quote', $event)"
    />
    <AssetLibrary
      v-else-if="panel === 'assets'"
      :open="open"
      workspace
      :board-id="boardId"
      :editing-page-id="editing?.pageId"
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
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  width: var(--left-dock-width);
  height: 100%;
  min-height: 0;
  min-width: 0;
  flex-direction: column;
  overflow: hidden;
  background: var(--surface);
  border-right: 1px solid var(--line);
}
</style>
