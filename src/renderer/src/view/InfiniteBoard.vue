<template>
  <section
    class="view--infinite-board board-workspace content-section"
    :aria-label="workspaceName || '画布'"
  >
    <div
      ref="stage"
      class="board-stage"
      :class="{
        'is-focused': composition.focusMode,
        'is-wiring': isWiring,
        'is-panning': panning,
        'is-pan-ready': isPanReady,
        'is-marquee-mode': isSelectMode,
        'is-selecting': isAreaMode || area || placement,
      }"
      :style="{
        ...gridStyle,
        '--board-tool-scale': 1 / zoom,
        '--board-right-inset': (rightInset ?? 0) + 'px',
      }"
      tabindex="0"
      @wheel.prevent="handleWheel"
      @pointerdown.capture="onStageDown"
      @pointermove="onStageMove"
      @pointerup="onStageUp"
      @pointercancel="onStageCancel"
      @lostpointercapture="onStageCancel"
      @keydown="handleStageKey"
      @auxclick.middle.prevent
      @dragenter.prevent="onDragEnter"
      @dragover.prevent="onDragOver"
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
      @contextmenu.stop="openStageMenu"
    >
      <div
        class="board-camera"
        :class="{ 'is-camera-moving': panning || isCameraMoving }"
        :style="{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }"
      >
        <BoardGroupFrame
          v-for="group in groupFrames"
          :key="group.id"
          :group="group"
          :selected="group.id === grouping.selectedId.value"
          :renaming="group.id === grouping.renaming.value"
          @edit="grouping.renaming.value = group.id"
          @title="grouping.rename"
          @ungroup="grouping.remove(group)"
          @contextmenu.stop.prevent="grouping.menu($event, group)"
        />
        <BoardWires
          ref="wires"
          :visible="isWiresVisible"
          :focus-enabled="isFocusEnabled"
          :model="model"
          :selected="selectedSet"
          :bounds="displayBounds"
          :world="screenPoint"
          :zoom="zoom"
          @continue-shot="commands.continueBlocking"
          @add-camera="(source, point) => commands.addCamera(point, source)"
          @dragging="isWiring = $event"
          @create="createFromSource"
        />
        <TransitionGroup
          name="board-node"
          :css="isNodesReady"
        >
          <BoardCard
            v-for="item in items"
            :key="item.id"
            :ref="(instance) => registerCard(item.id, instance)"
            :item="item"
            :board-id="boardId"
            :bounds="displayBounds(item)"
            :blocking-previews="blockingPreviews"
            :obstacle-tool="obstacleTool?.cardId === item.id ? obstacleTool : undefined"
            :class="{
              'is-drop-target': item.id === dropTargetId,
              'is-under-review':
                item.kind === 'page' &&
                selected?.kind === 'review' &&
                item.pageId === selected.review.pageId,
              ...wires?.targetClass(item),
            }"
            :title="itemTitle(item)"
            :meta="itemMeta(item)"
            :crop="itemCrop(item)"
            :page="item.kind === 'page' ? pageById(item.pageId) : undefined"
            :note-panel="
              item.kind === 'page' && item.pageId === noteTarget?.pageId
                ? noteTarget.panelId
                : undefined
            "
            :asset="item.kind === 'image' ? assetById(item.assetId) : undefined"
            :selected="selectedSet.has(item.id)"
            :editing="item.id === compositionId"
            :flashing="item.id === flashId"
            :zoom="zoom"
            :composition-toolbar="compositionToolbar"
            :layers-open="layersOpen"
            :resizable="!isAreaMode && !placement"
            @locate-note="locateNote(item)"
            @review-ai="emit('reviewAi', item.id)"
            @wire="(event, side) => wires?.start(event, item, side)"
            @preview-blocking="previewBlocking(item.id, $event)"
            @obstacle="selectObstacle(item.id, $event)"
            @choose-wire="(event, side) => wires?.choose(event, item, side)"
            @toggle-lock="commands.toggleLock(item)"
            @capture="(event, mode) => captureItem(event, item, mode)"
            @select="selectElement(item.id)"
            @open="openItem({ item, isFocusRequested: $event })"
            @menu="openItemMenu($event, item)"
            @focus-mode="toggleFocus"
            @frame="frameComposition({ isActual: $event })"
            @close="stopComposition"
            @toggle-layers="emit('toggleLayers')"
          />
        </TransitionGroup>
        <div
          v-if="selectionBounds"
          class="board-selection-bounds"
          :style="boxStyle(selectionBounds)"
          aria-hidden="true"
        />
        <svg
          v-if="guides.length"
          class="board-snap-guides vector-img"
          aria-hidden="true"
        >
          <line
            v-for="guide in guides"
            :key="guide.axis"
            v-bind="guideCoordinates(guide)"
            vector-effect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div
        v-if="areaBounds"
        :class="{ 'board-marquee': area?.extend, 'board-export-area': !area?.extend }"
        :style="boxStyle(projectBounds(areaBounds))"
        aria-hidden="true"
      >
        <span
          v-if="area?.createGroup"
          class="group-preview-label item-text"
          >创建分组</span
        >
      </div>

      <div
        v-if="picker && !picker.itemId && portalAnchor"
        class="portal-placeholder"
        :style="{
          left: portalAnchor.x + 'px',
          top: portalAnchor.y + 'px',
          width: portalDraftSize.width + 'px',
          height: portalDraftSize.height + 'px',
          transform: 'scale(' + zoom + ')',
        }"
        aria-hidden="true"
      >
        <SquareArrowOutUpRight :size="17" />选择联动目标
      </div>
      <div class="board-overlay-layer">
        <Transition name="board-tools">
          <BoardFloatingToolbar
            v-if="toolItem"
            :key="selectionBounds ? 'multi-selection' : toolItem.id"
            :board-id="boardId"
            :item="toolItem"
            :obstacle-tool="obstacleTool?.cardId === toolItem.id ? obstacleTool : undefined"
            :choosing-portal="picker?.itemId === toolItem.id"
            :selection="selectionBounds ? selectedItems : undefined"
            :title="selectionBounds ? '多选' : itemTitle(toolItem)"
            :anchor="projectBounds(selectionBounds ?? displayBounds(toolItem))"
            :view="{ width: stageSize.width - (rightInset ?? 0), height: stageSize.height }"
            :zoom="zoom"
            :exporting="isExporting"
            :busy="state?.busy"
            @asset-pointer="(event, id, onStart) => emit('assetPointer', event, id, onStart)"
            @configure="configure(toolItem, $event)"
            @generate="generate(toolItem)"
            @from-gpt="commands.addGpt(undefined, toolItem)"
            @from-image="addV5(undefined, toolItem)"
            @extract="extract(toolItem, $event)"
            @upload="commands.fillImage(toolItem.id)"
            @browse="emit('browseAssets', [toolItem.x, toolItem.y], toolItem.id)"
            @primary="openPrimary(toolItem)"
            @draw-obstacle="toggleObstacleTool(toolItem.id)"
            @continue-shot="commands.continueBlocking(toolItem)"
            @add-camera="commands.addCamera(undefined, toolItem)"
            @choose-version="chooseVersion(toolItem)"
            @retarget="
              openPortal({ point: undefined, item: toolItem, initial: undefined, trigger: $event })
            "
            @rename="beginRename(toolItem)"
            @duplicate="duplicateItems([toolItem])"
            @note="commands.addNote(toolItem)"
            @review="commands.addReview(toolItem)"
            @export="exportItem({ item: toolItem })"
            @toggle-lock="commands.toggleLock(toolItem)"
            @remove="deleteSelection"
            @arrange="commands.arrange"
            @group="grouping.create()"
            @lock-many="commands.setLocked({ isLocked: $event })"
            @quote="emit('quoteToAi', selectedIds)"
          />
        </Transition>
      </div>

      <CanvasStart
        v-if="
          !items.length &&
          !groupFrames.length &&
          !placement &&
          !picker &&
          !dropDepth &&
          !isAreaMode &&
          !area
        "
        :strip="strip"
        @shuffle="emit('shuffleStrip')"
        @create="addComposition()"
        @import="importImages()"
      />
      <Transition name="board-drop">
        <div
          v-if="dropDepth && !dropTargetId && !state?.busy"
          class="board-drop-zone"
        >
          <span
            class="item-text"
            role="status"
            >松开以导入到画布</span
          >
        </div>
      </Transition>

      <div
        ref="compositionToolbar"
        class="board-composition-toolbar"
      />
      <CanvasMinimap
        v-if="isMinimapVisible && minimapElements.length && viewport && !isAreaMode && !placement"
        :view="viewport"
        :elements="minimapElements"
        :selected="minimapSelection"
        :edges="wires?.minimapEdges ?? ''"
        @navigate="navigateMap"
        @zoom="setZoom(viewZoom * $event)"
      />
      <BoardViewBar
        v-model:select-mode="isSelectMode"
        v-model:minimap-visible="isMinimapVisible"
        v-model:focus-enabled="isFocusEnabled"
        v-model:wires-visible="isWiresVisible"
        :zoom="viewZoom"
        :offscreen="isContentOffscreen"
        :empty="!minimapElements.length"
        :hint="placementHint"
        @fit="fit()"
        @zoom="setZoom"
        @focus-stage="focusStage"
      />
    </div>
    <PortalPicker
      v-if="picker && portalAnchor && stage"
      :key="picker.itemId ?? 'new'"
      :board-id="boardId"
      :initial="picker.initial"
      :editing="!!picker.itemId"
      :stage="stage"
      :anchor="portalAnchor"
      :trigger="picker.trigger"
      :view="{ width: stageSize.width - (rightInset ?? 0), height: stageSize.height }"
      @close="dismissPortal({ isRestoreRequested: $event })"
      @choose="(target, isMaterial) => choosePortal({ target, isMaterial })"
    />
    <CameraDialog
      v-if="blockingCard?.kind === 'camera'"
      :key="blockingCard.id"
      :board-id="boardId"
      :card="blockingCard"
      @close="closeBlocking"
    />
    <BlockingDialog
      v-if="blockingCard?.kind === 'blocking'"
      :key="blockingCard.id"
      :board-id="boardId"
      :card="blockingCard"
      :initial-slot="cards.get(blockingCard.id)?.activeActor"
      :initial-obstacle="obstacleTool?.cardId === blockingCard.id ? obstacleTool.id : undefined"
      @close="closeBlocking"
    />
    <GptImageConfigDialog
      v-if="configuring?.kind === 'gpt-image'"
      :key="configuring.id"
      :board-id="boardId"
      :card="configuring"
      @close="configuringId = undefined"
    />
    <NaiV5ConfigDialog
      v-if="configuring?.kind === 'nai-v5'"
      :key="configuring.id"
      :board-id="boardId"
      :card="configuring"
      :initial-tab="initialTab"
      @close="configuringId = undefined"
    />
    <Teleport to="body"
      ><div
        v-if="treeHover"
        class="view--infinite-board layer-drag-ghost card-tree-ghost"
        :style="{ left: treeHover.x + 14 + 'px', top: treeHover.y + 14 + 'px' }"
      >
        <img
          class="media-img"
          :width="thumbnailSize(treeHover.assetId)?.width"
          :height="thumbnailSize(treeHover.assetId)?.height"
          :src="assetUrl(treeHover.assetId)"
          alt=""
        /><span class="item-text">{{ treeDropLabel }}</span>
      </div></Teleport
    >
    <BoardPlacementPreview
      :ghost="dropTargetId ? undefined : placementGhost"
      :zoom="zoom"
      :asset="placementGhost?.assetId ? assetById(placementGhost.assetId) : undefined"
    />
  </section>
