<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { BotMessageSquare, Crop, PanelLeft, Frame, ImagePlus, Type } from 'lucide-vue-next'
import { state } from '../editor'
import { usePlacementDrag } from '../board/use-placement-drag'
import { useBoardItems, type PlacementKind, type EditingComposition } from '../board/board-items'
import WorkspaceLeftDock, { type WorkspacePanel as Panel } from './WorkspaceLeftDock.vue'
import InfiniteBoard from './InfiniteBoard.vue'
import WorkspaceAgent from './WorkspaceAgent.vue'

const props = defineProps<{ boardId?: string; name: string }>()
const board = ref<InstanceType<typeof InfiniteBoard>>()
const agentRef = ref<InstanceType<typeof WorkspaceAgent>>()
const surface = ref<HTMLElement>()
const lastPanel = ref<Panel>('layers')
const panel = ref<Panel>()
const editingComposition = ref<EditingComposition>()
const assetPoint = ref<[number, number]>()
const selectedId = ref<string>()
const selectedIds = ref<string[]>([])
const armedTool = ref<PlacementKind>()
const creationTools = [
  { kind: 'text', label: '添加文字', icon: Type },
  { kind: 'image', label: '添加图片', icon: ImagePlus },
  { kind: 'composition', label: '添加构图', icon: Frame },
] as const
const agentOpen = ref(true)
const { startElementDrag, startAssetDrag, suppressDragClick, cancelElementDrag } = usePlacementDrag(
  board,
  () => {
    assetPoint.value = undefined
  },
)
const { project, items, itemTitle } = useBoardItems(() => props.boardId)
const canvasKey = computed(() => `${project.value?.id}:${props.boardId ?? 'default'}`)
const hasElements = computed(() => !!items.value.length)
const compositions = computed(() =>
  items.value
    .filter((item) => item.kind === 'page')
    .map((item) => ({ id: item.id, title: itemTitle(item) })),
)
watch(canvasKey, () => {
  cancelElementDrag()
  assetPoint.value = undefined
  editingComposition.value = undefined
  selectedId.value = undefined
  selectedIds.value = []
  armedTool.value = undefined
})

watch(
  [surface, board],
  ([element, canvas], _, cleanup) => {
    if (!element || !canvas) {
      return
    }
    const surfaceElement = element
    const activeBoard = canvas
    let previous = surfaceElement.getBoundingClientRect().left
    function compensate() {
      const left = surfaceElement.getBoundingClientRect().left
      if (left !== previous) {
        activeBoard.shiftViewport(previous - left)
        previous = left
      }
    }
    const observer = new ResizeObserver(compensate)
    observer.observe(element)
    const stop = watch(panel, compensate, { flush: 'post' })
    cleanup(() => {
      observer.disconnect()
      stop()
    })
  },
  { flush: 'post' },
)

function switchPanel(next: Panel) {
  assetPoint.value = undefined
  panel.value = next
}

watch(panel, (next) => {
  if (next) {
    lastPanel.value = next
  }
})
function togglePanel(next: Panel): void {
  assetPoint.value = undefined
  panel.value = panel.value === next ? undefined : next
}

function updateEditingComposition(composition?: EditingComposition): void {
  const previousId = editingComposition.value?.itemId
  editingComposition.value = composition
  if (composition && composition.itemId !== previousId) {
    assetPoint.value = undefined
    panel.value = 'layers'
  }
}

function browseAssets(point: [number, number]): void {
  assetPoint.value = point
  panel.value = 'assets'
}

function closePanel(): void {
  assetPoint.value = undefined
  panel.value = undefined
}

function focusElement(id: string): void {
  board.value?.focusElement(id)
}

async function quoteToAi(ids: string[]): Promise<void> {
  const key = canvasKey.value
  agentOpen.value = true
  await nextTick()
  if (key === canvasKey.value) {
    agentRef.value?.addReferences(ids)
  }
}

function insertAsset(assetId: string): void {
  if (assetPoint.value) {
    void board.value?.addAsset(assetId, assetPoint.value)
    closePanel()
  } else {
    void board.value?.addAsset(assetId)
  }
}

function fit(): void {
  board.value?.fit()
}

function setZoom(value: number): void {
  board.value?.setZoom(value)
}

defineExpose({ fit, setZoom })
</script>

