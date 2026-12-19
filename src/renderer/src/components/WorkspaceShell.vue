<script setup lang="ts">
import { computed, nextTick, ref, watch, provide } from 'vue'
import {
  Sparkles,
  Crop,
  SquareArrowOutUpRight,
  Group,
  Film,
  PanelsTopLeft,
  ImagePlus,
  MapPin,
  Camera,
  ClipboardCheck,
  StickyNote,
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
import { boardChat } from '../board/board-chat'
import { selectAnnotation, showAnnotations } from '../editor'
import InfiniteBoard from './InfiniteBoard.vue'
import WorkspaceAgent from './WorkspaceAgent.vue'

const props = defineProps<{ boardId?: string; name: string }>()
const board = ref<InstanceType<typeof InfiniteBoard>>()
provide(openCompositionEditor, async (id) => {
  if (composition.itemId !== id) await board.value?.editComposition(id)
})
provide('board-create-gpt', (id: string) => board.value?.createGptFromAsset(id))
provide('board-create-stage', (id: string, sourceId?: string) =>
  board.value?.addStage(id, sourceId),
)
const agentRef = ref<InstanceType<typeof WorkspaceAgent>>()
const dockContent = ref<InstanceType<typeof WorkspaceLeftDock>>()
async function inspectTechnique(id: string) {
  switchPanel('library')
  await nextTick()
  await dockContent.value?.inspectTechnique(id)
}
const lastPanel = ref<Panel>('layers')
const panel = ref<Panel>()

const assetDestination = ref<{ point: [number, number]; itemId?: string }>()
const selectedId = ref<string>()
const selectedIds = ref<string[]>([])
const armedTool = ref<PlacementKind>()
const creationTools = [
  { kind: 'composition', label: '添加构图', icon: PanelsTopLeft },
  { kind: 'storyboard', label: '添加分镜稿', icon: Film },
  { kind: 'text', label: '添加文字', icon: Type },
  { kind: 'note', label: '添加备注', icon: StickyNote },
  { kind: 'image', label: '添加图片', icon: ImagePlus },
  { kind: 'blocking', label: '添加站位图', icon: MapPin },
  { kind: 'camera', label: '添加 3D 镜头', icon: Camera },
  { kind: 'gpt-image', label: 'GPT 生图', icon: GptBlossom },
  { kind: 'nai-v5', label: 'V5 生图', icon: NovelAiQuill },
  { kind: 'review', label: '添加验收单', icon: ClipboardCheck },
  { kind: 'portal', label: '联动', icon: SquareArrowOutUpRight },
  { kind: 'group', label: '绘制分组', icon: Group },
] as const
const agentWanted = ref(true)
const showDuringEdit = ref(false)
const docks = useSidebarLayout((side) => (side === 'left' ? !!panel.value : agentWanted.value))
const agentOpen = computed(() => {
  if (!agentWanted.value || !composition.itemId || showDuringEdit.value) {
    return agentWanted.value
  }
  const leftWidth = panel.value ? docks.left.value : 0
  const available = docks.windowWidth.value - leftWidth - docks.right.value - 24
  return !composition.focusMode && available >= 900
})
watch(
  () => composition.itemId,
  () => {
    showDuringEdit.value = false
  },
)
function revealAgent() {
  agentWanted.value = true
  showDuringEdit.value = !!composition.itemId
}
const promptQuote = ref('')
provide(boardPromptQuote, promptQuote)
function quotePrompt(text: string) {
  revealAgent()
  promptQuote.value = text
}
const agentToggle = ref<HTMLButtonElement>()
async function expandAgent() {
  revealAgent()
  await nextTick()
  agentRef.value?.focusConversation()
}

async function collapseAgent() {
  agentWanted.value = false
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
const chat = computed(() =>
  boardChat(project.value?.id, props.boardId, project.value?.boards?.map(({ id }) => id) ?? []),
)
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

function switchPanel(next: Panel) {
  assetDestination.value = undefined
  panel.value = next
}

watch(panel, (next) => {
  if (next) {
    lastPanel.value = next
  }
})
watch(
  () => composition.inspectorFocus,
  (target) => {
    if (target && panel.value !== 'layers') switchPanel('layers')
  },
)
function togglePanel(next: Panel = panel.value ?? lastPanel.value): void {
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
      void execute(() =>
        layerComposition.value?.pageId === id &&
        panel.value === 'layers' &&
        project.value?.activePageId !== id
          ? { type: 'page.select', id }
          : undefined,
      )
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
  revealAgent()
  await nextTick()
  if (key === canvasKey.value) {
    agentRef.value?.addReferences(ids)
  }
}

async function reviewWithAi(id: string) {
  const key = canvasKey.value
  await quoteToAi([id])
  if (key === canvasKey.value && agentRef.value && !agentRef.value.isRunning)
    quotePrompt(
      '请看这张验收单关联的实际构图，对照前后页逐项验收，填写未审项。打回时写明格号、问题、改法和复核标准。证据不足保留未审，保留人工结论，仅更新验收单。',
    )
}
async function quoteTechnique(id: string) {
  const key = canvasKey.value
  revealAgent()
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
    if (target.linkedPortals) {
      await canvas.focusSequence([target.itemId, ...target.linkedPortals])
      return
    }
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
      await nextTick()
      if (board.value === canvas && project.value?.selectedId === target.layerId) {
        canvas.focusPageLayer(target.itemId, target.layerId)
      }
    }
  },
  { flush: 'post' },
)
const zoom = computed(() => board.value?.zoom)
defineExpose({
  fit,
  setZoom,
  switchPanel,
  togglePanel,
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
      class="left-dock"
      :class="{ 'is-open': !!panel }"
      :inert="!panel"
      :aria-hidden="!panel"
    >
      <WorkspaceLeftDock
        ref="dockContent"
        :panel="panel ?? lastPanel"
        :editing="layerComposition"
        :card-locked="items.find((i) => i.id === layerCompositionId)?.locked"
        :open="!!panel"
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
        <button
          v-for="tool in creationTools"
          :key="tool.kind"
          type="button"
          class="rail-button"
          :aria-label="tool.label"
          :data-tooltip="
            tool.kind === 'portal'
              ? project?.boards?.length
                ? '拖到画布上选择联动目标'
                : '创建另一张画布后可联动'
              : tool.label
          "
          :data-shortcut="tool.kind === 'group' ? 'Alt + 拖动' : undefined"
          :aria-pressed="armedTool === tool.kind"
          :disabled="state?.busy || (tool.kind === 'portal' && !project?.boards?.length)"
          @pointerdown="startElementDrag($event, tool.kind)"
          @click="
            tool.kind === 'portal' && !$event.detail
              ? board?.openPortal()
              : board?.beginPlacement(tool.kind)
          "
        >
          <component
            :is="tool.icon"
            :size="19"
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
      </nav>

      <InfiniteBoard
        :key="canvasKey"
        ref="board"
        :strip="chat.strip.value"
        :board-id="boardId"
        :workspace-name="name"
        :right-inset="agentOpen ? docks.right.value + 24 : 0"
        :layers-open="panel === 'layers'"
        @shuffle-strip="chat.shuffleStrip()"
        @asset-pointer="startAssetDrag"
        @select="selectItem"
        @select-many="selectedIds = $event"
        @quote-to-ai="quoteToAi"
        @review-ai="reviewWithAi"
        @quote-prompt="quotePrompt"
        @placement="armedTool = $event"
        @browse-assets="browseAssets"
        @editing-composition="updateEditingComposition"
        @toggle-layers="togglePanel('layers')"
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
          <Sparkles :size="16" /> 画布 AI
          <i
            v-if="agentRef?.isRunning"
            class="vfive-busy-dot"
            aria-hidden="true"
          /></button
      ></Transition>
    </div>
    <Transition name="agent-popup">
      <div
        v-show="agentOpen"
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
          aria-label="调整 AI 侧栏宽度"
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
          :chat="chat"
          :board-id="boardId"
          :selected-id="selectedId"
          :selected-ids="selectedIds"
          :open="agentOpen"
          @close="collapseAgent"
          @focus="focusElement"
        />
      </div>
    </Transition>
  </div>
</template>

<style scoped lang="less">
.workspace-shell {
  --workspace-edge: 12px;
  --workspace-line: var(--line);
  --workspace-radius: 11px;
  --rail-width: 46px;

  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background: var(--workspace);
}

.canvas-rail {
  position: absolute;
  z-index: 10;
  top: 50%;
  left: var(--workspace-edge);
  display: flex;
  width: var(--rail-width);
  flex-direction: column;
  gap: 4px;
  padding: 5px 4px;
  user-select: none;
  transform: translateY(-50%);
  background: var(--surface);
  border: 1px solid var(--workspace-line);
  border-radius: var(--workspace-radius);
  box-shadow: 0 6px 20px #0004;
}

@media (height <= 780px) {
  .canvas-rail {
    max-height: calc(100% - 136px);
    overflow-y: auto;
    scrollbar-width: none;
  }
}

.rail-button {
  position: relative;
  flex-shrink: 0;
  width: 36px;
  height: 35px;
  padding: 0;
  color: #dad8e0;
  touch-action: none;
  background: transparent;
  border-color: transparent;
  transition:
    var(--button-transition),
    scale var(--motion-fast) var(--ease-out);

  &:hover {
    background: var(--control-hover);
  }

  &[aria-pressed='true'] {
    color: var(--accent);
    background: var(--accent-soft);
    border-color: #f6a9bc42;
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
  transition: width 200ms var(--ease-out);
}

.agent-dock.is-open,
.left-dock.is-open {
  pointer-events: auto;
}

.agent-dock {
  position: absolute;
  z-index: 20;
  inset: 12px 12px 12px auto;
  width: var(--agent-width);
  height: auto;
  transform-origin: right bottom;
  transition: none;
  border-radius: 14px;
  outline: 1px solid var(--line);
  box-shadow:
    0 14px 36px -10px #0009,
    0 3px 12px -4px #0006;
}

.agent-popup-enter-active {
  animation: ai-drawer-open 300ms both;
}

.agent-popup-leave-active {
  transition:
    transform 160ms var(--ease-in),
    opacity 130ms var(--ease-in);
}

.agent-popup-leave-to {
  transform: scale(0.88, 0.84);
  opacity: 0;
}

@keyframes ai-drawer-open {
  0% {
    opacity: 0;
    transform: scale(0.78, 0.72);
    animation-timing-function: var(--ease-out);
  }

  74% {
    opacity: 1;
    transform: scale(1.008, 1.004);
    animation-timing-function: ease-in-out;
  }

  100% {
    opacity: 1;
    transform: none;
  }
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

  .agent-popup-enter-active {
    animation: none;
  }

  .agent-popup-leave-active {
    transition: opacity 120ms linear;
  }

  .agent-popup-leave-to {
    transform: none;
  }

  .rail-button:active {
    scale: none;
  }
}
</style>
