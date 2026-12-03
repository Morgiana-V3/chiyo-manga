<script setup lang="ts">
import { blankBookPage, pageCardSize } from '../../../shared/book-spreads'
import { publicationPages } from '../../../shared/model'
import { cardImageId } from '../../../shared/board'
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
import BoardWires from '../board/BoardWires.vue'
import NaiV5ConfigModal from './NaiV5ConfigModal.vue'
import { isGenerating, outputAsset, type V5ConfigTab } from '../board/nai-v5'
import GptImageConfigModal from './GptImageConfigModal.vue'
import type { GenerationCard } from '../../../shared/board'
import {
  assetUrl,
  aiSettingsOpen,
  aiSettingsTab,
  run,
  execute,
  state,
  selectedAnnotationId,
  selectAnnotation,
} from '../editor'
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
import {
  limitCoordinate,
  boxStyle,
  guideCoordinates,
  enclosingBox,
  intersects,
  type BoardBox,
} from '../board/geometry'
import { composition, setComposition } from '../board/composition-context'
import { useCardTreeDrop, treeHover } from '../board/card-tree-drop'
import { useBoardCamera } from '../board/use-board-camera'
import { useBoardLayout } from '../board/use-board-layout'
import { useBoardGestures, emptyImageTarget, inputTarget } from '../board/use-board-gestures'
import { useBoardCommands } from '../board/use-board-commands'
import { useBoardExport } from '../board/use-board-export'
import { useBoardSelection } from '../board/use-board-selection'
import { useBoardMenus } from '../board/use-board-menus'
const props = defineProps<{
  boardId?: string
  workspaceName?: string
  rightInset?: number
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  select: [elementId: string | undefined]
  assetPointer: [event: PointerEvent, id: string, onStart: () => void]
  selectMany: [elementIds: string[]]
  quoteToAi: [elementIds: string[]]
  quotePrompt: [text: string]
  placement: [kind: PlacementKind | undefined]
  browseAssets: [point: Point, itemId?: string]
  editingComposition: [composition: { itemId: string; pageId: string; title: string } | undefined]
  toggleLayers: []
}>()