<template>
  <div
    class="workspace-shell"
    @click.capture="suppressDragClick"
  >
    <WorkspaceLeftDock
      v-if="panel"
      :panel="panel"
      :editing="editingComposition"
      :compositions="compositions"
      :placement-selection="!!assetPoint"
      @switch="switchPanel"
      @close="closePanel"
      @insert="insertAsset"
      @asset-pointer="startAssetDrag"
      @edit="board?.editComposition($event)"
      @finish="board?.stopComposition()"
    />
    <div
      ref="surface"
      class="canvas-surface"
    >
      <nav
        class="canvas-rail"
        aria-label="画布工具"
      >
        <div class="rail-group">
          <button
            v-for="tool in creationTools"
            :key="tool.kind"
            type="button"
            class="rail-button"
            :aria-label="tool.label"
            :aria-pressed="armedTool === tool.kind"
            :disabled="state?.busy"
            @pointerdown="startElementDrag($event, tool.kind)"
            @click="board?.beginPlacement(tool.kind)"
          >
            <component
              :is="tool.icon"
              :size="18"
            /><span
              class="rail-tip"
              aria-hidden="true"
              >{{ tool.label }}</span
            >
          </button>
          <button
            type="button"
            class="rail-button"
            aria-label="框选导出"
            :disabled="!hasElements || state?.busy"
            @click="board?.toggleArea()"
          >
            <Crop :size="18" />
            <span
              class="rail-tip"
              aria-hidden="true"
              >框选导出</span
            >
          </button>
        </div>
        <div class="rail-group">
          <button
            type="button"
            class="rail-button"
            :aria-expanded="!!panel"
            :aria-label="panel ? '收起左侧栏' : '展开左侧栏'"
            @click="togglePanel(panel ?? lastPanel)"
          >
            <PanelLeft :size="18" /><span
              class="rail-tip"
              aria-hidden="true"
              >{{ panel ? '收起左侧栏' : '展开左侧栏' }}</span
            >
          </button>
        </div>
      </nav>

      <InfiniteBoard
        :key="canvasKey"
        ref="board"
        :board-id="boardId"
        :workspace-name="name"
        :layers-open="panel === 'layers'"
        @select="selectedId = $event"
        @select-many="selectedIds = $event"
        @quote-to-ai="quoteToAi"
        @placement="armedTool = $event"
        @browse-assets="browseAssets"
        @editing-composition="updateEditingComposition"
        @toggle-layers="togglePanel('layers')"
      />
      <button
        v-if="!agentOpen"
        type="button"
        class="canvas-agent-toggle"
        @click="agentOpen = true"
      >
        <BotMessageSquare :size="16" /> 画布 AI
      </button>
    </div>
    <div
      :class="{ 'is-open': agentOpen }"
      :inert="!agentOpen"
      :aria-hidden="!agentOpen"
      class="agent-dock"
    >
      <WorkspaceAgent
        :key="canvasKey"
        ref="agentRef"
        :board-id="boardId"
        :selected-id="selectedId"
        :selected-ids="selectedIds"
        :open="agentOpen"
        @close="agentOpen = false"
        @focus="focusElement"
      />
    </div>
  </div>
</template>

<style scoped lang="less">
.workspace-shell {
  --workspace-edge: 12px;
  --workspace-line: var(--line);
  --workspace-radius: 9px;
  --rail-width: 46px;

  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: #1b1a1e;
}

.canvas-rail {
  position: absolute;
  z-index: 10;
  top: 50%;
  left: var(--workspace-edge);
  display: flex;
  width: var(--rail-width);
  flex-direction: column;
  gap: 6px;
  padding: 5px 4px;
  user-select: none;
  transform: translateY(-50%);
  background: var(--surface);
  border: 1px solid var(--workspace-line);
  border-radius: var(--workspace-radius);
  box-shadow: 0 2px 8px #0002;
}

.rail-group {
  display: grid;
  gap: 4px;

  & + & {
    padding-top: 6px;
    border-top: 1px solid #3a353d;
  }
}

.rail-button {
  position: relative;
  width: 36px;
  height: 35px;
  padding: 0;
  color: #d3ccd2;
  touch-action: none;
  background: transparent;
  border-color: transparent;
  transition: scale var(--motion-fast) var(--ease-out);

  &:hover {
    background: #37303a;
  }

  &[aria-pressed='true'] {
    color: #f5cfdb;
    background: #402f3a;
    border-color: #634555;
  }
}

.rail-button:active {
  scale: 0.94;
}

.rail-tip {
  position: absolute;
  top: 50%;
  left: calc(100% + 10px);
  padding: 4px 7px;
  color: var(--text);
  white-space: nowrap;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 5px;
  opacity: 0;
  pointer-events: none;
  transform: translate(-4px, -50%);
  transition:
    opacity var(--motion-fast) var(--ease-out),
    transform var(--motion-panel) var(--ease-out);
}

.rail-button:hover .rail-tip {
  opacity: 1;
  transform: translate(0, -50%);
}

.canvas-surface {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  isolation: isolate;
}

.agent-dock {
  --agent-width: clamp(308px, 27vw, 376px);

  width: 0;
  min-width: 0;
  height: 100%;
  flex: none;
  overflow: clip;
  transition: width var(--motion-panel) var(--ease-out);
}

.agent-dock.is-open {
  width: var(--agent-width);
}

.canvas-agent-toggle {
  position: absolute;
  z-index: 8;
  right: var(--workspace-edge);
  bottom: var(--workspace-edge);
  min-height: 32px;
  padding: 5px 11px;
  border-color: var(--workspace-line);
  color: #f1c8d7;
  background: var(--surface);
  border-radius: 999px;
}

@media (prefers-reduced-motion: reduce) {
  .rail-button,
  .rail-tip,
  .agent-dock {
    transition: none;
  }

  .rail-button:active {
    scale: none;
  }
}
</style>