</template>

<script lang="ts" setup>
/** 管理无限画布的视口、节点、编组和连线，协调编辑器与各类画布手势。 */
import { SquareArrowOutUpRight } from 'lucide-vue-next'
import {
  computed,
  nextTick,
  onMounted,
  onBeforeUnmount,
  provide,
  ref,
  shallowReactive,
  shallowRef,
  watch,
  type ComponentPublicInstance,
} from 'vue'

import { menuService, contextMenu } from '@/renderer/src/store/context-menu'
import {
  compositionService,
  composition,
  revealPaperArea,
} from '@/renderer/src/store/composition-context'
import '@/renderer/src/style/board-canvas.less'
import {
  thumbnailSize,
  editorSession,
  editorDialog,
  editorFeedback,
  assetUrl,
  state,
  selectedAnnotationId,
  commandService,
  annotationService,
} from '@/renderer/src/service/editor'
import { blankBookPage, pageCardSize } from '@/shared/book-spreads'
import { publicationPages } from '@/shared/model'
import { reviewProgress } from '@/shared/page-review'
import { boardSlot, initialSheet } from '@/shared/page-workspaces'
import { portalDraftSize } from '@/renderer/src/service/portal-options'
import { portalCardSize, resolvePortal, type PortalTarget } from '@/shared/board-portals'
import { workspaceService } from '@/renderer/src/store/workspace'
import { detailCrop } from '@/shared/reader-frames'
import { cardImageId, needsPanelDescription, type GenerationCard } from '@/shared/board'
import { useViewToggle } from '@/renderer/src/hook/use-view-toggle'
import { isGenerating, outputAsset, type V5ConfigTab } from '@/renderer/src/service/nai-v5'
import type { BlockingLayout } from '@/shared/scene-blocking'
import { moveObstacle, changeObstacle, removeObstacle } from '@/shared/scene-obstacles'
import type { Frame } from '@/renderer/src/service/starter-art'
import {
  useBoardItems,
  defaultGroupSize,
  type CanvasItem,
  type PlacementKind,
  type Placement,
  type Point,
} from '@/renderer/src/hook/board-items'
import {
  captionHeight,
  limitCoordinate,
  fitPageViewport,
  pagePixelScale,
  boxStyle,
  guideCoordinates,
  enclosingBox,
  intersects,
  type BoardBox,
} from '@/renderer/src/service/board-geometry'
import { useCardTreeDrop, treeHover } from '@/renderer/src/service/card-tree-drop'
import { useBoardCamera } from '@/renderer/src/hook/use-board-camera'
import { useBoardLayout } from '@/renderer/src/hook/use-board-layout'
import {
  useBoardGestures,
  emptyImageTarget,
  inputTarget,
} from '@/renderer/src/hook/use-board-gestures'
import { useBoardCommands } from '@/renderer/src/hook/use-board-commands'
import { useBoardExport } from '@/renderer/src/hook/use-board-export'
import { useBoardSelection } from '@/renderer/src/hook/use-board-selection'
import { useBoardMenus } from '@/renderer/src/hook/use-board-menus'

