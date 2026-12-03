<script setup lang="ts">
import { computed, nextTick, ref, watch, provide } from 'vue'
import {
  BookOpen,
  BotMessageSquare,
  Crop,
  PanelLeft,
  Frame,
  ImagePlus,
  Type,
} from 'lucide-vue-next'
import GptBlossom from '../board/GptBlossom.vue'
import NovelAiQuill from '../board/NovelAiQuill.vue'
import { useSidebarLayout } from '../sidebar-layout'
import { assetUrl, execute, notice, state } from '../editor'
import { boardPromptQuote } from '../board/use-composer-field'
import { isGenerating, outputAsset, statusLabel } from '../board/nai-v5'
import { usePlacementDrag } from '../board/use-placement-drag'
import { useBoardItems, type PlacementKind, type EditingComposition } from '../board/board-items'
import WorkspaceLeftDock, { type WorkspacePanel as Panel } from './WorkspaceLeftDock.vue'
import AnnotationQueueBar from './AnnotationQueueBar.vue'
import { composition, openCompositionEditor } from '../board/composition-context'
import { compositionLocation, pendingTechnique } from '../session'
import { manuscriptPageRows } from '../../../shared/model'
import { selectAnnotation, showAnnotations } from '../editor'
import CompositionInspectorPanel from './CompositionInspectorPanel.vue'
import InfiniteBoard from './InfiniteBoard.vue'
import WorkspaceAgent from './WorkspaceAgent.vue'

const props = defineProps<{ boardId?: string; name: string }>()
const board = ref<InstanceType<typeof InfiniteBoard>>()
provide(openCompositionEditor, async (id) => {
  if (composition.itemId !== id) await board.value?.editComposition(id)
})
provide('board-create-gpt', (id: string) => board.value?.createGptFromAsset(id))
const agentRef = ref<InstanceType<typeof WorkspaceAgent>>()
const dockContent = ref<InstanceType<typeof WorkspaceLeftDock>>()
async function inspectTechnique(id: string) {
  switchPanel('library')
  await nextTick()
  await dockContent.value?.inspectTechnique(id)
}
const leftDock = ref<HTMLElement>()
const lastPanel = ref<Panel>('layers')
const panel = ref<Panel>()

const assetDestination = ref<{ point: [number, number]; itemId?: string }>()
const selectedId = ref<string>()
const selectedIds = ref<string[]>([])
const armedTool = ref<PlacementKind>()
const creationTools = [
  { kind: 'text', label: '添加文字', icon: Type },
  { kind: 'image', label: '添加图片', icon: ImagePlus },
  { kind: 'gpt-image', label: 'GPT 生图', icon: GptBlossom },
  { kind: 'nai-v5', label: 'V5 生图', icon: NovelAiQuill },
  { kind: 'composition', label: '添加构图', icon: Frame },
] as const
const agentOpen = ref(true)
const promptQuote = ref('')
provide(boardPromptQuote, promptQuote)
function quotePrompt(text: string) {
  agentOpen.value = true
  promptQuote.value = text
}
const docks = useSidebarLayout((side) => (side === 'left' ? !!panel.value : agentOpen.value))
const agentToggle = ref<HTMLButtonElement>()
async function expandAgent() {
  agentOpen.value = true
  await nextTick()
  agentRef.value?.focusConversation()
}

async function collapseAgent() {
  agentOpen.value = false
  await nextTick()
  agentToggle.value?.focus({ preventScroll: true })
}
const { startElementDrag, startAssetDrag, suppressDragClick, cancelElementDrag } = usePlacementDrag(
  board,
  () => {
    assetDestination.value = undefined
  },
)
const { project, items, itemTitle, itemMeta, pageById } = useBoardItems(() => props.boardId)
const canvasKey = computed(() => `${project.value?.id}:${props.boardId ?? 'default'}`)
const hasElements = computed(() => !!items.value.length)
const pageOrder = computed(
  () =>
    new Map(
      (project.value ? manuscriptPageRows(project.value) : []).map(({ page }, index) => [
        page.id,
        index,
      ]),
    ),
)
const outline = computed(() =>
  [...items.value].reverse().map((item) => {
    let meta = itemMeta(item) ?? ''
    if (item.kind === 'page') {
      meta = (pageById(item.pageId)?.layers.length ?? 0) + ' 层'
    }
    if (item.kind === 'text') {
      meta = Math.round(item.width) + '×' + Math.round(item.height)
    }
    if (item.kind === 'nai-v5') {
      meta = item.recipe.width + '×' + item.recipe.height
      if (isGenerating(item) || item.status === 'failed') {
        meta = statusLabel(item)
      } else if (outputAsset(item)) {
        meta = 'v' + (item.runAssetIds.indexOf(outputAsset(item)!) + 1)
      } else if (item.recipe.img2img) {
        meta = '图生图'
      }
    }
    const asset = outputAsset(item)
    return {
      id: item.id,
      title: itemTitle(item),
      kind: item.kind,
      meta,
      locked: item.locked,
      pageIndex: item.kind === 'page' ? pageOrder.value.get(item.pageId) : undefined,
      thumbnail: asset && assetUrl(asset),
    }
  }),
)
watch(canvasKey, () => {
  cancelElementDrag()
  assetDestination.value = undefined

  selectedId.value = undefined
  selectedIds.value = []
  armedTool.value = undefined
})

