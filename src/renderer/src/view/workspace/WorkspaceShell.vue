<template>
  <div
    class="view--workspace-shell workspace-shell"
    :class="{ 'is-resizing': docks.isResizing.value, 'is-overlay': docks.isOverlay.value }"
    :style="{
      '--left-dock-width': docks.left.value + 'px',
      '--agent-width': docks.right.value + 'px',
      '--canvas-drawer-space': insetPx + 'px',
      '--dock-gap': docks.gutterPx + 'px',
    }"
    @click.capture="suppressDragClick"
  >
    <div
      ref="leftDock"
      class="left-dock"
      :class="{ 'is-open': !!panel }"
      :inert="!panel"
      :aria-hidden="!panel"
      @keydown.esc="handlePanelEscape"
    >
      <div class="left-dock-content">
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
          @finish="finishComposition"
          @create="board?.openCompositionMenu()"
          @generate="board?.createFromAsset($event)"
        />
      </div>
      <div
        v-if="panel && !docks.isOverlay.value"
        class="dock-resizer left-resizer"
        role="separator"
        tabindex="0"
        aria-label="调整左侧栏宽度"
        aria-orientation="vertical"
        :aria-valuenow="docks.left.value"
        :aria-valuemin="docks.minimum.left"
        :aria-valuemax="docks.maxWidth('left')"
        :aria-valuetext="docks.left.value + ' 像素'"
        data-tooltip="拖动调整宽度，双击复原"
        data-shortcut="← →"
        @pointerdown="docks.start($event, 'left')"
        @pointermove="docks.move"
        @pointerup="docks.end"
        @pointercancel="docks.cancel()"
        @lostpointercapture="docks.end"
        @dblclick="docks.reset('left')"
        @keydown="docks.key($event, 'left')"
      />
    </div>
    <button
      v-if="isCanvasCovered"
      type="button"
      class="overlay-dismiss"
      tabindex="-1"
      aria-label="收起侧栏并返回画布"
      @click="dismissOverlay"
    />
    <div
      class="canvas-surface"
      :inert="isCanvasCovered"
    >
      <nav
        class="canvas-rail"
        aria-label="画布工具"
        @keydown="
          navigateChoices({ event: $event, isVertical: true, isActivationRequested: false })
        "
      >
        <button
          v-for="tool in creationTools"
          :key="tool.kind"
          type="button"
          class="rail-button control-btn"
          :aria-label="tool.label"
          :data-tooltip="creationHint(tool)"
          :data-shortcut="tool.kind === 'group' ? 'Alt + 拖动' : undefined"
          :aria-pressed="armedTool === tool.kind"
          :disabled="state?.busy || (tool.kind === 'portal' && !project?.boards?.length)"
          @pointerdown="startElementDrag({ event: $event, kind: tool.kind })"
          @click="activateCreationTool(tool.kind, $event)"
        >
          <component
            :is="tool.icon"
            :size="19"
          />
        </button>
        <button
          type="button"
          class="rail-button control-btn"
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
        :right-inset="insetPx"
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
      <AnnotationQueueBar :style="{ right: insetPx + 'px' }" />
      <Transition name="dialog-popup"
        ><button
          v-if="!isAgentOpen"
          ref="agentToggle"
          type="button"
          class="canvas-agent-toggle control-btn"
          :aria-label="agentRef?.isRunning ? '展开画布 AI，生成中' : '展开画布 AI'"
          :aria-expanded="false"
          @click="expandAgent"
        >
          <Sparkles :size="16" /> <span class="agent-label">画布 AI</span>
          <i
            v-if="agentRef?.isRunning"
            class="vfive-busy-dot"
            aria-hidden="true"
          /></button
      ></Transition>
    </div>
    <Transition name="agent-popup">
      <div
        v-show="isAgentOpen"
        ref="agentDock"
        :class="{ 'is-open': isAgentOpen }"
        :inert="!isAgentOpen"
        :aria-hidden="!isAgentOpen"
        class="agent-dock"
      >
        <div
          v-if="isAgentOpen && !docks.isOverlay.value"
          class="dock-resizer right-resizer"
          role="separator"
          tabindex="0"
          aria-label="调整 AI 侧栏宽度"
          aria-orientation="vertical"
          :aria-valuenow="docks.right.value"
          :aria-valuemin="docks.minimum.right"
          :aria-valuemax="docks.maxWidth('right')"
          :aria-valuetext="docks.right.value + ' 像素'"
          data-tooltip="拖动调整宽度，双击复原"
          data-shortcut="← →"
          @pointerdown="docks.start($event, 'right')"
          @pointermove="docks.move"
          @pointerup="docks.end"
          @pointercancel="docks.cancel()"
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
          :open="isAgentOpen"
          @close="collapseAgent"
          @focus="focusElement"
        />
      </div>
    </Transition>
  </div>