import PortalPicker from './PortalPicker.vue'
import BoardViewBar from './BoardViewBar.vue'
import CanvasMinimap from './CanvasMinimap.vue'
import BoardWires from './BoardWires.vue'
import BoardGroupFrame from './BoardGroupFrame.vue'
import BoardCard from './BoardCard.vue'
import BlockingDialog from './BlockingDialog.vue'
import CameraDialog from './CameraDialog.vue'
import BoardFloatingToolbar from './BoardFloatingToolbar.vue'
import BoardPlacementPreview from './BoardPlacementPreview.vue'
import BlockingMap from './BlockingMap.vue'
import NaiV5ConfigDialog from './NaiV5ConfigDialog.vue'
import GptImageConfigDialog from './GptImageConfigDialog.vue'
import CanvasStart from './CanvasStart.vue'

const props = defineProps<{
  strip: Frame[]
  boardId?: string
  workspaceName?: string
  rightInset?: number
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  shuffleStrip: []
  select: [elementId: string | undefined]
  assetPointer: [event: PointerEvent, id: string, onStart: () => void]
  selectMany: [elementIds: string[]]
  quoteToAi: [elementIds: string[]]
  quotePrompt: [text: string]
  reviewAi: [id: string]
  placement: [kind: PlacementKind | undefined]
  browseAssets: [point: Point, itemId?: string]
  editingComposition: [composition: { itemId: string; pageId: string; title: string } | undefined]
  toggleLayers: []
}>()

const wires = ref<InstanceType<typeof BoardWires>>()
const isMinimapVisible = useViewToggle({ name: 'minimapVisible', isInitial: true })
const isFocusEnabled = useViewToggle({ name: 'wireFocus', isInitial: true })
const isWiresVisible = ref(true)
const isWiring = ref(false)
const configuringId = ref<string>()
const blockingId = ref<string>()
const closeBlocking = () => {
  blockingId.value = undefined
  obstacleTool.value = undefined
}
const obstacleTool = ref<{ cardId: string; id?: number }>()
const toggleObstacleTool = (cardId: string) => {
  if (obstacleTool.value?.cardId === cardId && !obstacleTool.value.id) {
    obstacleTool.value = undefined
  } else {
    obstacleTool.value = { cardId }
  }
}
// 拖动时仅更新关联预览，避免写入历史、保存工程或改变已排队请求。
const blockingPreviews = shallowReactive(new Map<string, BlockingLayout>())
provide('storyboardPreviews', blockingPreviews)
const previewBlocking = (id: string, layout?: BlockingLayout) => {
  if (layout) {
    blockingPreviews.set(id, layout)
  } else {
    blockingPreviews.delete(id)
  }
}
const initialTab = ref<V5ConfigTab>('prompt')
const configure = (item: CanvasItem, tab: V5ConfigTab = 'prompt') => {
  if ('recipe' in item && !isGenerating(item)) {
    initialTab.value = tab
    configuringId.value = item.id
  }
}
const pendingJobs = new Set<string>()
const stage = ref<HTMLElement>()
const compositionToolbar = ref<HTMLElement>()
const isNodesReady = ref(false)
const flashId = ref<string>()
let flashTimer: ReturnType<typeof setTimeout> | undefined
const compositionId = ref<string>()
const pendingCompositionId = ref<string>()
const placement = ref<Placement>()
const placementGhost = ref<Placement & { clientX: number; clientY: number }>()

const model = useBoardItems(props.boardId)
const { items, project, itemTitle, itemMeta, itemCrop, pageById, assetById } = model
const blockingCard = computed(() => items.value.find((item) => item.id === blockingId.value))
const configuring = computed(() =>
  items.value.find(
    (item): item is GenerationCard => 'recipe' in item && item.id === configuringId.value,
  ),
)
const generate = async (item: CanvasItem) => {
  if (!('recipe' in item) || pendingJobs.has(item.id)) {
    return
  }
  if (item.kind === 'nai-v5' && !isGenerating(item) && needsPanelDescription(item.recipe)) {
    configure(item)
    return
  }
  pendingJobs.add(item.id)
  try {
    await commandService.run(async () => {
      if (isGenerating(item)) {
        editorSession.applyReply(
          item.kind === 'gpt-image'
            ? await window.chiyo.boardCancelGptImage(item.id)
            : await window.chiyo.boardCancelNaiV5(item.id),
        )
      } else if (
        !(await window.chiyo.aiSettingsGet())[
          item.kind === 'gpt-image' ? 'hasGptImageApiKey' : 'hasNaiToken'
        ]
      ) {
        editorDialog.openSettings(item.kind === 'gpt-image' ? 'gpt' : 'nai')
      } else {
        editorSession.applyReply(
          item.kind === 'gpt-image'
            ? await window.chiyo.boardRunGptImage(item.id)
            : await window.chiyo.boardRunNaiV5(item.id),
        )
      }
    })
  } finally {
    pendingJobs.delete(item.id)
  }
}
const extract = (item: CanvasItem, id = outputAsset(item)) => {
  if (id) {
    return addAsset(id, [item.x + displayBounds(item).width + 48, item.y])
  }
}
const selection = useBoardSelection(items, stage)
const { selected, selectedIds, selectedItems, selectedSet, selectElement, setSelection } = selection
const layout = useBoardLayout(model)
const { displayBounds } = layout
const noteTarget = computed(() =>
  selected.value?.kind === 'text' ? selected.value.note?.target : undefined,
)
const locateNote = (note: CanvasItem) => {
  let pageId: string | undefined
  if (note.kind === 'review') {
    pageId = note.review.pageId
  }
  if (note.kind === 'text') {
    pageId = note.note?.target?.pageId
  }
  if (!pageId) return
  const pageCard = items.value.find((i) => i.kind === 'page' && i.pageId === pageId)
  if (!pageCard) return
  selectElement(note.id)
  const page = displayBounds(pageCard)
  const bounds = enclosingBox([page, displayBounds(note)])
  if (
    !bounds ||
    bounds.width > page.width + note.width + 240 ||
    bounds.height > page.height * 1.5
  ) {
    focusItem(pageCard)
    return
  }
  framedPageId = undefined
  camera.focusBox({
    bounds,
    topInset: toolbarInset(),
    maximumZoom: 1.35,
    onFinish: () => flashItem(pageCard.id),
  })
}
const editingPaper = computed(() => {
  const item = items.value.find((entry) => entry.id === compositionId.value)
  if (item?.kind !== 'page') return
  const paper = pageById(item.pageId)
  if (!paper) return
  const bounds = displayBounds(item)
  return { id: item.id, page: paper, bounds, scale: pagePixelScale(bounds, paper) }
})
const itemBoxes = computed(() => [
  ...(model.board.value?.groups ?? []),
  ...items.value.map((item) => displayBounds(item)),
])
const camera = useBoardCamera({
  stage,
  boardId: props.boardId,
  getBoxes: (): BoardBox[] => [...itemBoxes.value, ...(wires.value?.detours() ?? [])],
  rightInset: () => props.rightInset ?? 0,
  pixelScale: () => editingPaper.value?.scale ?? 1,
  initialBoxes: () => {
    // 首次打开时同时显示待处理备注和底稿。已保存的视口与主动适配全部命令优先。
    for (const item of items.value) {
      if (item.kind !== 'text' || !item.note?.target || item.note.done) {
        continue
      }
      const { pageId } = item.note.target
      const page = items.value.find((entry) => entry.kind === 'page' && entry.pageId === pageId)
      if (!page) {
        continue
      }
      return [displayBounds(page), displayBounds(item)]
    }
    const sheets = items.value.filter((item) => item.kind === 'review' && item.review.pageId)
    for (const status of ['reject', 'pending']) {
      for (const sheet of sheets) {
        if (sheet.kind !== 'review' || reviewProgress(sheet.review).status !== status) {
          continue
        }
        const page = items.value.find((i) => i.kind === 'page' && i.pageId === sheet.review.pageId)
        if (page) return [displayBounds(page), displayBounds(sheet)]
      }
    }
  },
})
const { zoom, pan, gridStyle, stageSize, projectBounds, screenPoint, stopCameraMotion, viewport } =
  camera