watch(
  [leftDock, board],
  ([dock, canvas], _, cleanup) => {
    if (!dock || !canvas) {
      return
    }
    let previous = dock.getBoundingClientRect().width
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      if (width !== previous) {
        canvas.shiftViewport(previous - width)
        previous = width
      }
    })
    observer.observe(dock)
    cleanup(() => observer.disconnect())
  },
  { flush: 'post' },
)

function switchPanel(next: Panel) {
  assetDestination.value = undefined
  panel.value = next
}

watch(panel, (next) => {
  if (next) {
    lastPanel.value = next
  }
})
function togglePanel(next: Panel): void {
  assetDestination.value = undefined
  panel.value = panel.value === next ? undefined : next
}

const compositions = computed(() =>
  items.value
    .filter((item) => item.kind === 'page')
    .map((item) => ({ itemId: item.id, pageId: item.pageId, title: itemTitle(item) })),
)
const layerCompositionId = ref('')
const memoryKey = computed(() => 'chiyo.layers.' + canvasKey.value)
watch(
  [memoryKey, compositions],
  ([key, list]) => {
    const remembered = localStorage.getItem(key)
    layerCompositionId.value =
      list.find((item) => item.itemId === remembered)?.itemId ?? list[0]?.itemId ?? ''
  },
  { immediate: true },
)
const layerComposition = computed(() =>
  compositions.value.find((item) => item.itemId === layerCompositionId.value),
)
function chooseComposition(id: string) {
  layerCompositionId.value = id
  localStorage.setItem(memoryKey.value, id)
}
function updateEditingComposition(composition?: EditingComposition) {
  if (composition) {
    chooseComposition(composition.itemId)
  }
}
function selectItem(id?: string) {
  composition.inspectPage = undefined
  composition.settingsPage = undefined
  selectedId.value = id
  if (id && compositions.value.some((item) => item.itemId === id)) {
    chooseComposition(id)
  }
}
watch(
  [
    () => layerComposition.value?.pageId,
    panel,
    () => state.value?.busy,
    () => project.value?.activePageId,
  ],
  ([id, current, busy, active]) => {
    if (id && current === 'layers' && !busy && active !== id) {
      void execute({ type: 'page.select', id })
    }
  },
  { immediate: true },
)
function browseAssets(point: [number, number], itemId?: string): void {
  assetDestination.value = { point, itemId }
  panel.value = 'assets'
}