</template>

<script lang="ts" setup>
/** 装配画布、侧栏与助手面板，协调焦点、视口、工具放置和跨区域操作。 */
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

import {
  workspaceService,
  compositionLocation,
  pendingTechnique,
} from '@/renderer/src/store/workspace'
import {
  compositionService,
  composition,
  openCompositionEditor,
} from '@/renderer/src/store/composition-context'
import GptBlossom from '@/renderer/src/component/GptBlossom.vue'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { useSidebarLayout } from '@/renderer/src/lib/sidebar-layout'
import {
  assetUrl,
  state,
  commandService,
  editorFeedback,
  annotationService,
} from '@/renderer/src/service/editor'
import { boardPromptQuote } from '@/renderer/src/hook/agent'
import { isGenerating, outputAsset, statusLabel } from '@/renderer/src/service/agent'
import {
  usePlacementDrag,
  useBoardItems,
  type PlacementKind,
  type EditingComposition,
} from '@/renderer/src/hook/board'
import { manuscriptPageRows } from '@/shared/model'
import { boardChat } from '@/renderer/src/store/board-chat'
import {
  WorkspaceLeftDock,
  type WorkspaceLeftDockPanel as Panel,
} from '@/renderer/src/view/workspace/WorkspaceLeftDock'
import AnnotationQueueBar from '@/renderer/src/view/review/AnnotationQueueBar.vue'
import InfiniteBoard from '@/renderer/src/view/board/InfiniteBoard.vue'
import WorkspaceAgent from '@/renderer/src/view/agent/WorkspaceAgent.vue'

