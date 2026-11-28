<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onBeforeUnmount,
  ref,
  watch,
  type ComponentPublicInstance,
} from 'vue'
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-vue-next'
import { execute, state } from '../editor'
import { contextMenu } from '../context-menu'
import BoardCard from '../board/BoardCard.vue'
import BoardFloatingToolbar from '../board/BoardFloatingToolbar.vue'
import BoardPlacementPreview from '../board/BoardPlacementPreview.vue'
import CanvasElementNavigator from './CanvasElementNavigator.vue'
import {
  useBoardItems,
  captionHeight,
  type CanvasItem,
  type PlacementKind,
  type Placement,
  type Point,
} from '../board/board-items'
import { boxStyle, enclosingBox, type BoardBox } from '../board/geometry'
import { useBoardCamera } from '../board/use-board-camera'
import { useBoardLayout } from '../board/use-board-layout'
import { useBoardGestures, inputTarget } from '../board/use-board-gestures'
import { useBoardCommands } from '../board/use-board-commands'
import { useBoardExport } from '../board/use-board-export'
import { useBoardSelection } from '../board/use-board-selection'
import { useBoardMenus } from '../board/use-board-menus'
const props = defineProps<{
  boardId?: string
  workspaceName?: string
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  select: [elementId: string | undefined]
  selectMany: [elementIds: string[]]
  quoteToAi: [elementIds: string[]]
  placement: [kind: PlacementKind | undefined]
  browseAssets: [point: Point]
  editingComposition: [composition: { itemId: string; pageId: string; title: string } | undefined]
  toggleLayers: []
}>()

const stage = ref<HTMLElement>()
const compositionToolbar = ref<HTMLElement>()
const nodesReady = ref(false)
const flashId = ref<string>()
let flashTimer: ReturnType<typeof setTimeout> | undefined
const compositionId = ref<string>()
const pendingCompositionId = ref<string>()
const placement = ref<Placement>()
const placementGhost = ref<Placement & { clientX: number; clientY: number }>()