const viewZoom = computed(() => zoom.value * (editingPaper.value?.scale ?? 1))
const isCameraMoving = ref(false)
let cameraIdleTimer: ReturnType<typeof setTimeout> | undefined
watch([zoom, () => pan.value.x, () => pan.value.y], () => {
  isCameraMoving.value = true
  clearTimeout(cameraIdleTimer)
  cameraIdleTimer = setTimeout(() => {
    isCameraMoving.value = false
  }, 100)
})
const {
  exporting: isExporting,
  exportItem,
  exportArea,
} = useBoardExport({
  model,
  displayBounds,
  workspaceName: () => props.workspaceName,
  blockingMap: BlockingMap,
})

const dismissPortal = ({ isRestoreRequested = false }: { isRestoreRequested?: boolean } = {}) => {
  const trigger = picker.value?.trigger
  picker.value = undefined
  if (isRestoreRequested) {
    ;(trigger?.isConnected ? trigger : stage.value)?.focus({ preventScroll: true })
  }
}

const openPortal = ({
  point,
  item,
  initial,
  trigger,
}: { point?: Point; item?: CanvasItem; initial?: PortalTarget; trigger?: HTMLElement } = {}) => {
  if (trigger && picker.value?.trigger === trigger)
    return dismissPortal({ isRestoreRequested: true })
  const rect = stage.value?.getBoundingClientRect()
  if (!rect || state.value?.busy || item?.locked) return
  if (!item) {
    if (!project.value?.boards?.length) return
    cancelArea()
    stopCameraMotion()
    stopComposition()
    grouping.selectedId.value = undefined
    placement.value = undefined
  }
  const view = camera.visibleSize()
  const x = view ? view.left + view.width / 2 : rect.width / 2
  const at =
    point ??
    screenPoint(
      rect.left + x - (portalDraftSize.width * zoom.value) / 2,
      rect.top + rect.height / 2 - (portalDraftSize.height * zoom.value) / 2,
    )
  picker.value = {
    point: at,
    itemId: item?.id,
    initial: item?.kind === 'portal' ? item.target : initial,
    trigger,
  }
}

const beginText = (item: CanvasItem) => {
  void nextTick(() => cards.get(item.id)?.startEditing('text'))
}

const toolbarInset = () => {
  return compositionId.value ? Math.max(66, (compositionToolbar.value?.offsetHeight ?? 0) + 24) : 0
}

const focusItem = (item: CanvasItem, maximumZoom = 1.35) => {
  framedPageId = undefined
  camera.focusBox({
    bounds: displayBounds(item),
    topInset: toolbarInset(),
    maximumZoom,
    onFinish: () => flashItem(item.id),
  })
}

const frameComposition = ({
  isActual = false,
  isAnimated = true,
}: { isActual?: boolean; isAnimated?: boolean } = {}) => {
  const paper = editingPaper.value
  const view = camera.visibleSize()
  if (!paper || !view) return
  const target = fitPageViewport({
    bounds: paper.bounds,
    view,
    toolbarBottom: toolbarInset(),
    controls: camera.controlBounds(),
    actualZoom: isActual ? 1 / paper.scale : undefined,
  })
  if (!target) return
  framedPageId = isActual ? undefined : paper.id
  framedLayerId = undefined
  camera.applyCamera({ nextZoom: target.zoom, nextPan: target.pan, isAnimated: isAnimated })
}

const leaveFocus = ({
  isAnimated = true,
  isRestoreSelection = true,
}: { isAnimated?: boolean; isRestoreSelection?: boolean } = {}) => {
  const saved = savedFocus
  if (!saved) return
  savedFocus = undefined
  compositionService.leaveFocusMode()
  compositionService.changeGuides({ isVisible: saved.guides })
  framedPageId = saved.framed
  framedLayerId = saved.detail
  camera.applyCamera({ nextZoom: saved.zoom, nextPan: saved.pan, isAnimated: isAnimated })
  if (isRestoreSelection && project.value?.activePageId === saved.pageId) {
    setSelection(saved.ids.filter((id) => items.value.some((item) => item.id === id)))
    const layerId = pageById(saved.pageId)?.layers.some((layer) => layer.id === saved.layerId)
      ? saved.layerId
      : null
    if (project.value.selectedId !== layerId) {
      void commandService.execute({ type: 'selection.set', id: layerId })
    }
    annotationService.selectAnnotation(saved.annotationId)
  }
}

const toggleFocus = () => {
  if (savedFocus) {
    leaveFocus()
    return
  }
  if (!composition.pageId || !project.value) return
  savedFocus = {
    zoom: zoom.value,
    pan: { ...pan.value },
    ids: [...selectedIds.value],
    pageId: composition.pageId,
    layerId: project.value.selectedId,
    annotationId: selectedAnnotationId.value,
    framed: framedPageId,
    detail: framedLayerId,
    guides: composition.showGuides,
  }
  compositionService.enterFocusMode()
  compositionService.changeGuides({ isVisible: true })
  frameComposition()
}

const flashItem = (id: string): void => {
  clearTimeout(flashTimer)
  flashId.value = undefined
  void nextTick(() => {
    if (!stage.value) {
      return
    }
    flashId.value = id
    flashTimer = setTimeout(() => {
      flashId.value = undefined
    }, 900)
  })
}