function closePanel(): void {
  assetDestination.value = undefined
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

async function quoteTechnique(id: string) {
  const key = canvasKey.value
  agentOpen.value = true
  await nextTick()
  if (canvasKey.value === key) agentRef.value?.addTechnique(id)
}
watch(
  [agentRef, pendingTechnique],
  ([agent, reference]) => {
    if (agent && reference && reference.projectId === project.value?.id) {
      pendingTechnique.value = undefined
      void quoteTechnique(reference.id)
    }
  },
  { flush: 'post' },
)

function insertAsset(assetId: string): void {
  const destination = assetDestination.value
  if (destination) {
    if (destination.itemId) {
      void board.value?.fillFromAsset(destination.itemId, assetId)
    } else {
      void board.value?.addAsset(assetId, destination.point)
    }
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

watch(
  [board, compositionLocation],
  async ([canvas, target]) => {
    if (
      !canvas ||
      !target ||
      target.projectId !== project.value?.id ||
      target.boardId !== props.boardId
    )
      return
    compositionLocation.value = undefined
    if (target.focusCard) {
      canvas.focusElement(target.itemId)
      return
    }
    if (target.companionId) {
      canvas.focusSpread(target.itemId, target.companionId)
      return
    }
    chooseComposition(target.itemId)
    if (target.annotationId || target.layerId) panel.value = 'layers'
    await canvas.editComposition(target.itemId)
    if (target.openTechniques && board.value === canvas) {
      if (composition.itemId === target.itemId) composition.openTechniques = true
      else notice.value = '请先解锁画布上的漫画页，再选择分镜技法'
    }
    if (
      board.value === canvas &&
      target.annotationId &&
      pageById(project.value!.activePageId)?.annotations?.some((a) => a.id === target.annotationId)
    ) {
      showAnnotations.value = true
      selectAnnotation(target.annotationId)
    } else if (
      board.value === canvas &&
      target.layerId &&
      pageById(project.value!.activePageId)?.layers.some((l) => l.id === target.layerId)
    ) {
      selectAnnotation(undefined)
      await execute({ type: 'selection.set', id: target.layerId })
    }
  },
  { flush: 'post' },
)
const zoom = computed(() => board.value?.zoom)
defineExpose({
  fit,
  setZoom,
  switchPanel,
  panel,
  zoom,
  inspectTechnique,
  focusElement,
  selectAll: () => board.value?.selectAll(),
})
</script>

<template>
  <div
    class="workspace-shell"
    :class="{ 'is-resizing': docks.resizing.value }"
    :style="{
      '--left-dock-width': docks.left.value + 'px',
      '--agent-width': docks.right.value + 'px',
    }"
    @click.capture="suppressDragClick"
  >
    <div
      ref="leftDock"
      class="left-dock"
      :class="{ 'is-open': !!panel }"
      :inert="!panel"
      :aria-hidden="!panel"
    >
      <WorkspaceLeftDock
        ref="dockContent"
        :panel="panel ?? lastPanel"
        :editing="layerComposition"
        :outline="outline"
        :selected-ids="selectedIds"
        :board-id="boardId"
        :placement-selection="!!assetDestination"
        @toggle-lock="board?.toggleLock($event)"
        @focus="focusElement"
        @row-menu="(event, id) => board?.outlineMenu(event, id)"
        @switch="switchPanel"
        @quote="quoteTechnique"
        @close="closePanel"
        @insert="insertAsset"
        @asset-pointer="startAssetDrag"
        @edit="board?.editComposition($event)"
        @finish="composition.focusMode ? board?.leaveFocus() : board?.stopComposition()"
        @create="board?.openCompositionMenu()"
        @generate="board?.createFromAsset($event)"
      />
      <div
        v-if="panel"
        class="dock-resizer left-resizer"
        role="separator"
        tabindex="0"
        aria-label="调整左侧栏宽度"
        aria-orientation="vertical"
        :aria-valuenow="docks.left.value"
        @pointerdown="docks.start($event, 'left')"
        @pointermove="docks.move"
        @pointerup="docks.end"
        @pointercancel="docks.end"
        @lostpointercapture="docks.end"
        @dblclick="docks.reset('left')"
        @keydown="docks.key($event, 'left')"
      />
    </div>
    <div class="canvas-surface">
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
            :data-tooltip="tool.label"
            :aria-pressed="armedTool === tool.kind"
            :disabled="state?.busy"
            @pointerdown="startElementDrag($event, tool.kind)"
            @click="board?.beginPlacement(tool.kind)"
          >
            <component
              :is="tool.icon"
              :size="18"
            />
          </button>
          <button
            type="button"
            class="rail-button"
            aria-label="框选导出"
            data-tooltip="框选导出"
            :disabled="!hasElements || state?.busy"
            @click="board?.toggleArea()"
          >
            <Crop :size="18" />
          </button>
        </div>
        <div class="rail-group">
          <button
            type="button"
            class="rail-button"
            aria-label="分镜资料库"
            data-tooltip="分镜资料库"
            :aria-pressed="panel === 'library'"
            @click="togglePanel('library')"
          >
            <BookOpen :size="18" />
          </button>
          <button
            type="button"
            class="rail-button"
            :aria-expanded="!!panel"
            :aria-label="panel ? '收起左侧栏' : '展开左侧栏'"
            :data-tooltip="panel ? '收起左侧栏' : '展开左侧栏'"
            @click="togglePanel(panel ?? lastPanel)"
          >
            <PanelLeft :size="18" />
          </button>
        </div>
      </nav>

      <InfiniteBoard
        :key="canvasKey"
        ref="board"
        :board-id="boardId"
        :workspace-name="name"
        :right-inset="agentOpen ? docks.right.value + 24 : 0"
        :layers-open="panel === 'layers'"
        @asset-pointer="startAssetDrag"
        @select="selectItem"
        @select-many="selectedIds = $event"
        @quote-to-ai="quoteToAi"
        @quote-prompt="quotePrompt"
        @placement="armedTool = $event"
        @browse-assets="browseAssets"
        @editing-composition="updateEditingComposition"
        @toggle-layers="togglePanel('layers')"
      />
      <CompositionInspectorPanel
        :editing="layerComposition"
        :card-locked="items.find((i) => i.id === layerCompositionId)?.locked"
        :right="agentOpen ? docks.right.value + 24 : 12"
      />
      <AnnotationQueueBar :style="{ right: agentOpen ? docks.right.value + 24 + 'px' : '0' }" />
      <Transition name="dialog-popup"
        ><button
          v-if="!agentOpen"
          ref="agentToggle"
          type="button"
          class="canvas-agent-toggle"
          :aria-label="agentRef?.isRunning ? '展开画布 AI，生成中' : '展开画布 AI'"
          :aria-expanded="false"
          @click="expandAgent"
        >
          <BotMessageSquare :size="16" /> 画布 AI
          <i
            v-if="agentRef?.isRunning"
            class="vfive-busy-dot"
            aria-hidden="true"
          /></button
      ></Transition>
    </div>
    <div
      :class="{ 'is-open': agentOpen }"
      :inert="!agentOpen"
      :aria-hidden="!agentOpen"
      class="agent-dock"
    >
      <div
        v-if="agentOpen"
        class="dock-resizer right-resizer"
        role="separator"
        tabindex="0"
        aria-label="调整AI 侧栏宽度"
        aria-orientation="vertical"
        :aria-valuenow="docks.right.value"
        @pointerdown="docks.start($event, 'right')"
        @pointermove="docks.move"
        @pointerup="docks.end"
        @pointercancel="docks.end"
        @lostpointercapture="docks.end"
        @dblclick="docks.reset('right')"
        @keydown="docks.key($event, 'right')"
      />
      <WorkspaceAgent
        :key="canvasKey"
        ref="agentRef"
        :board-id="boardId"
        :selected-id="selectedId"
        :selected-ids="selectedIds"
        :open="agentOpen"
        @close="collapseAgent"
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
  transition:
    var(--button-transition),
    scale var(--motion-fast) var(--ease-out);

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

.canvas-surface {
  position: relative;
  display: flex;
  flex: 1;
  min-width: min(360px, 100%);
  min-height: 0;
  isolation: isolate;
}

.agent-dock,
.left-dock {
  position: relative;
  width: 0;
  min-width: 0;
  height: 100%;
  flex: none;
  overflow: clip;
  pointer-events: none;
  transition: width 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.agent-dock.is-open,
.left-dock.is-open {
  pointer-events: auto;
}

.agent-dock {
  position: absolute;
  z-index: 20;
  inset: 12px 12px 12px auto;
  height: auto;
  visibility: hidden;
  transition:
    width 200ms cubic-bezier(0.2, 0.8, 0.2, 1),
    visibility 0s linear 200ms;
  background: var(--surface);
  outline: 1px solid rgb(255 255 255 / 9%);
  border-radius: 14px;
  box-shadow:
    0 14px 40px rgb(0 0 0 / 44%),
    0 2px 10px rgb(0 0 0 / 24%);
}

.agent-dock.is-open {
  visibility: visible;
  transition-delay: 0s;
  width: var(--agent-width);
}

.agent-dock .canvas-agent {
  position: absolute;
  inset-block: 0;
  inset-inline-end: 0;
  width: var(--agent-width);
}

.left-dock.is-open {
  width: var(--left-dock-width);
}

.dock-resizer {
  position: absolute;
  z-index: 8;
  inset-block: 0;
  width: 6px;
  touch-action: none;
  cursor: col-resize;
}

.left-resizer {
  right: 0;
}

.right-resizer {
  left: 0;
}

.dock-resizer::after {
  content: '';
  position: absolute;
  inset: 0 2px;
  background: var(--text-muted);
  opacity: 0;
  transition: opacity var(--motion-fast) var(--ease-standard);
}

.dock-resizer:hover::after,
.dock-resizer:active::after {
  opacity: 0.65;
}

.is-resizing {
  --inspector-position-duration: 0ms;
}

.is-resizing .left-dock,
.is-resizing .agent-dock {
  transition: none;
}

.canvas-agent-toggle {
  position: absolute;
  z-index: 100002;
  right: var(--workspace-edge);
  bottom: var(--workspace-edge);
  height: 36px;
  padding: 5px 11px;
  border: 1px solid var(--workspace-line);
  color: #f1c8d7;
  background: var(--surface);
  border-radius: var(--workspace-radius);
  box-shadow: 0 6px 18px #0004;
}

@media (prefers-reduced-motion: reduce) {
  .rail-button,
  .left-dock,
  .agent-dock {
    transition: none;
  }

  .rail-button:active {
    scale: none;
  }
}
</style>