const wires = ref<InstanceType<typeof BoardWires>>()
const wiring = ref(false)
const configuringId = ref<string>()
const initialTab = ref<V5ConfigTab>('prompt')
function configure(item: CanvasItem, tab: V5ConfigTab = 'prompt') {
  if ('recipe' in item && !isGenerating(item)) {
    initialTab.value = tab
    configuringId.value = item.id
  }
}
const pendingJobs = new Set<string>()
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
const configuring = computed(() =>
  items.value.find(
    (item): item is GenerationCard => 'recipe' in item && item.id === configuringId.value,
  ),
)
async function generate(item: CanvasItem) {
  if (!('recipe' in item) || pendingJobs.has(item.id)) {
    return
  }
  pendingJobs.add(item.id)
  try {
    await run(async () => {
      if (isGenerating(item)) {
        state.value =
          item.kind === 'gpt-image'
            ? await window.chiyo.boardCancelGptImage(item.id)
            : await window.chiyo.boardCancelNaiV5(item.id)
      } else if (
        !(await window.chiyo.aiSettingsGet())[
          item.kind === 'gpt-image' ? 'hasGptImageApiKey' : 'hasNaiToken'
        ]
      ) {
        aiSettingsTab.value = item.kind === 'gpt-image' ? 'gpt' : 'nai'
        aiSettingsOpen.value = true
      } else {
        state.value =
          item.kind === 'gpt-image'
            ? await window.chiyo.boardRunGptImage(item.id)
            : await window.chiyo.boardRunNaiV5(item.id)
      }
    })
  } finally {
    pendingJobs.delete(item.id)
  }
}
function extract(item: CanvasItem, id = outputAsset(item)) {
  if (id) {
    return addAsset(id, [item.x + displayBounds(item).width + 48, item.y])
  }
}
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
const itemBoxes = computed(() => items.value.map((item) => displayBounds(item)))
const camera = useBoardCamera(
  stage,
  props.boardId,
  (): BoardBox[] => itemBoxes.value,
  () => props.rightInset ?? 0,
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
const cameraMoving = ref(false)
let cameraIdleTimer: ReturnType<typeof setTimeout> | undefined
watch([zoom, () => pan.value.x, () => pan.value.y], () => {
  cameraMoving.value = true
  clearTimeout(cameraIdleTimer)
  cameraIdleTimer = setTimeout(() => {
    cameraMoving.value = false
  }, 100)
})
const { exporting, exportItem, exportArea } = useBoardExport(
  model,
  displayBounds,
  () => props.workspaceName,
)
const commands = useBoardCommands(model, selection, camera, displayBounds, openItem, beginText)
const {
  addV5,
  addAsset,
  addComposition,
  addText,
  importImages,
  placeElement,
  copyItems,
  duplicateItems,
  pasteItems,
  hasClipboard,
  removeItems,
  editImage,
} = commands
const gestures = useBoardGestures(stage, model, layout, camera, selection, placement, {
  openItem,
  placeElement,
  importImages,
  tree: useCardTreeDrop(
    model,
    () => !!props.layersOpen,
    async (item) => {
      await openItem(item, false)
      if (compositionId.value === item.id) {
        composition.inspectorHidden = false
        composition.settingsPage = undefined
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
    return !!(await cards
      .get(compositionId.value ?? '')
      ?.placeAsset(assetId, x, y, item.kind === 'image' ? item.viewId : undefined))
  },
  fillImage: commands.fillImage,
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
async function addSpread(point: Point) {
  const book = project.value
  const paper = book?.pages.find((page) => page.id === book.activePageId)
  if (!book || !paper || state.value?.busy) {
    return
  }
  const start = (publicationPages(book).at(-1)?.end ?? 0) + 1
  const page = blankBookPage(paper, start, true)
  const id = crypto.randomUUID()
  await execute(
    {
      type: 'page.add',
      page,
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

function openCompositionMenu() {
  const anchor = document.activeElement?.getBoundingClientRect()
  const bounds = stage.value?.getBoundingClientRect()
  if (!bounds) {
    return
  }
  const point = screenPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 3)
  contextMenu.value = {
    x: anchor?.left ?? bounds.left,
    y: anchor?.bottom ?? bounds.top,
    items: [
      { label: '新建单页', run: () => addComposition() },
      { label: '新建跨页', run: () => addSpread(point) },
    ],
  }
}

const { openStageMenu, openItemMenu } = useBoardMenus(model, selection, camera, commands, {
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

let savedFocus:
  | {
      zoom: number
      pan: { x: number; y: number }
      ids: string[]
      pageId: string
      layerId: string | null
      annotationId?: string
    }
  | undefined
function frameComposition(actual = false) {
  const item = items.value.find((entry) => entry.id === compositionId.value)
  const view = camera.visibleSize()
  if (!item || item.kind !== 'page' || !view) return
  const bounds = displayBounds(item)
  const page = pageById(item.pageId)
  if (!page) return
  const scale = actual
    ? 1 / Math.min((bounds.width - 2) / page.width, (bounds.height - 2) / page.height)
    : Math.max(
        0.05,
        Math.min((view.width - 32) / bounds.width, (view.height - 164) / bounds.height),
      )
  camera.applyCamera(
    scale,
    {
      x: view.left + view.width / 2 - (bounds.x + bounds.width / 2) * scale,
      y: (view.height + 30) / 2 - (bounds.y + bounds.height / 2) * scale,
    },
    true,
  )
}
function leaveFocus(animate = true, restoreSelection = true) {
  const saved = savedFocus
  if (!saved) return
  savedFocus = undefined
  composition.focusMode = false
  composition.showGuides = false
  camera.applyCamera(saved.zoom, saved.pan, animate)
  if (restoreSelection && project.value?.activePageId === saved.pageId) {
    setSelection(saved.ids.filter((id) => items.value.some((item) => item.id === id)))
    const layerId = pageById(saved.pageId)?.layers.some((layer) => layer.id === saved.layerId)
      ? saved.layerId
      : null
    if (project.value.selectedId !== layerId) void execute({ type: 'selection.set', id: layerId })
    selectAnnotation(saved.annotationId)
  }
}
function toggleFocus() {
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
  }
  composition.focusMode = true
  composition.showGuides = true
  frameComposition()
}
watch([stageSize, () => props.rightInset], (_, __, cleanup) => {
  if (composition.focusMode) {
    const timer = setTimeout(frameComposition, 70)
    cleanup(() => clearTimeout(timer))
  }
})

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
  if (selectedIds.value.length === 1 && selected.value?.kind === 'page' && !selected.value.locked) {
    return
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
watch(
  compositionId,
  (id) => {
    leaveFocus(true, false)
    const item = items.value.find((entry) => entry.id === id)
    setComposition(
      id ? (props.boardId ?? 'default') : undefined,
      id,
      item?.kind === 'page' ? item.pageId : undefined,
    )
  },
  { flush: 'sync' },
)
watch(
  () => selected.value?.locked,
  (locked, wasLocked) => {
    if (locked) stopComposition()
    else if (wasLocked && selected.value?.kind === 'page' && selectedIds.value.length === 1)
      void openItem(selected.value, false)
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
    selectElement(item.id)
    if (item.kind === 'page' && !item.locked) void openItem(item, false)
    focusItem(item)
  }
}

function placementPreview(
  clientX: number,
  clientY: number,
  kind?: PlacementKind,
  assetId?: string,
): void {
  const editor = cards.get(compositionId.value ?? '')
  if (assetId && document.elementFromPoint(clientX, clientY)?.closest('.composition-artwork'))
    editor?.hoverAsset(clientX, clientY)
  else editor?.hoverAsset()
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
      await cards.get(compositionId.value ?? '')?.placeAsset(assetId, clientX, clientY)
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
  if (item.locked || areaMode.value || state.value?.busy) {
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
  } else if ('recipe' in item) {
    configure(item)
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

async function editComposition(id: string): Promise<void> {
  const item = items.value.find((entry) => entry.id === id)
  if (item?.kind === 'page') {
    if (compositionId.value === id) focusItem(item)
    else await openItem(item)
  }
}

function stopComposition(): void {
  pendingCompositionId.value = undefined
  compositionId.value = undefined
  stage.value?.focus()
}

const zoomInput = ref<HTMLInputElement>()
const zoomDraft = ref<string>()
async function editZoom() {
  zoomDraft.value = String(Math.round(zoom.value * 100))
  await nextTick()
  zoomInput.value?.focus()
  zoomInput.value?.select()
}
function finishZoom(apply: boolean) {
  const draft = zoomDraft.value?.trim()
  if (apply && draft && Number.isFinite(Number(draft))) {
    setZoom(Number(draft) / 100)
  }
  zoomDraft.value = undefined
  stage.value?.focus({ preventScroll: true })
}
const contentOffscreen = computed(() => {
  const viewport = {
    x: -pan.value.x / zoom.value,
    y: -pan.value.y / zoom.value,
    width: (stageSize.value.width - (props.rightInset ?? 0)) / zoom.value,
    height: stageSize.value.height / zoom.value,
  }
  return (
    viewport.width > 0 &&
    viewport.height > 0 &&
    itemBoxes.value.length > 0 &&
    !itemBoxes.value.some((box) => intersects(box, viewport))
  )
})

function selectAll() {
  if (compositionId.value || areaMode.value || placement.value || drag.value || panning.value) {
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
function onStageKey(event: KeyboardEvent): void {
  const target = event.target as Element
  if (
    event.defaultPrevented ||
    event.isComposing ||
    inputTarget(target) ||
    target.closest(
      '.board-view-bar, .composition-controls, .board-composition-editor, .wire-port, .wire-label',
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
    } else if (composition.focusMode) {
      leaveFocus()
    } else if (compositionId.value) {
      stopComposition()
    } else {
      cancelArea()
      setSelection([])
    }
    return
  }
  if (target.closest('.board-element-tools') && !arrowOffsets[event.key]) {
    return
  }
  const item = selected.value
  if (compositionId.value || areaMode.value || placement.value || drag.value || panning.value) {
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
    void commands.nudge(offset[0] * step, offset[1] * step)
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    removeItems(selectedIds.value)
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
onBeforeUnmount(() => {
  clearTimeout(cameraIdleTimer)
  leaveFocus(false, false)
  setComposition()
  clearTimeout(flashTimer)
})
function outlineMenu(event: MouseEvent, id: string) {
  const item = items.value.find((entry) => entry.id === id)
  if (item) {
    openItemMenu(event, item)
  }
}
defineExpose({
  zoom,
  leaveFocus,
  outlineMenu,
  toggleLock(id: string) {
    const item = items.value.find((entry) => entry.id === id)
    if (item) void commands.toggleLock(item)
  },
  fillFromAsset: commands.fillFromAsset,
  shiftViewport,
  selectAll,
  createGptFromAsset: (id: string) => commands.addGpt(undefined, undefined, id),
  createFromAsset: (id: string) => addV5(undefined, undefined, id),
  addAsset,
  openCompositionMenu,
  addComposition,
  addText,
  beginPlacement,
  dropPlacement,
  editComposition,
  stopComposition,
  exportSelected,
  fit,
  focusElement,
  focusSpread(left: string, right: string) {
    const ids = [left, right]
    const bounds = enclosingBox(
      items.value.filter((item) => ids.includes(item.id)).map((item) => displayBounds(item)),
    )
    if (!bounds) return
    setSelection(ids)
    camera.focusBox(bounds, 0, 1.35)
  },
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
        'is-focused': composition.focusMode,
        'is-wiring': wiring,
        'is-panning': panning,
        'is-pan-ready': panReady,
        'is-selecting': areaMode || area || placement,
      }"
      :style="{
        ...gridStyle,
        '--board-tool-scale': 1 / zoom,
        '--board-right-inset': (rightInset ?? 0) + 'px',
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
      @contextmenu.stop="openStageMenu"
    >
      <div
        class="board-camera"
        :class="{ 'camera-moving': panning || cameraMoving }"
        :style="{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }"
      >
        <BoardWires
          ref="wires"
          :model="model"
          :bounds="displayBounds"
          :world="screenPoint"
          :zoom="zoom"
          @dragging="wiring = $event"
          @create="
            (kind, source, point) =>
              kind === 'nai-v5' ? addV5(point, source) : commands.addGpt(point, source)
          "
        />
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
            :class="[{ 'is-drop-target': item.id === dropTargetId }, wires?.targetClass(item)]"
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
            @wire="(event, side) => wires?.start(event, item, side)"
            @choose-wire="(event, side) => wires?.choose(event, item, side)"
            @toggle-lock="commands.toggleLock(item)"
            @capture="(event, mode) => captureItem(event, item, mode)"
            @select="selectElement(item.id)"
            @open="openItem(item, $event)"
            @menu="openItemMenu($event, item)"
            @focus-mode="toggleFocus"
            @frame="frameComposition"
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
          class="board-snap-guides"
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
        :class="area?.extend ? 'board-marquee' : 'board-export-area'"
        :style="boxStyle(projectBounds(areaBounds))"
        aria-hidden="true"
      />

      <div class="board-overlay-layer">
        <Transition name="board-tools">
          <BoardFloatingToolbar
            v-if="toolItem"
            :key="selectionBounds ? 'multi-selection' : toolItem.id"
            :board-id="boardId"
            :item="toolItem"
            :selection="selectionBounds ? selectedItems : undefined"
            :title="selectionBounds ? '多选' : itemTitle(toolItem)"
            :anchor="projectBounds(selectionBounds ?? displayBounds(toolItem))"
            :view="{ width: stageSize.width - (rightInset ?? 0), height: stageSize.height }"
            :zoom="zoom"
            :exporting="exporting"
            :busy="state?.busy"
            @asset-pointer="(event, id, onStart) => emit('assetPointer', event, id, onStart)"
            @configure="configure(toolItem, $event)"
            @generate="generate(toolItem)"
            @from-gpt="toolItem.kind === 'image' && commands.addGpt(undefined, toolItem)"
            @from-image="toolItem.kind === 'image' && addV5(undefined, toolItem)"
            @extract="extract(toolItem, $event)"
            @upload="commands.fillImage(toolItem.id)"
            @browse="emit('browseAssets', [toolItem.x, toolItem.y], toolItem.id)"
            @primary="toolItem.kind === 'image' ? editImage(toolItem) : openItem(toolItem, false)"
            @rename="beginRename(toolItem)"
            @duplicate="duplicateItems([toolItem])"
            @export="exportItem(toolItem)"
            @toggle-lock="commands.toggleLock(toolItem)"
            @remove="removeItems(selectedIds)"
            @arrange="commands.arrange"
            @lock-many="commands.setLocked"
            @quote="emit('quoteToAi', selectedIds)"
          />
        </Transition>
      </div>

      <Transition name="board-drop">
        <div
          v-if="dropDepth && !dropTargetId && !state?.busy"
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
          data-tooltip="缩小画布"
          data-shortcut="Ctrl+-"
          @click="setZoom(zoom / 1.2)"
        >
          <ZoomOut :size="16" />
        </button>
        <input
          v-if="zoomDraft !== undefined"
          ref="zoomInput"
          v-model="zoomDraft"
          class="board-zoom-input"
          inputmode="decimal"
          aria-label="画布缩放百分比"
          @keydown.enter.stop.prevent="finishZoom(true)"
          @keydown.esc.stop.prevent="finishZoom(false)"
          @blur="zoomDraft = undefined"
        />
        <button
          v-else
          type="button"
          class="board-zoom-reset"
          aria-label="输入缩放百分比"
          data-tooltip="输入缩放百分比"
          @click="editZoom"
        >
          {{ Math.round(zoom * 100) }}%
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="放大画布"
          data-tooltip="放大画布"
          data-shortcut="Ctrl++"
          @click="setZoom(zoom * 1.2)"
        >
          <ZoomIn :size="16" />
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="适合窗口"
          data-tooltip="适合窗口"
          data-shortcut="Ctrl+0"
          @click="fit()"
        >
          <Maximize2 :size="15" />
        </button>
        <span
          class="board-bar-divider"
          aria-hidden="true"
        />
        <button
          v-if="contentOffscreen"
          type="button"
          data-shortcut="Ctrl+0"
          @click="fit()"
        >
          回到内容
        </button>
        <span class="board-view-count">
          <template v-if="selectedIds.length > 1">已选 {{ selectedIds.length }} / </template
          >{{ items.length }} 项
        </span>
      </div>
    </div>
    <GptImageConfigModal
      v-if="configuring?.kind === 'gpt-image'"
      :key="configuring.id"
      :board-id="boardId"
      :card="configuring"
      @close="configuringId = undefined"
    />
    <NaiV5ConfigModal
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
        class="layer-drag-ghost card-tree-ghost"
        :style="{ left: treeHover.x + 14 + 'px', top: treeHover.y + 14 + 'px' }"
      >
        <img
          :src="assetUrl(treeHover.assetId)"
          alt=""
        /><span>{{
          treeHover.blocked
            ? '目标不可编辑'
            : treeHover.placement === 'inside'
              ? '插入图层'
              : '插入此层序'
        }}</span>
      </div></Teleport
    >
    <BoardPlacementPreview
      :ghost="dropTargetId ? undefined : placementGhost"
      :zoom="zoom"
      :asset="placementGhost?.assetId ? assetById(placementGhost.assetId) : undefined"
    />
  </section>
</template>
<style lang="less" src="../board/board-canvas.less"></style>