const openItem = async ({
  item,
  isFocusRequested = true,
}: {
  item: CanvasItem
  isFocusRequested?: boolean
}): Promise<void> => {
  if (item.kind === 'portal') {
    if (!project.value || state.value?.busy || isAreaMode.value) return
    if (!resolvePortal(project.value, item.target)) {
      openPortal({ point: undefined, item })
    } else if (item.target.itemId) {
      workspaceService.locateAnnotationCard(item.target.itemId)
    } else {
      workspaceService.openBoardTab(item.target.boardId)
    }
    return
  }
  if (item.locked || isAreaMode.value || state.value?.busy) {
    return
  }
  // 切换卡片时，旧画页可能在选页请求完成前卸载，需要保留进入首张画页之前的视口。
  const returnView = boardView
  const isFocused = composition.focusMode
  const isGuides = composition.showGuides
  selectElement(item.id)
  if (item.kind === 'page') {
    if (pendingCompositionId.value === item.id || compositionId.value === item.id) {
      return
    }
    pendingCompositionId.value = item.id
    try {
      if (project.value?.activePageId !== item.pageId) {
        await commandService.execute(() =>
          project.value?.activePageId !== item.pageId && selected.value?.id === item.id
            ? { type: 'page.select', id: item.pageId }
            : undefined,
        )
      }
      if (
        pendingCompositionId.value === item.id &&
        selected.value?.id === item.id &&
        project.value?.activePageId === item.pageId
      ) {
        boardView ??= returnView ?? { zoom: zoom.value, pan: { ...pan.value } }
        compositionId.value = item.id
        if (returnView) {
          compositionService.changeGuides({ isVisible: isGuides })
        }
        if (isFocusRequested) {
          await nextTick()
          if (compositionId.value === item.id) {
            frameComposition({ isActual: false, isAnimated: !returnView })
            if (returnView && isFocused && !composition.focusMode) {
              toggleFocus()
            }
          }
        }
      }
    } finally {
      if (pendingCompositionId.value === item.id) {
        pendingCompositionId.value = undefined
      }
    }
  } else if ('recipe' in item) {
    configure(item)
  } else if (item.kind === 'blocking' || item.kind === 'camera') {
    blockingId.value = item.id
  } else if (item.kind === 'review') {
    locateNote(item)
  } else if (item.kind === 'text') {
    beginText(item)
  } else {
    if (item.assetId) {
      focusItem(item, 2)
    } else {
      await commands.fillImage(item.id)
    }
  }
}

const stopComposition = (): void => {
  const previous = boardView
  pendingCompositionId.value = undefined
  compositionId.value = undefined
  if (previous) {
    camera.applyCamera({ nextZoom: previous.zoom, nextPan: previous.pan, isAnimated: true })
  }
  stage.value?.focus({ preventScroll: true })
}

const commands = useBoardCommands({ model, selection, camera, displayBounds, openItem, beginText })
const {
  addV5,
  addAsset,
  addComposition,
  addText,
  importImages,
  placeElement: placeCard,
  copyItems,
  duplicateItems,
  pasteItems,
  hasClipboard,
  removeItems,
  editImage,
} = commands

const placeElement = async (
  kind: Exclude<PlacementKind, 'group'>,
  point: Point,
  assetId?: string,
) => {
  if (kind === 'portal') {
    openPortal({ point })
  } else {
    await placeCard(kind, point, assetId)
  }
}

const gestures = useBoardGestures({
  stage,
  model,
  layout,
  camera,
  selection,
  placement,
  actions: {
    openItem,
    placeElement,
    placePortal: (point, initial) => openPortal({ point, item: undefined, initial }),
    importImages,
    tree: useCardTreeDrop(
      model,
      () => !!props.layersOpen,
      async (item) => {
        await openItem({ item, isFocusRequested: false })
        if (compositionId.value === item.id) {
          compositionService.closeSettings()
          await nextTick()
          stage.value
            ?.querySelector<HTMLElement>('.board-composition-editor')
            ?.focus({ preventScroll: true })
        }
      },
    ),
    editingImage: (item) => !!compositionId.value && !!cardImageId(item),
    hoverImage: (x, y) => cards.get(compositionId.value ?? '')?.hoverAsset(x, y),
    placeImage: async (item, x, y) => {
      const assetId = cardImageId(item)
      if (
        !assetId ||
        !document.elementsFromPoint(x, y).some((e) => e.matches('.composition-artwork'))
      )
        return false
      return !!(await cards.get(compositionId.value ?? '')?.placeAsset({
        id: assetId,
        x,
        y,
        viewId: item.kind === 'image' ? item.viewId : undefined,
      }))
    },
    fillImage: commands.fillImage,
    exportArea,
  },
})
const {
  selectMode: isSelectMode,
  grouping,
  groupDrag,
  area,
  areaMode: isAreaMode,
  areaBounds,
  drag,
  panning,
  panReady: isPanReady,
  dropDepth,
  dropTargetId,
  guides,
  onStageDown,
  captureItem,
  onStageMove,
  onStageUp,
  onStageCancel,
  cancelStageInteraction,
  cancelArea,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
} = gestures
const groupFrames = computed(() => grouping.display({ isMoving: drag.value?.mode === 'move' }))
const addSpread = async (point: Point) => {
  const book = project.value
  const paper = book?.pages.find((page) => page.id === book.activePageId)
  if (!book || !paper || state.value?.busy) {
    return
  }
  const start = (publicationPages(book).at(-1)?.end ?? 0) + 1
  const page = blankBookPage({ paper, start, isSpread: true })
  const first = !props.boardId ? initialSheet(book) : undefined
  if (first) {
    page.id = first.id
  }
  const id = crypto.randomUUID()
  await commandService.execute(
    {
      type: 'page.add',
      page,
      ...(first
        ? { pageBoards: true, anchor: { side: 'use-blank' as const, id: first.id } }
        : { draftOf: boardSlot(book, model.board.value)?.id ?? 'standalone' }),
      boardPlacement: {
        boardId: props.boardId,
        id,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...pageCardSize(page),
        z: model.nextZ(),
      },
    },
    book.revision,
  )
  if (items.value.some((item) => item.id === id)) {
    selectElement(id)
  }
}

const openCompositionMenu = () => {
  const anchor = document.activeElement?.getBoundingClientRect()
  const bounds = stage.value?.getBoundingClientRect()
  if (!bounds) {
    return
  }
  const point = screenPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 3)
  menuService.openAt({
    x: anchor?.left ?? bounds.left,
    y: anchor?.bottom ?? bounds.top,
    items: [
      { label: '新建单页方案', run: () => addComposition() },
      { label: '新建分镜稿', run: () => commands.addStoryboard() },
      { label: '新建跨页方案', run: () => addSpread(point) },
    ],
  })
}

const picker = shallowRef<{
  point: Point
  itemId?: string
  initial?: PortalTarget
  trigger?: HTMLElement
}>()
const portalAnchor = computed(() => {
  const pending = picker.value
  if (!pending) return
  if (pending.itemId) {
    const item = items.value.find((i) => i.id === pending.itemId)
    if (!item || item.locked) return
    if (pending.trigger?.isConnected && stage.value) {
      const box = pending.trigger.getBoundingClientRect()
      const frame = stage.value.getBoundingClientRect()
      return {
        x: box.left - frame.left,
        y: box.top - frame.top,
        width: box.width,
        height: box.height,
      }
    }
    return projectBounds(displayBounds(item))
  }
  return projectBounds({ x: pending.point[0], y: pending.point[1], ...portalDraftSize })
})

watch(portalAnchor, (box) => {
  if (!box && picker.value) {
    dismissPortal()
  }
})