const props = defineProps<{ boardId?: string; name: string }>()
const board = ref<InstanceType<typeof InfiniteBoard>>()
provide(openCompositionEditor, async (id) => {
  if (composition.itemId !== id) {
    await board.value?.editComposition(id)
  }
})
provide('board-create-gpt', (id: string) => board.value?.createGptFromAsset(id))
provide('board-create-stage', (id: string, sourceId?: string) =>
  board.value?.addStage(id, sourceId),
)
const agentRef = ref<InstanceType<typeof WorkspaceAgent>>()
const dockContent = ref<InstanceType<typeof WorkspaceLeftDock>>()
const inspectTechnique = async (id: string) => {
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
const isAgentRequested = ref(true)
const isVisibleDuringEdit = ref(false)
const docks = useSidebarLayout((side) => (side === 'left' ? !!panel.value : isAgentRequested.value))
const isOverlayRequested = ref(false)
const leftDock = ref<HTMLElement>()
const agentDock = ref<HTMLElement>()
watch(docks.isOverlay, (isOverlay) => {
  // 输入时缩小窗口依然保留对话焦点。普通缩放默认留出画布。
  isOverlayRequested.value = isOverlay && !!agentDock.value?.contains(document.activeElement)
  if (isOverlayRequested.value) {
    isVisibleDuringEdit.value = !!composition.itemId
  }
})
const isAgentOpen = computed(() => {
  if (docks.isOverlay.value && !isOverlayRequested.value) return false
  if (docks.isCompact.value && panel.value) return false
  if (!isAgentRequested.value || !composition.itemId || isVisibleDuringEdit.value) {
    return isAgentRequested.value
  }
  const leftWidth = panel.value ? docks.left.value : 0
  const available = docks.windowWidth.value - leftWidth - docks.right.value - 2 * docks.gutterPx
  return !composition.focusMode && available >= 900
})
const isCanvasCovered = computed(
  () => docks.isOverlay.value && (!!panel.value || isAgentOpen.value),
)
const insetPx = computed(() =>
  isAgentOpen.value && !docks.isOverlay.value ? docks.right.value + 2 * docks.gutterPx : 0,
)
watch(
  () => composition.itemId,
  () => {
    isVisibleDuringEdit.value = false
  },
)
const revealAgent = () => {
  if (docks.isCompact.value && panel.value) {
    closePanel()
  }
  isOverlayRequested.value = docks.isOverlay.value
  isAgentRequested.value = true
  isVisibleDuringEdit.value = !!composition.itemId
}
const promptQuote = ref('')
provide(boardPromptQuote, promptQuote)
const quotePrompt = (text: string) => {
  revealAgent()
  promptQuote.value = text
}
const agentToggle = ref<HTMLButtonElement>()
const expandAgent = async () => {
  revealAgent()
  await nextTick()
  agentRef.value?.focusConversation()
}

const collapseAgent = async () => {
  isOverlayRequested.value = false
  isAgentRequested.value = false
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

const switchPanel = (next: Panel) => {
  assetDestination.value = undefined
  panel.value = next
}

watch(panel, (next, previous) => {
  if (next) {
    isOverlayRequested.value = false
    lastPanel.value = next
    if (!previous && docks.isOverlay.value && !document.querySelector('dialog[open]')) {
      void nextTick(() => dockContent.value?.focusTab())
    }
    return
  }
  if (leftDock.value?.contains(document.activeElement)) {
    focusPanelToggle()
  }
})
watch(
  () => composition.inspectorFocus,
  (target) => {
    if (target && panel.value !== 'layers') {
      switchPanel('layers')
    }
  },
)
const togglePanel = (next: Panel = panel.value ?? lastPanel.value): void => {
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
const chooseComposition = (id: string) => {
  layerCompositionId.value = id
  localStorage.setItem(memoryKey.value, id)
}
const updateEditingComposition = (composition?: EditingComposition) => {
  if (composition) {
    chooseComposition(composition.itemId)
  }
}
const selectItem = (id?: string) => {
  compositionService.inspectPage()
  compositionService.closeSettings()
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
      void commandService.execute(() =>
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
const browseAssets = (point: [number, number], itemId?: string): void => {
  assetDestination.value = { point, itemId }
  panel.value = 'assets'
}

const closePanel = (): void => {
  assetDestination.value = undefined
  panel.value = undefined
}

const focusPanelToggle = () => {
  document
    .querySelector<HTMLButtonElement>('[aria-controls="workspace-panel"]')
    ?.focus({ preventScroll: true })
}
const dismissOverlay = () => {
  if (panel.value) {
    closePanel()
    focusPanelToggle()
    return
  }
  void collapseAgent()
}

const handlePanelEscape = (event: KeyboardEvent) => {
  if (
    !docks.isOverlay.value ||
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    document.querySelector('dialog[open]')
  )
    return
  event.preventDefault()
  event.stopPropagation()
  dismissOverlay()
}

const focusElement = (id: string): void => {
  board.value?.focusElement(id)
}

const quoteToAi = async (ids: string[]): Promise<void> => {
  const key = canvasKey.value
  revealAgent()
  await nextTick()
  if (key === canvasKey.value) {
    agentRef.value?.addReferences(ids)
  }
}

const reviewWithAi = async (id: string) => {
  const key = canvasKey.value
  await quoteToAi([id])
  if (key === canvasKey.value && agentRef.value && !agentRef.value.isRunning) {
    quotePrompt(
      '请看这张验收单关联的实际构图，对照前后页逐项验收，填写未审项。打回时写明格号、问题、改法和复核标准。证据不足保留未审，保留人工结论，仅更新验收单。',
    )
  }
}
const quoteTechnique = async (id: string) => {
  const key = canvasKey.value
  revealAgent()
  await nextTick()
  if (canvasKey.value === key) {
    agentRef.value?.addTechnique(id)
  }
}
watch(
  [agentRef, pendingTechnique],
  ([agent, reference]) => {
    if (agent && reference && reference.projectId === project.value?.id) {
      workspaceService.finishTechniqueRequest()
      void quoteTechnique(reference.id)
    }
  },
  { flush: 'post' },
)

const insertAsset = (assetId: string): void => {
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

const fit = (): void => {
  board.value?.fit()
}

const setZoom = (value: number): void => {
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
    workspaceService.finishLocationRequest()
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
    if (target.annotationId || target.layerId) {
      panel.value = 'layers'
    }
    await canvas.editComposition(target.itemId)
    if (target.openTechniques && board.value === canvas) {
      if (composition.itemId === target.itemId) {
        compositionService.requestTechniques()
      } else {
        editorFeedback.notify('请先解锁画布上的漫画页，再选择分镜技法')
      }
    }
    if (
      board.value === canvas &&
      target.annotationId &&
      pageById(project.value!.activePageId)?.annotations?.some((a) => a.id === target.annotationId)
    ) {
      annotationService.selectAnnotation(target.annotationId)
    } else if (
      board.value === canvas &&
      target.layerId &&
      pageById(project.value!.activePageId)?.layers.some((l) => l.id === target.layerId)
    ) {
      annotationService.selectAnnotation(undefined)
      await commandService.execute({ type: 'selection.set', id: target.layerId })
      await nextTick()
      if (board.value === canvas && project.value?.selectedId === target.layerId) {
        canvas.focusPageLayer({ itemId: target.itemId, layerId: target.layerId })
      }
    }
  },
  { flush: 'post' },
)
const zoom = computed(() => board.value?.zoom)
defineExpose({
  canvasSelection: () => ({
    selectedId: selectedId.value,
    selectedIds: [...selectedIds.value],
    editingItemId:
      composition.boardId === (props.boardId ?? 'default') ? composition.itemId : undefined,
  }),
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

const creationHint = (tool: (typeof creationTools)[number]) => {
  if (tool.kind !== 'portal') return tool.label
  return project.value?.boards?.length ? '拖到画布上选择联动目标' : '创建另一张画布后可联动'
}

const finishComposition = () => {
  if (composition.focusMode) return board.value?.leaveFocus()
  board.value?.stopComposition()
}

const activateCreationTool = (kind: (typeof creationTools)[number]['kind'], event: MouseEvent) => {
  // 键盘激活没有鼠标落点，联动工具直接打开目标选择器。
  if (kind === 'portal' && !event.detail) return board.value?.openPortal()
  board.value?.beginPlacement(kind)
}
</script>

<style lang="less" scoped>
:where(.view--workspace-shell) {
  &.workspace-shell {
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
    flex-direction: column;
    gap: 4px;
    width: var(--rail-width);
    padding: 5px 4px;
    border: 1px solid var(--workspace-line);
    border-radius: var(--workspace-radius);
    background: var(--surface);
    box-shadow: 0 6px 20px #0004;
    transform: translateY(-50%);
    user-select: none;
  }

  .rail-button {
    position: relative;
    flex-shrink: 0;
    width: 36px;
    height: 35px;
    padding: 0;
    border-color: transparent;
    background: transparent;
    color: #dad8e0;
    touch-action: none;
    transition:
      var(--button-transition),
      scale var(--motion-fast) var(--ease-out);

    &:hover {
      background: var(--control-hover);
    }

    &[aria-pressed='true'] {
      border-color: #f6a9bc42;
      background: var(--accent-soft);
      color: var(--accent);
    }
  }

  @media (height <= 725px) {
    .canvas-rail {
      top: 12px;
      bottom: 64px;
      gap: 2px;
      height: fit-content;
      max-height: calc(100% - 76px);
      margin-block: auto;
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      transform: none;
    }

    .rail-button {
      height: clamp(28px, calc((100vh - 196px) / 13), 35px);
      min-height: 28px;
    }
  }

  @media (height <= 550px) {
    .canvas-rail {
      width: calc(var(--rail-width) + 9px);
      padding-right: 0;
      scrollbar-gutter: stable;
    }
  }

  .rail-button:active {
    scale: 0.94;
  }

  .canvas-surface {
    position: relative;
    isolation: isolate;
    display: flex;
    flex: 1;
    min-width: min(360px, 100%);
    min-height: 0;
  }

  .agent-dock,
  .left-dock {
    position: relative;
    flex: none;
    width: 0;
    min-width: 0;
    height: 100%;
    overflow: clip;
    pointer-events: none;
    transition: width var(--motion-panel) var(--ease-out);
  }

  .agent-dock.is-open,
  .left-dock.is-open {
    pointer-events: auto;
  }

  .agent-dock {
    position: absolute;
    z-index: 20;
    inset: var(--dock-gap) var(--dock-gap) var(--dock-gap) auto;
    width: var(--agent-width);
    height: auto;
    border-radius: 14px;
    box-shadow:
      0 14px 36px -10px #0009,
      0 3px 12px -4px #0006;
    outline: 1px solid var(--line);
    transform-origin: right bottom;
    transition: none;
  }

  .agent-popup-enter-active {
    animation: workspace-shell-ai-drawer-open var(--motion-panel) var(--ease-out) both;
  }

  .agent-popup-leave-active {
    transition:
      transform 160ms var(--ease-in),
      opacity 130ms var(--ease-in);
  }

  .agent-popup-leave-to {
    opacity: 0;
    transform: translateX(8px) scale(0.99);
  }

  .agent-dock .canvas-agent {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 0;
    width: var(--agent-width);
  }

  .left-dock.is-open {
    width: var(--left-dock-width);
    overflow: visible;
  }

  // 只裁切收展动画中的内容，调宽区放在画布留白内，避免截获面板滚动条上的拖动。
  .left-dock-content {
    position: absolute;
    inset: 0;
    overflow: clip;
  }

  &.is-overlay .left-dock {
    position: absolute;
    z-index: 30;
    inset-block: 0;
    left: 0;
    box-shadow: var(--popover-shadow);
  }

  .overlay-dismiss {
    position: absolute;
    z-index: 15;
    inset: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: #0b0b1266;
    cursor: pointer;
  }

  .dock-resizer {
    position: absolute;
    z-index: 8;
    inset-block: 0;
    width: 10px;
    cursor: col-resize;
    touch-action: none;
  }

  .left-resizer {
    left: 100%;
    width: var(--workspace-edge);
  }

  .right-resizer {
    left: 0;
  }

  .dock-resizer::after {
    content: '';
    position: absolute;
    inset: 0 4px;
    background: var(--text-muted);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-standard);
  }

  .left-resizer::after {
    inset: 0 auto 0 0;
    width: 2px;
  }

  .dock-resizer:focus-visible::after,
  .dock-resizer:hover::after,
  .dock-resizer:active::after {
    opacity: 0.65;
  }

  &.is-resizing .left-dock,
  &.is-resizing .agent-dock {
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
    border-radius: var(--workspace-radius);
    background: var(--surface);
    box-shadow: 0 6px 18px #0004;
    color: #f1c8d7;
  }

  @media (width <= 430px) {
    .canvas-agent-toggle {
      width: 36px;
      padding: 0;
    }

    .agent-label {
      display: none;
    }

    .canvas-agent-toggle .vfive-busy-dot {
      position: absolute;
      top: 4px;
      right: 4px;
    }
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
}

@keyframes workspace-shell-ai-drawer-open {
  from {
    opacity: 0;
    transform: translateX(10px) scale(0.985);
  }
}
</style>
