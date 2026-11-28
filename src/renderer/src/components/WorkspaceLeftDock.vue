<script lang="ts">
export type WorkspacePanel = 'layers' | 'assets' | 'generation'
</script>

<script setup lang="ts">
import { PanelLeftClose } from 'lucide-vue-next'
import AssetLibrary from './AssetLibrary.vue'
import CompositionSidebar from './CompositionSidebar.vue'
import WorkspaceGeneration from './WorkspaceGeneration.vue'
import type { EditingComposition } from '../board/board-items'
defineProps<{
  panel: WorkspacePanel
  editing?: EditingComposition
  compositions: { id: string; title: string }[]
  placementSelection: boolean
}>()
const emit = defineEmits<{
  switch: [panel: WorkspacePanel]
  close: []
  edit: [id: string]
  finish: []
  insert: [id: string]
  assetPointer: [event: PointerEvent, id: string]
}>()
const tabs = { layers: '图层', assets: '素材', generation: '生图' } as const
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
    <WorkspaceGeneration
      v-if="panel === 'generation'"
      @insert="emit('insert', $event)"
      @asset-pointer="(event, id) => emit('assetPointer', event, id)"
    />
    <CompositionSidebar
      v-else-if="panel === 'layers'"
      :editing="editing"
      :compositions="compositions"
      @close="emit('close')"
      @edit="emit('edit', $event)"
      @finish="emit('finish')"
    />
    <AssetLibrary
      v-else
      workspace
      :placement-selection="placementSelection"
      @insert="emit('insert', $event)"
      @asset-pointer="(event, id) => emit('assetPointer', event, id)"
    />
  </aside>
</template>
<style scoped lang="less">
.workspace-left-dock {
  display: flex;
  flex: 0 0 clamp(264px, 22vw, 312px);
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