const choosePortal = async ({
  target,
  isMaterial,
}: {
  target: PortalTarget
  isMaterial: boolean
}) => {
  const pending = picker.value
  const book = project.value
  if (!pending || !book || state.value?.busy) return
  const resolved = resolvePortal(book, target)
  if (!resolved || target.boardId === props.boardId || (isMaterial && !resolved.asset)) {
    editorFeedback.reportError('来源已变更，请重新选择')
    return
  }
  dismissPortal()
  const { itemId, point } = pending
  if (isMaterial && resolved.asset) {
    await addAsset(resolved.asset.id, point, resolved.viewId)
    stage.value?.focus({ preventScroll: true })
    return
  }
  const id = itemId ?? crypto.randomUUID()
  const previous = itemId ? items.value.find((item) => item.id === itemId) : undefined
  const size = portalCardSize(resolved, previous?.width)
  const boardId = props.boardId
  let operationResult: Awaited<ReturnType<typeof commandService.execute>>
  if (itemId) {
    operationResult = await commandService.execute(
      { type: 'board.item.update', boardId, id, patch: { target, ...size } },
      book.revision,
    )
  } else {
    operationResult = await commandService.execute(
      {
        type: 'board.item.add',
        boardId,
        item: {
          id,
          kind: 'portal',
          target,
          x: limitCoordinate(point[0]),
          y: limitCoordinate(point[1]),
          ...size,
          z: model.nextZ(),
        },
      },
      book.revision,
    )
  }
  if (operationResult.success && stage.value) {
    selectElement(id)
    stage.value.focus({ preventScroll: true })
  }
}
const reusePortal = (item: CanvasItem) => {
  if (item.kind !== 'portal' || !project.value) return
  const target = resolvePortal(project.value, item.target)
  if (target?.asset) {
    void addAsset(target.asset.id, [item.x + displayBounds(item).width + 48, item.y], target.viewId)
  }
}
const chooseVersion = async (item: CanvasItem) => {
  if (item.kind !== 'page' || state.value?.busy) return
  const choice = workspaceService.getBoardVersionCommand(item.pageId, props.boardId)
  if (!choice) return
  const operationResult = await commandService.execute(choice.action, choice.revision)
  if (operationResult.success) {
    editorFeedback.notifyUndo(
      choice.action.type === 'page.assign' ? '已换为正稿，原版保留在画布上' : '已加入书稿',
    )
  }
}

const beginRename = (item: CanvasItem) => {
  void cards.get(item.id)?.startEditing('title')
}

const toggleArea = (): void => {
  if (isExporting.value || state.value?.busy || !items.value.length) {
    return
  }
  isAreaMode.value = !isAreaMode.value
  if (isAreaMode.value) {
    placement.value = undefined
    compositionId.value = undefined
    stage.value?.focus()
  }
}

const { openStageMenu, openItemMenu } = useBoardMenus({
  model,
  selection,
  camera,
  commands,
  actions: {
    portal: openPortal,
    chooseVersion,
    reusePortal,
    grouping,
    addSpread,
    generate,
    extract,
    prepareMenu() {
      placement.value = undefined
      stage.value?.focus({ preventScroll: true })
    },
    isEditing: (item) => item.id === compositionId.value,
    browseAssets: (point) => emit('browseAssets', point),
    quote: (ids) => emit('quoteToAi', ids),
    toggleArea,
    stopComposition,
    openItem,
    beginRename,
    exportItem,
  },
})
const cards = new Map<string, InstanceType<typeof BoardCard>>()
const deleteSelection = () => {
  const item = selected.value
  const tool = obstacleTool.value
  if (item?.kind === 'blocking' && tool?.cardId === item.id && selectedIds.value.length === 1) {
    if (tool.id && item.layout.obstacles?.some((o) => o.id === tool.id)) {
      void cards.get(item.id)?.updateBlocking(removeObstacle(item.layout, tool.id))
    }
    obstacleTool.value = undefined
    return
  }
  removeItems(selectedIds.value)
}
const registerCard = (id: string, instance: Element | ComponentPublicInstance | null) => {
  if (instance) {
    cards.set(id, instance as InstanceType<typeof BoardCard>)
  } else {
    cards.delete(id)
  }
}

// 侧栏变化时自动保持整页可见，直到作者主动调整视口。
let framedPageId: string | undefined
let framedLayerId: string | undefined
watch(
  () => project.value?.selectedId,
  (id) => {
    if (framedLayerId && framedLayerId !== id) {
      framedLayerId = undefined
      framedPageId = undefined
    }
  },
)
const fit = () => {
  if (editingPaper.value) {
    frameComposition()
    return
  }
  framedPageId = undefined
  camera.fit()
}
const setZoom = (value: number) => {
  framedPageId = undefined
  camera.setZoom({ value: value / (editingPaper.value?.scale ?? 1) })
}
const focusStage = () => {
  const editor = stage.value?.querySelector<HTMLElement>('.board-composition-editor')
  ;(editor ?? stage.value)?.focus({ preventScroll: true })
}
watch(panning, (active, previous) => {
  if (active) {
    framedPageId = undefined
  }
  if (previous && !active && compositionId.value && document.activeElement === stage.value) {
    focusStage()
  }
})

let boardView: { zoom: number; pan: { x: number; y: number } } | undefined
let savedFocus:
  | {
      zoom: number
      pan: { x: number; y: number }
      ids: string[]
      pageId: string
      layerId: string | null
      annotationId?: string
      framed?: string
      detail?: string
      guides: boolean
    }
  | undefined

const focusPageLayer = ({
  itemId,
  layerId,
  isInitial = true,
}: {
  itemId: string
  layerId: string
  isInitial?: boolean
}) => {
  const paper = editingPaper.value
  const view = camera.visibleSize()
  if (!paper || paper.id !== itemId || !view) return
  const layer = paper.page.layers.find((l) => l.id === layerId)
  const area = layer && detailCrop(paper.page, layer)
  if (!area || !layer) return
  const { bounds, scale, page } = paper
  const cx = bounds.x + bounds.width / 2 + (area.x + area.width / 2 - page.width / 2) * scale
  const cy = bounds.y + bounds.height / 2 + (area.y + area.height / 2 - page.height / 2) * scale
  const room = layer.kind === 'panel' ? 1.12 : 1.52
  // 定位小字时保留周围画面，让调整柄避开侧栏。
  const width = Math.max(view.width / 1.5, area.width * room) * scale
  const height = Math.max(view.height / 1.5, area.height * room) * scale
  const target = fitPageViewport({
    bounds: { x: cx - width / 2, y: cy - height / 2, width, height },
    view,
    toolbarBottom: toolbarInset(),
    controls: camera.controlBounds(),
  })
  if (!target) return
  framedPageId = paper.id
  framedLayerId = layerId
  camera.applyCamera({ nextZoom: target.zoom, nextPan: target.pan, isAnimated: true })
  if (isInitial) {
    focusStage()
  }
}
provide(revealPaperArea, (bounds) => {
  const view = camera.visibleSize()
  const origin = stage.value?.getBoundingClientRect()
  if (!origin || !view || !editingPaper.value || (framedPageId && !framedLayerId) || panning.value)
    return
  const left = bounds.left - origin.left
  const top = bounds.top - origin.top
  const safeTop = toolbarInset() + 12
  let bottom = view.height - 12
  for (const control of camera.controlBounds()) {
    if (left < control.right + 12 && left + bounds.width > control.left - 12) {
      bottom = Math.min(bottom, control.top - 12)
    }
  }
  const safeLeft = view.left + 12
  const right = view.left + view.width - 12
  if (
    left >= safeLeft &&
    left + bounds.width <= right &&
    top >= safeTop &&
    top + bounds.height <= bottom
  )
    return
  camera.applyCamera({
    nextZoom: zoom.value,
    nextPan: {
      x: pan.value.x + (safeLeft + right - bounds.width) / 2 - left,
      y: pan.value.y + (safeTop + bottom - bounds.height) / 2 - top,
    },
    isAnimated: true,
  })
})

