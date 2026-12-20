<template>
  <aside
    id="workspace-panel"
    class="view--workspace-left-dock workspace-left-dock"
    aria-label="工作区侧栏"
  >
    <div
      ref="tabs"
      class="panel-tabs"
      role="group"
      aria-label="素材管理分类"
      @keydown="navigateChoices({ event: $event })"
    >
      <button
        v-for="entry in panels"
        :key="entry.id"
        class="control-btn"
        type="button"
        :aria-pressed="panel === entry.id"
        :tabindex="panel === entry.id ? 0 : -1"
        @click="switchPanel(entry.id)"
      >
        {{ entry.name }}
      </button>
    </div>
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

<script lang="ts" setup>
/** 按当前面板切换图层、元素、素材和资料库，协调选择与画布放置请求。 */
import { ref } from 'vue'

import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import type { OutlineEntry, EditingComposition } from '@/renderer/src/hook/board'
import CanvasElementsPanel from '@/renderer/src/view/board/CanvasElementsPanel.vue'
import TechniqueLibrary from '@/renderer/src/view/library/TechniqueLibrary.vue'
import AssetLibrary from '@/renderer/src/view/asset/AssetLibrary.vue'
import CompositionSidebar from '@/renderer/src/view/composition/CompositionSidebar.vue'
import CompositionInspectorPanel from '@/renderer/src/view/composition/CompositionInspectorPanel.vue'

import type { WorkspaceLeftDockPanel } from './type'

const props = defineProps<{
  panel: WorkspaceLeftDockPanel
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
  switch: [panel: WorkspaceLeftDockPanel]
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
const panels = [
  { id: 'layers', name: '图层' },
  { id: 'elements', name: '元素' },
  { id: 'assets', name: '素材' },
  { id: 'library', name: '资料库' },
] as const
const library = ref<InstanceType<typeof TechniqueLibrary>>()
const tabs = ref<HTMLElement>()
const focusTab = () =>
  tabs.value
    ?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    ?.focus({ preventScroll: true })
defineExpose({ focusTab, inspectTechnique: (id: string) => library.value?.inspect(id) })

const switchPanel = (panel: WorkspaceLeftDockPanel) => {
  if (props.panel !== panel) {
    emit('switch', panel)
  }
}
</script>

<style lang="less" scoped>
:where(.view--workspace-left-dock) {
  &.workspace-left-dock {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    display: flex;
    flex-direction: column;
    width: var(--left-dock-width);
    min-width: 0;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    border-right: 1px solid var(--line);
    background: var(--surface);
  }

  &.workspace-left-dock > :not(.panel-tabs) {
    animation: surface-in var(--motion-fast) var(--ease-out);
  }

  .panel-tabs {
    display: grid;
    gap: 2px;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    flex: none;
    padding: 6px 8px;
    border-bottom: 1px solid var(--line);
  }

  .panel-tabs .control-btn {
    min-width: 0;
    min-height: 28px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
  }

  .panel-tabs .control-btn:hover {
    background: var(--control-hover);
    color: var(--text);
  }

  .panel-tabs .control-btn[aria-pressed='true'] {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent);
  }
}
</style>