const model = useBoardItems(props.boardId)
const { items, project, itemTitle, itemMeta, itemCrop, elementList, pageById, assetById } = model
const selection = useBoardSelection(items, stage)
const {
  selected,
  selectedId,
  selectedIds,
  selectedItems,
  selectedSet,
  selectElement,
  setSelection,
} = selection
const layout = useBoardLayout(model)
const { displayBounds } = layout
const camera = useBoardCamera(stage, props.boardId, (): BoardBox[] =>
  items.value.map((item) => displayBounds(item)),
)
const {
  zoom,
  pan,
  gridStyle,
  stageSize,
  projectBounds,
  screenPoint,
  stopCameraMotion,
  fit,
  setZoom,
  shiftViewport,
} = camera
const { exporting, exportItem, exportArea } = useBoardExport(
  model,
  displayBounds,
  () => props.workspaceName,
)
const commands = useBoardCommands(model, selection, camera, displayBounds, openItem, beginText)
const {
  addAsset,
  addComposition,
  addText,
  importImages,
  placeElement,
  copyItems,
  duplicateItems,
  pasteItems,
  clipboardItems,
  hasClipboard,
  removeItems,
  removeItem,
  editImage,
} = commands
const gestures = useBoardGestures(stage, model, layout, camera, selection, placement, {
  openItem,
  placeElement,
  importImages,
  exportArea,
})
const {
  area,
  areaMode,
  areaBounds,
  drag,
  panning,
  panReady,
  dropDepth,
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
const { openStageMenu, openItemMenu } = useBoardMenus(model, selection, camera, commands, {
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
})
const cards = new Map<string, InstanceType<typeof BoardCard>>()
function registerCard(id: string, instance: Element | ComponentPublicInstance | null) {
  if (instance) {
    cards.set(id, instance as InstanceType<typeof BoardCard>)
  } else {
    cards.delete(id)
  }
}

function beginText(item: CanvasItem) {
  void nextTick(() => cards.get(item.id)?.startEditing('text'))
}

function beginRename(item: CanvasItem) {
  void cards.get(item.id)?.startEditing('title')
}

function focusItem(item: CanvasItem, maximumZoom = 1.35) {
  camera.focusBox(displayBounds(item), compositionId.value ? 66 : 0, maximumZoom, () =>
    flashItem(item.id),
  )
}

function onWheel(event: WheelEvent) {
  if (!drag.value && !area.value && !panning.value) {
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
    selectedIds.value.length !== 1 ||
    panReady.value ||
    compositionId.value ||
    areaMode.value ||
    area.value ||
    placement.value ||
    placementGhost.value ||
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
    if (compositionId.value !== id) {
      compositionId.value = undefined
    }
  },
  { immediate: true },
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

function flashItem(id: string): void {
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

function focusElement(id: string): void {
  const item = items.value.find((entry) => entry.id === id)
  if (item) {
    cancelArea()
    placement.value = undefined
    setSelection([item.id])
    focusItem(item)
  }
}

function placementPreview(
  clientX: number,
  clientY: number,
  kind?: PlacementKind,
  assetId?: string,
): void {
  if (kind) {
    if (!placementGhost.value) {
      stopCameraMotion()
    }
    placementGhost.value = { kind, assetId, clientX, clientY }
  } else {
    placementGhost.value = undefined
  }
}

async function dropPlacement(
  kind: PlacementKind,
  clientX: number,
  clientY: number,
  assetId?: string,
): Promise<void> {
  const element = document.elementFromPoint(clientX, clientY)
  const canvas = stage.value
  if (
    !canvas ||
    !element ||
    !canvas.contains(element) ||
    element.closest('.board-view-bar, .board-element-tools, .composition-controls') ||
    state.value?.busy
  ) {
    return
  }
  if (element.closest('.board-composition-editor')) {
    if (assetId && element.closest('.composition-artwork')) {
      await cards.get(compositionId.value ?? '')?.placeAsset(assetId)
    }
    return
  }
  cancelArea()
  stopCameraMotion()
  placement.value = undefined
  stopComposition()
  await placeElement(kind, screenPoint(clientX, clientY), assetId)
}

function beginPlacement(kind: PlacementKind, assetId?: string): void {
  if (state.value?.busy) {
    return
  }
  cancelArea()
  stopCameraMotion()
  stopComposition()
  setSelection([])
  placement.value = { kind, assetId }
  stage.value?.focus({ preventScroll: true })
}

async function openItem(item: CanvasItem, focus = true): Promise<void> {
  if (areaMode.value || state.value?.busy) {
    return
  }
  selectElement(item.id)
  if (item.kind === 'page') {
    if (pendingCompositionId.value === item.id || compositionId.value === item.id) {
      return
    }
    pendingCompositionId.value = item.id
    try {
      if (project.value?.activePageId !== item.pageId) {
        await execute({ type: 'page.select', id: item.pageId })
      }
      if (
        pendingCompositionId.value === item.id &&
        selected.value?.id === item.id &&
        project.value?.activePageId === item.pageId
      ) {
        compositionId.value = item.id
        if (focus) {
          await nextTick()
          if (compositionId.value === item.id) {
            focusItem(item)
          }
        }
      }
    } finally {
      if (pendingCompositionId.value === item.id) {
        pendingCompositionId.value = undefined
      }
    }
  } else if (item.kind === 'text') {
    beginText(item)
  } else {
    focusItem(item, 2)
  }
}

async function editComposition(id: string): Promise<void> {
  const item = items.value.find((entry) => entry.id === id)
  if (item?.kind === 'page') {
    await openItem(item)
  }
}

function stopComposition(): void {
  pendingCompositionId.value = undefined
  compositionId.value = undefined
  stage.value?.focus()
}

function onStageKey(event: KeyboardEvent): void {
  const target = event.target as Element
  if (
    event.defaultPrevented ||
    event.isComposing ||
    inputTarget(target) ||
    target.closest(
      '.board-view-bar, .board-element-tools, .composition-controls, .board-composition-editor',
    ) ||
    state.value?.busy
  ) {
    return
  }
  if (event.key === 'Escape') {
    if (drag.value || panning.value || area.value) {
      cancelStageInteraction()
      cancelArea()
    } else if (placement.value) {
      placement.value = undefined
    } else if (compositionId.value) {
      stopComposition()
    } else {
      cancelArea()
      setSelection([])
    }
    return
  }
  const item = selected.value
  if (compositionId.value || areaMode.value || placement.value || drag.value || panning.value) {
    return
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
    const key = event.key.toLowerCase()
    if (key === 'c' && clipboardItems().length) {
      event.preventDefault()
      copyItems()
    } else if (key === 'v' && hasClipboard()) {
      event.preventDefault()
      void pasteItems()
    } else if (key === 'd' && clipboardItems().length) {
      event.preventDefault()
      void duplicateItems()
    }
    return
  }
  if (!item) {
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    removeItems(selectedIds.value)
  } else if (event.key === '@' || event.key === '＠') {
    event.preventDefault()
    emit('quoteToAi', selectedIds.value)
  } else if (event.key === 'Enter' && selectedIds.value.length === 1) {
    event.preventDefault()
    void openItem(item, item.kind === 'image')
  } else if (event.key === 'F2' && selectedIds.value.length === 1) {
    event.preventDefault()
    void beginRename(item)
  }
}

async function exportSelected(): Promise<void> {
  const item = selected.value
  if (item) {
    await exportItem(item)
  }
}

function toggleArea(): void {
  if (exporting.value || state.value?.busy || !items.value.length) {
    return
  }
  areaMode.value = !areaMode.value
  if (areaMode.value) {
    placement.value = undefined
    compositionId.value = undefined
    stage.value?.focus()
  }
}

onMounted(() => {
  nodesReady.value = true
})
onBeforeUnmount(() => clearTimeout(flashTimer))
defineExpose({
  shiftViewport,
  addAsset,
  addComposition,
  addText,
  beginPlacement,
  dropPlacement,
  editComposition,
  stopComposition,
  exportSelected,
  fit,
  focusElement,
  importImages,
  placementPreview,
  selectElement,
  setZoom,
  toggleArea,
})
</script>

<template>
  <section
    class="board-workspace"
    :aria-label="workspaceName || '画布'"
  >
    <div
      ref="stage"
      class="board-stage"
      :class="{
        'is-panning': panning,
        'is-pan-ready': panReady,
        'is-selecting': areaMode || area || placement,
      }"
      :style="{
        ...gridStyle,
        '--board-tool-scale': 1 / zoom,
      }"
      tabindex="0"
      @wheel.prevent="onWheel"
      @pointerdown.capture="onStageDown"
      @pointermove="onStageMove"
      @pointerup="onStageUp"
      @pointercancel="onStageCancel"
      @lostpointercapture="onStageCancel"
      @keydown="onStageKey"
      @auxclick.middle.prevent
      @dragenter.prevent="onDragEnter"
      @dragover.prevent="onDragOver"
      @dragleave="onDragLeave"
      @drop.prevent="onDrop"
      @contextmenu="openStageMenu"
    >
      <div
        class="board-camera"
        :style="{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }"
      >
        <TransitionGroup
          name="board-node"
          :css="nodesReady"
        >
          <BoardCard
            v-for="item in items"
            :key="item.id"
            :ref="(instance) => registerCard(item.id, instance)"
            :item="item"
            :board-id="boardId"
            :bounds="displayBounds(item)"
            :title="itemTitle(item)"
            :meta="itemMeta(item)"
            :crop="itemCrop(item)"
            :page="item.kind === 'page' ? pageById(item.pageId) : undefined"
            :asset="item.kind === 'image' ? assetById(item.assetId) : undefined"
            :selected="selectedSet.has(item.id)"
            :editing="item.id === compositionId"
            :flashing="item.id === flashId"
            :zoom="zoom"
            :composition-toolbar="compositionToolbar"
            :layers-open="layersOpen"
            :resizable="!areaMode && !placement"
            :resizing="drag?.item.id === item.id && drag.mode === 'resize'"
            @capture="(event, mode) => captureItem(event, item, mode)"
            @select="selectElement(item.id)"
            @open="openItem(item, $event)"
            @menu="openItemMenu($event, item)"
            @close="stopComposition"
            @toggle-layers="emit('toggleLayers')"
          />
        </TransitionGroup>
        <div
          v-if="selectionBounds"
          class="board-selection-bounds"
          :style="boxStyle(selectionBounds)"
        >
          <span>已选 {{ selectedIds.length }} 项</span>
        </div>
        <svg
          v-if="guides.length"
          class="board-snap-guides"
          aria-hidden="true"
        >
          <line
            v-for="guide in guides"
            :key="guide.axis"
            :x1="guide.axis === 'x' ? guide.at : guide.from"
            :x2="guide.axis === 'x' ? guide.at : guide.to"
            :y1="guide.axis === 'y' ? guide.from : guide.at"
            :y2="guide.axis === 'y' ? guide.to : guide.at"
            vector-effect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div
        v-if="areaBounds"
        :class="area?.extend ? 'board-marquee' : 'board-export-area'"
        :style="boxStyle(projectBounds(areaBounds))"
        aria-hidden="true"
      />

      <div class="board-overlay-layer">
        <Transition name="board-tools">
          <BoardFloatingToolbar
            v-if="toolItem"
            :key="toolItem.id"
            :item="toolItem"
            :title="itemTitle(toolItem)"
            :anchor="projectBounds(displayBounds(toolItem))"
            :view="stageSize"
            :zoom="zoom"
            :exporting="exporting"
            :busy="state?.busy"
            @primary="toolItem.kind === 'image' ? editImage(toolItem) : openItem(toolItem, false)"
            @rename="beginRename(toolItem)"
            @duplicate="duplicateItems([toolItem])"
            @export="exportItem(toolItem)"
            @quote="emit('quoteToAi', [toolItem.id])"
            @remove="removeItem(toolItem)"
          />
        </Transition>
      </div>

      <Transition name="board-drop">
        <div
          v-if="dropDepth && !state?.busy"
          class="board-drop-zone"
        >
          <span role="status">松开以导入到画布</span>
        </div>
      </Transition>

      <div
        ref="compositionToolbar"
        class="board-composition-toolbar"
      />
      <div
        class="board-view-bar"
        @wheel.stop
      >
        <CanvasElementNavigator
          :elements="elementList"
          :selected-id="selectedId"
          @select="focusElement"
        />
        <span
          v-if="areaMode"
          class="board-area-hint"
          >拖出导出范围</span
        >
        <span
          v-else-if="placement"
          class="board-area-hint"
          role="status"
          >点击画布放置 · Esc 取消</span
        >
        <button
          type="button"
          class="icon-button"
          aria-label="缩小画布"
          title="缩小画布"
          @click="setZoom(zoom / 1.2)"
        >
          <ZoomOut :size="16" />
        </button>
        <button
          type="button"
          class="board-zoom-reset"
          title="恢复 100% 缩放"
          @click="setZoom(1, undefined, true)"
        >
          {{ Math.round(zoom * 100) }}%
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="放大画布"
          title="放大画布"
          @click="setZoom(zoom * 1.2)"
        >
          <ZoomIn :size="16" />
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="适合窗口"
          title="适合窗口"
          @click="fit()"
        >
          <Maximize2 :size="15" />
        </button>
        <span
          class="board-bar-divider"
          aria-hidden="true"
        />
        <span class="board-view-count">
          <template v-if="selectedIds.length > 1">已选 {{ selectedIds.length }} / </template
          >{{ items.length }} 项
        </span>
      </div>
    </div>
    <BoardPlacementPreview
      :ghost="placementGhost"
      :zoom="zoom"
      :asset="placementGhost?.assetId ? assetById(placementGhost.assetId) : undefined"
    />
  </section>
</template>
<style lang="less" src="../board/board-canvas.less"></style>