// 浮动对话仅在主动适配或定位时占用预留区域。窗口大小和左侧栏变化会改变纸面的实际视口。
watch(
  [stageSize, isMinimapVisible, () => editingPaper.value?.scale],
  (_now, _previous, cleanup) => {
    if (!compositionId.value) return
    const timer = setTimeout(() => {
      if (!compositionId.value || drag.value || panning.value) return
      if (framedPageId !== compositionId.value) return
      if (framedLayerId) {
        focusPageLayer({ itemId: compositionId.value, layerId: framedLayerId, isInitial: false })
      } else {
        frameComposition()
      }
    }, 80)
    cleanup(() => clearTimeout(timer))
  },
)

const handleWheel = (event: WheelEvent) => {
  if (!drag.value && !groupDrag.value && !area.value && !panning.value) {
    framedPageId = undefined
    camera.onWheel(event)
  }
}
const selectionBounds = computed(() => {
  if (selectedItems.value.length < 2) {
    return undefined
  }
  const box = enclosingBox(selectedItems.value.map((item) => displayBounds(item)))
  return box && { ...box, y: box.y - captionHeight - 4, height: box.height + captionHeight + 8 }
})
const editingComposition = computed(() => {
  const item = items.value.find((entry) => entry.id === compositionId.value)
  return item?.kind === 'page'
    ? { itemId: item.id, pageId: item.pageId, title: itemTitle(item) }
    : undefined
})
const toolItem = computed(() => {
  if (
    isPanReady.value ||
    compositionId.value ||
    isAreaMode.value ||
    area.value ||
    placement.value ||
    placementGhost.value ||
    (picker.value && !picker.value.itemId) ||
    drag.value ||
    panning.value ||
    contextMenu.value
  ) {
    return undefined
  }
  return selected.value
})
watch(
  () => selected.value?.id,
  (id) => {
    emit('select', id)
    if (obstacleTool.value?.cardId !== id) {
      obstacleTool.value = undefined
    }
    if (compositionId.value !== id) {
      compositionId.value = undefined
    }
  },
  { immediate: true },
)
watch(
  compositionId,
  (id) => {
    leaveFocus({ isAnimated: true, isRestoreSelection: false })
    if (!id) {
      framedPageId = undefined
      framedLayerId = undefined
      boardView = undefined
      stopCameraMotion()
      if (zoom.value > 4 || zoom.value < 0.1) {
        camera.setZoom({ value: zoom.value })
      }
    }
    const item = items.value.find((entry) => entry.id === id)
    compositionService.openComposition(
      id ? (props.boardId ?? 'default') : undefined,
      id,
      item?.kind === 'page' ? item.pageId : undefined,
    )
  },
  { flush: 'sync' },
)
watch(
  () => (selected.value?.kind === 'blocking' ? selected.value.layout : undefined),
  (layout) => {
    // 撤销或外部编辑可能移除当前选中的矩形。
    const id = obstacleTool.value?.id
    if (id && !layout?.obstacles?.some((item) => item.id === id)) {
      obstacleTool.value = undefined
    }
  },
)
watch(
  () => selected.value?.locked,
  (locked, wasLocked) => {
    if (locked) {
      obstacleTool.value = undefined
    }
    if (locked) {
      stopComposition()
    } else if (wasLocked && selected.value?.kind === 'page' && selectedIds.value.length === 1) {
      void openItem({ item: selected.value, isFocusRequested: false })
    }
  },
)
watch(editingComposition, (composition) => emit('editingComposition', composition), {
  flush: 'sync',
})
watch(placement, (current) => emit('placement', current?.kind))
watch(
  selectedIds,
  (ids) => {
    emit('selectMany', ids)
    if (ids.length !== 1) {
      obstacleTool.value = undefined
      compositionId.value = undefined
    }
  },
  { immediate: true },
)
watch(
  () => project.value?.activePageId,
  (pageId) => {
    const item = selected.value
    if (compositionId.value && (item?.kind !== 'page' || item.pageId !== pageId)) {
      compositionId.value = undefined
    }
  },
)

const focusElement = (id: string): void => {
  const item = items.value.find((entry) => entry.id === id)
  if (item) {
    cancelArea()
    placement.value = undefined
    selectElement(item.id)
    if (item.kind === 'page' && !item.locked) {
      void editComposition(id)
      return
    }
    focusItem(item)
  }
}

const placementPreview = ({
  clientX,
  clientY,
  kind,
  assetId,
}: {
  clientX: number
  clientY: number
  kind?: PlacementKind
  assetId?: string
}): void => {
  const editor = cards.get(compositionId.value ?? '')
  if (assetId && document.elementFromPoint(clientX, clientY)?.closest('.composition-artwork')) {
    editor?.hoverAsset(clientX, clientY)
  } else {
    editor?.hoverAsset()
  }
  dropTargetId.value = assetId
    ? emptyImageTarget(document.elementFromPoint(clientX, clientY))
    : undefined
  if (kind) {
    if (!placementGhost.value) {
      stopCameraMotion()
    }
    placementGhost.value = { kind, assetId, clientX, clientY }
  } else {
    placementGhost.value = undefined
  }
}

const dropPlacement = async ({
  kind,
  clientX,
  clientY,
  assetId,
}: {
  kind: PlacementKind
  clientX: number
  clientY: number
  assetId?: string
}): Promise<void> => {
  const element = document.elementFromPoint(clientX, clientY)
  const canvas = stage.value
  if (
    !canvas ||
    !element ||
    !canvas.contains(element) ||
    element.closest('[data-canvas-control], .board-element-tools, .composition-controls') ||
    state.value?.busy
  ) {
    return
  }
  if (element.closest('.board-composition-editor')) {
    if (assetId && element.closest('.composition-artwork')) {
      await cards
        .get(compositionId.value ?? '')
        ?.placeAsset({ id: assetId, x: clientX, y: clientY })
    }
    return
  }
  cancelArea()
  stopCameraMotion()
  placement.value = undefined
  stopComposition()
  const target = emptyImageTarget(element)
  if (target && assetId) {
    await commands.fillFromAsset(target, assetId)
    return
  }
  const point = screenPoint(clientX, clientY)
  if (kind === 'group') {
    await grouping.create({ bounds: { x: point[0], y: point[1], ...defaultGroupSize } })
  } else {
    await placeElement(kind, point, assetId)
  }
}

const beginPlacement = (kind: PlacementKind, assetId?: string): void => {
  if (state.value?.busy) {
    return
  }
  const isToggleOff = placement.value?.kind === kind
  cancelArea()
  if (isToggleOff) {
    placement.value = undefined
    return
  }
  grouping.selectedId.value = undefined
  stopCameraMotion()
  stopComposition()
  setSelection([])
  placement.value = { kind, assetId }
  stage.value?.focus({ preventScroll: true })
}

const editComposition = async (id: string): Promise<void> => {
  const item = items.value.find((entry) => entry.id === id)
  if (item?.kind === 'page') {
    if (compositionId.value === id) {
      frameComposition()
    } else {
      await openItem({ item })
    }
  }
}

