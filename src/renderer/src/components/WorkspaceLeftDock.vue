<script lang="ts">
export type WorkspacePanel = 'layers' | 'elements' | 'assets' | 'library'
</script>

<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { techniqueById, techniqueSources } from '../../../shared/storyboard-techniques'
import TechniqueExample from './TechniqueExample.vue'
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
const inspectedId = ref('')
const detailHeading = ref<HTMLElement>()
const inspected = computed(() => techniqueById.get(inspectedId.value))
async function inspectTechnique(id: string) {
  inspectedId.value = id
  await nextTick()
  detailHeading.value?.focus({ preventScroll: true })
}
defineExpose({ inspectTechnique })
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
    <article
      v-else-if="panel === 'library' && inspected"
      :key="inspected.id"
      class="library-jump-detail"
    >
      <div class="button-row">
        <button @click="inspectedId = ''">返回分镜库</button>
        <button @click="emit('quote', inspected.id)">引用到 AI</button>
      </div>
      <small>{{ inspected.group }}</small>
      <h2
        ref="detailHeading"
        tabindex="-1"
      >
        {{ inspected.name }}
      </h2>
      <p>{{ inspected.use }}</p>
      <TechniqueExample :id="inspected.id" />
      <ol>
        <li
          v-for="beat in inspected.beats"
          :key="beat.title"
        >
          <strong>{{ beat.title }}</strong>
          <p>{{ beat.direction }}</p>
        </li>
      </ol>
      <p>{{ inspected.caution }}</p>
      <details>
        <summary>参考来源</summary>
        <p
          v-for="source in inspected.sources"
          :key="source"
        >
          {{ techniqueSources[source].label }}
          <input
            readonly
            :value="techniqueSources[source].url"
            aria-label="来源链接"
          />
        </p>
      </details>
    </article>
    <TechniqueLibrary
      v-else-if="panel === 'library'"
      compact
      @quote="emit('quote', $event)"
    />
    <AssetLibrary
      v-else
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

.library-jump-detail {
  overflow: auto;
  padding: 12px;
}

.library-jump-detail h2 {
  font-size: 16px;
}

.library-jump-detail .button-row {
  margin-bottom: 12px;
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