const minimapElements = computed(() => [
  ...groupFrames.value.map((group) => ({ ...group, kind: 'group' })),
  ...items.value.map((item) => ({ ...displayBounds(item), id: item.id, kind: item.kind })),
])
const minimapSelection = computed(() =>
  grouping.selected.value ? new Set([grouping.selected.value.id]) : selectedSet.value,
)
const isContentOffscreen = computed(() => {
  const view = viewport.value
  return (
    !!view && itemBoxes.value.length > 0 && !itemBoxes.value.some((box) => intersects(box, view))
  )
})

const navigateMap = (point: { x: number; y: number }) => {
  framedPageId = undefined
  camera.centerOn(point)
}

const selectAll = () => {
  if (compositionId.value || isAreaMode.value || placement.value || drag.value || panning.value) {
    return false
  }
  setSelection(items.value.map(({ id }) => id))
  stage.value?.focus({ preventScroll: true })
  return true
}
const arrowOffsets: Record<string, Point> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}
const handleStageKey = (event: KeyboardEvent): void => {
  const target = event.target as Element
  if (
    event.defaultPrevented ||
    event.isComposing ||
    inputTarget(target) ||
    target.closest(
      '[data-canvas-control], .composition-controls, .board-composition-editor, .wire-port, .wire-label',
    ) ||
    state.value?.busy
  ) {
    return
  }
  if (event.key === 'Escape') {
    if (obstacleTool.value) {
      obstacleTool.value = undefined
    } else if (drag.value || groupDrag.value || panning.value || area.value) {
      cancelStageInteraction()
      cancelArea()
    } else if (placement.value) {
      placement.value = undefined
    } else if (composition.focusMode) {
      leaveFocus()
    } else if (compositionId.value) {
      stopComposition()
    } else {
      cancelArea()
      grouping.selectedId.value = undefined
      setSelection([])
    }
    return
  }
  if (target.closest('.board-element-tools') && !arrowOffsets[event.key]) {
    return
  }
  const item = selected.value
  if (compositionId.value || isAreaMode.value || placement.value || drag.value || panning.value) {
    return
  }
  if (groupDrag.value || area.value) return
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'g') {
    event.preventDefault()
    if (event.shiftKey) {
      void grouping.remove()
    } else {
      void grouping.create()
    }
    return
  }
  if (grouping.selected.value) {
    if (event.key === 'F2') {
      grouping.renaming.value = grouping.selected.value.id
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      void grouping.remove()
    }
    return
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    const key = event.key.toLowerCase()
    if (key === 'c' && selectedIds.value.length) {
      event.preventDefault()
      copyItems()
    } else if (key === 'v' && hasClipboard()) {
      event.preventDefault()
      void pasteItems()
    } else if (key === 'd' && selectedIds.value.length) {
      event.preventDefault()
      void duplicateItems()
    }
    return
  }
  if (!item) {
    return
  }
  const offset = arrowOffsets[event.key]
  if (offset && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault()
    const step = event.shiftKey ? 10 : 1
    if (
      item.kind === 'blocking' &&
      selectedIds.value.length === 1 &&
      obstacleTool.value?.cardId === item.id
    ) {
      const obj = item.layout.obstacles?.find((o) => o.id === obstacleTool.value?.id)
      if (obj) {
        const next = moveObstacle(
          obj,
          obj.x + (offset[0] * step) / 100,
          obj.y + (offset[1] * step) / 100,
        )
        if (next.x !== obj.x || next.y !== obj.y) {
          void cards.get(item.id)?.updateBlocking(changeObstacle(item.layout, next))
        }
      }
      return
    }
    void commands.nudge(offset[0] * step, offset[1] * step)
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteSelection()
  } else if (event.key === 'Enter' && selectedIds.value.length === 1) {
    event.preventDefault()
    void openItem({ item })
  } else if (event.key === 'F2' && selectedIds.value.length === 1) {
    event.preventDefault()
    void beginRename(item)
  }
}

const exportSelected = async (): Promise<void> => {
  const item = selected.value
  if (item) {
    await exportItem({ item })
  }
}

onMounted(() => {
  isNodesReady.value = true
})
onBeforeUnmount(() => {
  clearTimeout(cameraIdleTimer)
  leaveFocus({ isAnimated: false, isRestoreSelection: false })
  if (boardView) {
    camera.applyCamera({ nextZoom: boardView.zoom, nextPan: boardView.pan, isAnimated: false })
  }
  compositionService.openComposition()
  clearTimeout(flashTimer)
})
const outlineMenu = (event: MouseEvent, id: string) => {
  const item = items.value.find((entry) => entry.id === id)
  if (item) {
    openItemMenu(event, item)
  }
}
defineExpose({
  zoom: viewZoom,
  leaveFocus,
  outlineMenu,
  toggleLock(id: string) {
    const item = items.value.find((entry) => entry.id === id)
    if (item) {
      void commands.toggleLock(item)
    }
  },
  fillFromAsset: commands.fillFromAsset,
  selectAll,
  createGptFromAsset: (id: string) => commands.addGpt(undefined, undefined, id),
  addStage: commands.addStage,
  createFromAsset: (id: string) => addV5(undefined, undefined, id),
  addAsset,
  openCompositionMenu,
  openPortal,
  addComposition,
  addText,
  beginPlacement,
  dropPlacement,
  editComposition,
  focusPageLayer,
  stopComposition,
  exportSelected,
  fit,
  focusElement,
  async focusSequence(ids: string[]) {
    cancelArea()
    placement.value = undefined
    stopComposition()
    setSelection([])
    grouping.selectedId.value = undefined
    await nextTick()
    const cards = items.value.filter((item) => ids.includes(item.id))
    if (!stage.value || cards.length !== 3) return
    framedPageId = undefined
    camera.fit({ isAnimated: true, boxes: cards.map((item) => displayBounds(item)) })
  },
  focusSpread(left: string, right: string) {
    const ids = [left, right]
    const bounds = enclosingBox(
      items.value.filter((item) => ids.includes(item.id)).map((item) => displayBounds(item)),
    )
    if (!bounds) return
    setSelection(ids)
    camera.focusBox({ bounds, topInset: 0, maximumZoom: 1.35 })
  },
  importImages,
  placementPreview,
  selectElement,
  setZoom,
  toggleArea,
})

const placementHint = computed(() => {
  if (isAreaMode.value) return '拖动框选导出范围 · Esc 取消'
  if (!placement.value) return
  if (placement.value.kind === 'group') return '拖动框选成组，或单击放置分组 · Esc 取消'
  if (placement.value.kind === 'portal') return '点击画布选择联动目标 · Esc 取消'
  return '点击画布放置 · Esc 取消'
})

const treeDropLabel = computed(() => {
  if (treeHover.value?.blocked) return '目标不可编辑'
  return treeHover.value?.placement === 'inside' ? '插入图层' : '插入此层序'
})

const createFromSource = (kind: 'nai-v5' | 'gpt-image', source: CanvasItem, point?: Point) => {
  if (kind === 'nai-v5') return addV5(point, source)
  return commands.addGpt(point, source)
}

const selectObstacle = (cardId: string, id?: number) => {
  obstacleTool.value = id ? { cardId, id } : undefined
}

const openPrimary = (item: CanvasItem) => {
  if (item.kind === 'image') return editImage(item)
  return openItem({ item })
}
</script>
