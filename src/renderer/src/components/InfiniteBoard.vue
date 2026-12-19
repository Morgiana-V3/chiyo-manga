<script setup lang="ts">
import { blankBookPage, pageCardSize } from '../../../shared/book-spreads'
import { publicationPages } from '../../../shared/model'
import { reviewProgress } from '../../../shared/page-review'
import { boardSlot, initialSheet } from '../../../shared/page-workspaces'
import { SquareArrowOutUpRight } from 'lucide-vue-next'
import { portalDraftSize } from '../board/portal-options'
import { portalCardSize, resolvePortal, type PortalTarget } from '../../../shared/board-portals'
import PortalPicker from '../board/PortalPicker.vue'
import { boardVersionCommand, locateAnnotationCard, openBoardTab } from '../session'
import { error, notifyUndo } from '../editor'
import { detailCrop } from '../reader-frames'
import { cardImageId, needsPanelDescription } from '../../../shared/board'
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
import BoardViewBar from '../board/BoardViewBar.vue'
import CanvasMinimap from '../board/CanvasMinimap.vue'
import { useViewToggle } from '../board/use-view-toggle'
import BoardWires from '../board/BoardWires.vue'
import BoardGroupFrame from '../board/BoardGroupFrame.vue'
import NaiV5ConfigModal from './NaiV5ConfigModal.vue'
import { isGenerating, outputAsset, type V5ConfigTab } from '../board/nai-v5'
import GptImageConfigModal from './GptImageConfigModal.vue'
import type { GenerationCard } from '../../../shared/board'
import type { BlockingLayout } from '../../../shared/scene-blocking'
import { moveObstacle, changeObstacle, removeObstacle } from '../../../shared/scene-obstacles'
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
import BlockingDialog from '../board/BlockingDialog.vue'
import CameraDialog from '../board/CameraDialog.vue'
import BoardFloatingToolbar from '../board/BoardFloatingToolbar.vue'
import BoardPlacementPreview from '../board/BoardPlacementPreview.vue'
import CanvasStart from './CanvasStart.vue'
import type { Frame } from '../board/starter-art'
import {
  useBoardItems,
  defaultGroupSize,
  type CanvasItem,
  type PlacementKind,
  type Placement,
  type Point,
} from '../board/board-items'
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
} from '../board/geometry'
import { composition, revealPaperArea, setComposition } from '../board/composition-context'
import { useCardTreeDrop, treeHover } from '../board/card-tree-drop'
import { useBoardCamera } from '../board/use-board-camera'
import { useBoardLayout } from '../board/use-board-layout'
import { useBoardGestures, emptyImageTarget, inputTarget } from '../board/use-board-gestures'
import { useBoardCommands } from '../board/use-board-commands'
import { useBoardExport } from '../board/use-board-export'
import { useBoardSelection } from '../board/use-board-selection'
import { useBoardMenus } from '../board/use-board-menus'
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
const minimapVisible = useViewToggle('minimapVisible', true)
const focusEnabled = useViewToggle('wireFocus', true)
const wiresVisible = ref(true)
const wiring = ref(false)
const configuringId = ref<string>()
const blockingId = ref<string>()
function closeBlocking() {
  blockingId.value = undefined
  obstacleTool.value = undefined
}
const obstacleTool = ref<{ cardId: string; id?: number }>()
function toggleObstacleTool(cardId: string) {
  if (obstacleTool.value?.cardId === cardId && !obstacleTool.value.id) {
    obstacleTool.value = undefined
  } else {
    obstacleTool.value = { cardId }
  }
}
// Transient pointer moves should update connected previews without creating
// history entries, saving the project or altering a queued request.
const blockingPreviews = shallowReactive(new Map<string, BlockingLayout>())
provide('storyboardPreviews', blockingPreviews)
function previewBlocking(id: string, layout?: BlockingLayout) {
  if (layout) {
    blockingPreviews.set(id, layout)
  } else {
    blockingPreviews.delete(id)
  }
}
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
const { items, project, itemTitle, itemMeta, itemCrop, pageById, assetById } = model
const blockingCard = computed(() => items.value.find((item) => item.id === blockingId.value))
const configuring = computed(() =>
  items.value.find(
    (item): item is GenerationCard => 'recipe' in item && item.id === configuringId.value,
  ),
)
async function generate(item: CanvasItem) {
  if (!('recipe' in item) || pendingJobs.has(item.id)) {
    return
  }
  if (item.kind === 'nai-v5' && !isGenerating(item) && needsPanelDescription(item.recipe)) {
    configure(item)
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
const { selected, selectedIds, selectedItems, selectedSet, selectElement, setSelection } = selection
const layout = useBoardLayout(model)
const { displayBounds } = layout
const noteTarget = computed(() =>
  selected.value?.kind === 'text' ? selected.value.note?.target : undefined,
)
function locateNote(note: CanvasItem) {
  let pageId: string | undefined
  if (note.kind === 'review') pageId = note.review.pageId
  if (note.kind === 'text') pageId = note.note?.target?.pageId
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
  camera.focusBox(bounds, toolbarInset(), 1.35, () => flashItem(pageCard.id))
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
const camera = useBoardCamera(
  stage,
  props.boardId,
  (): BoardBox[] => [...itemBoxes.value, ...(wires.value?.detours() ?? [])],
  () => props.rightInset ?? 0,
  () => editingPaper.value?.scale ?? 1,
  () => {
    // Frame a pending note and the corresponding draft on a first visit.
    // Saved viewports and the explicit fit-all command still take precedence.
    for (const item of items.value) {
      if (item.kind !== 'text' || !item.note?.target || item.note.done) continue
      const { pageId } = item.note.target
      const page = items.value.find((entry) => entry.kind === 'page' && entry.pageId === pageId)
      if (!page) continue
      return [displayBounds(page), displayBounds(item)]
    }
    const sheets = items.value.filter((item) => item.kind === 'review' && item.review.pageId)
    for (const status of ['reject', 'pending']) {
      for (const sheet of sheets) {
        if (sheet.kind !== 'review' || reviewProgress(sheet.review).status !== status) continue
        const page = items.value.find((i) => i.kind === 'page' && i.pageId === sheet.review.pageId)
        if (page) return [displayBounds(page), displayBounds(sheet)]
      }
    }
  },
)
const { zoom, pan, gridStyle, stageSize, projectBounds, screenPoint, stopCameraMotion, viewport } =
  camera
const viewZoom = computed(() => zoom.value * (editingPaper.value?.scale ?? 1))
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
  placeElement: placeCard,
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
  placePortal: (point, initial) => openPortal(point, undefined, initial),
  importImages,
  tree: useCardTreeDrop(
    model,
    () => !!props.layersOpen,
    async (item) => {
      await openItem(item, false)
      if (compositionId.value === item.id) {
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
  selectMode,
  grouping,
  groupDrag,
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
const groupFrames = computed(() => grouping.display(drag.value?.mode === 'move'))
async function addSpread(point: Point) {
  const book = project.value
  const paper = book?.pages.find((page) => page.id === book.activePageId)
  if (!book || !paper || state.value?.busy) {
    return
  }
  const start = (publicationPages(book).at(-1)?.end ?? 0) + 1
  const page = blankBookPage(paper, start, true)
  const first = !props.boardId ? initialSheet(book) : undefined
  if (first) page.id = first.id
  const id = crypto.randomUUID()
  await execute(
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
      { label: '新建单页方案', run: () => addComposition() },
      { label: '新建分镜稿', run: () => commands.addStoryboard() },
      { label: '新建跨页方案', run: () => addSpread(point) },
    ],
  }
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
function dismissPortal(restore = false) {
  const trigger = picker.value?.trigger
  picker.value = undefined
  if (restore) (trigger?.isConnected ? trigger : stage.value)?.focus({ preventScroll: true })
}
watch(portalAnchor, (box) => {
  if (!box && picker.value) dismissPortal()
})
function openPortal(
  point?: Point,
  item?: CanvasItem,
  initial?: PortalTarget,
  trigger?: HTMLElement,
) {
  if (trigger && picker.value?.trigger === trigger) return dismissPortal(true)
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
async function placeElement(kind: Exclude<PlacementKind, 'group'>, point: Point, assetId?: string) {
  if (kind === 'portal') openPortal(point)
  else await placeCard(kind, point, assetId)
}
async function choosePortal(target: PortalTarget, material: boolean) {
  const pending = picker.value
  const book = project.value
  if (!pending || !book || state.value?.busy) return
  const resolved = resolvePortal(book, target)
  if (!resolved || target.boardId === props.boardId || (material && !resolved.asset)) {
    error.value = '来源已变更，请重新选择'
    return
  }
  dismissPortal()
  const { itemId, point } = pending
  if (material && resolved.asset) {
    await addAsset(resolved.asset.id, point, resolved.viewId)
    stage.value?.focus({ preventScroll: true })
    return
  }
  const id = itemId ?? crypto.randomUUID()
  const previous = itemId ? items.value.find((item) => item.id === itemId) : undefined
  const size = portalCardSize(resolved, previous?.width)
  const boardId = props.boardId
  if (itemId)
    await execute(
      { type: 'board.item.update', boardId, id, patch: { target, ...size } },
      book.revision,
    )
  else
    await execute(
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
  if (!error.value && stage.value) {
    selectElement(id)
    stage.value.focus({ preventScroll: true })
  }
}
function reusePortal(item: CanvasItem) {
  if (item.kind !== 'portal' || !project.value) return
  const target = resolvePortal(project.value, item.target)
  if (target?.asset)
    void addAsset(target.asset.id, [item.x + displayBounds(item).width + 48, item.y], target.viewId)
}
async function chooseVersion(item: CanvasItem) {
  if (item.kind !== 'page' || state.value?.busy) return
  const choice = boardVersionCommand(item.pageId, props.boardId)
  if (!choice) return
  await execute(choice.action, choice.revision)
  if (!error.value)
    notifyUndo(choice.action.type === 'page.assign' ? '已换为正稿，原版保留在画布上' : '已加入书稿')
}
const { openStageMenu, openItemMenu } = useBoardMenus(model, selection, camera, commands, {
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
})
const cards = new Map<string, InstanceType<typeof BoardCard>>()
function deleteSelection() {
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

function toolbarInset() {
  return compositionId.value ? Math.max(66, (compositionToolbar.value?.offsetHeight ?? 0) + 24) : 0
}
// Only keep a page framed across dock resizes until the user moves the camera.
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
function fit() {
  if (editingPaper.value) {
    frameComposition()
    return
  }
  framedPageId = undefined
  camera.fit()
}
function setZoom(value: number) {
  framedPageId = undefined
  camera.setZoom(value / (editingPaper.value?.scale ?? 1))
}
function focusStage() {
  const editor = stage.value?.querySelector<HTMLElement>('.board-composition-editor')
  ;(editor ?? stage.value)?.focus({ preventScroll: true })
}
watch(panning, (active, previous) => {
  if (active) framedPageId = undefined
  if (previous && !active && compositionId.value && document.activeElement === stage.value) {
    focusStage()
  }
})
function focusItem(item: CanvasItem, maximumZoom = 1.35) {
  framedPageId = undefined
  camera.focusBox(displayBounds(item), toolbarInset(), maximumZoom, () => flashItem(item.id))
}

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
function frameComposition(actual = false, animate = true) {
  const paper = editingPaper.value
  const view = camera.visibleSize()
  if (!paper || !view) return
  const target = fitPageViewport(
    paper.bounds,
    view,
    toolbarInset(),
    camera.controlBounds(),
    actual ? 1 / paper.scale : undefined,
  )
  if (!target) return
  framedPageId = actual ? undefined : paper.id
  framedLayerId = undefined
  camera.applyCamera(target.zoom, target.pan, animate)
}
function focusPageLayer(itemId: string, layerId: string, initial = true) {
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
  // Retain context for tiny lettering and keep the handles clear of the docks.
  const width = Math.max(view.width / 1.5, area.width * room) * scale
  const height = Math.max(view.height / 1.5, area.height * room) * scale
  const target = fitPageViewport(
    { x: cx - width / 2, y: cy - height / 2, width, height },
    view,
    toolbarInset(),
    camera.controlBounds(),
  )
  if (!target) return
  framedPageId = paper.id
  framedLayerId = layerId
  camera.applyCamera(target.zoom, target.pan, true)
  if (initial) focusStage()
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
    if (left < control.right + 12) bottom = Math.min(bottom, control.top - 12)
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
  camera.applyCamera(
    zoom.value,
    {
      x: pan.value.x + (safeLeft + right - bounds.width) / 2 - left,
      y: pan.value.y + (safeTop + bottom - bounds.height) / 2 - top,
    },
    true,
  )
})
function leaveFocus(animate = true, restoreSelection = true) {
  const saved = savedFocus
  if (!saved) return
  savedFocus = undefined
  composition.focusMode = false
  composition.showGuides = saved.guides
  framedPageId = saved.framed
  framedLayerId = saved.detail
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
    framed: framedPageId,
    detail: framedLayerId,
    guides: composition.showGuides,
  }
  composition.focusMode = true
  composition.showGuides = true
  frameComposition()
}
// A floating chat covers the canvas. Only explicit fit/locate operations use its inset.
// Resizing the window or opening the left dock still changes the paper's actual viewport.
watch([stageSize, minimapVisible, () => editingPaper.value?.scale], (_now, _previous, cleanup) => {
  if (!compositionId.value) return
  const timer = setTimeout(() => {
    if (!compositionId.value || drag.value || panning.value) return
    if (framedPageId !== compositionId.value) return
    if (framedLayerId) focusPageLayer(compositionId.value, framedLayerId, false)
    else frameComposition()
  }, 80)
  cleanup(() => clearTimeout(timer))
})

function onWheel(event: WheelEvent) {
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
    panReady.value ||
    compositionId.value ||
    areaMode.value ||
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
    leaveFocus(true, false)
    if (!id) {
      framedPageId = undefined
      framedLayerId = undefined
      boardView = undefined
      stopCameraMotion()
      if (zoom.value > 4 || zoom.value < 0.1) camera.setZoom(zoom.value)
    }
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
  () => (selected.value?.kind === 'blocking' ? selected.value.layout : undefined),
  (layout) => {
    // An undo or an external edit can remove the selected rectangle.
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
    if (item.kind === 'page' && !item.locked) {
      void editComposition(id)
      return
    }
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
    element.closest('[data-canvas-control], .board-element-tools, .composition-controls') ||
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
  const point = screenPoint(clientX, clientY)
  if (kind === 'group') await grouping.create({ x: point[0], y: point[1], ...defaultGroupSize })
  else await placeElement(kind, point, assetId)
}

function beginPlacement(kind: PlacementKind, assetId?: string): void {
  if (state.value?.busy) {
    return
  }
  const toggleOff = placement.value?.kind === kind
  cancelArea()
  if (toggleOff) {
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

async function openItem(item: CanvasItem, focus = true): Promise<void> {
  if (item.kind === 'portal') {
    if (!project.value || state.value?.busy || areaMode.value) return
    if (!resolvePortal(project.value, item.target)) openPortal(undefined, item)
    else if (item.target.itemId) locateAnnotationCard(item.target.itemId)
    else openBoardTab(item.target.boardId)
    return
  }
  if (item.locked || areaMode.value || state.value?.busy) {
    return
  }
  // Selecting another card unmounts the previous sheet while page.select
  // is in flight. Keep the camera from before entering the first sheet.
  const returnView = boardView
  const focused = composition.focusMode
  const guides = composition.showGuides
  selectElement(item.id)
  if (item.kind === 'page') {
    if (pendingCompositionId.value === item.id || compositionId.value === item.id) {
      return
    }
    pendingCompositionId.value = item.id
    try {
      if (project.value?.activePageId !== item.pageId) {
        await execute(() =>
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
        if (returnView) composition.showGuides = guides
        if (focus) {
          await nextTick()
          if (compositionId.value === item.id) {
            frameComposition(false, !returnView)
            if (returnView && focused && !composition.focusMode) toggleFocus()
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

async function editComposition(id: string): Promise<void> {
  const item = items.value.find((entry) => entry.id === id)
  if (item?.kind === 'page') {
    if (compositionId.value === id) frameComposition()
    else await openItem(item)
  }
}

function stopComposition(): void {
  const previous = boardView
  pendingCompositionId.value = undefined
  compositionId.value = undefined
  if (previous) camera.applyCamera(previous.zoom, previous.pan, true)
  stage.value?.focus({ preventScroll: true })
}

const minimapElements = computed(() => [
  ...groupFrames.value.map((group) => ({ ...group, kind: 'group' })),
  ...items.value.map((item) => ({ ...displayBounds(item), id: item.id, kind: item.kind })),
])
const minimapSelection = computed(() =>
  grouping.selected.value ? new Set([grouping.selected.value.id]) : selectedSet.value,
)
const contentOffscreen = computed(() => {
  const view = viewport.value
  return (
    !!view && itemBoxes.value.length > 0 && !itemBoxes.value.some((box) => intersects(box, view))
  )
})

function navigateMap(point: { x: number; y: number }) {
  framedPageId = undefined
  camera.centerOn(point)
}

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
  if (compositionId.value || areaMode.value || placement.value || drag.value || panning.value) {
    return
  }
  if (groupDrag.value || area.value) return
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'g') {
    event.preventDefault()
    if (event.shiftKey) void grouping.remove()
    else void grouping.create()
    return
  }
  if (grouping.selected.value) {
    if (event.key === 'F2') grouping.renaming.value = grouping.selected.value.id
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
    void openItem(item)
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
  if (boardView) camera.applyCamera(boardView.zoom, boardView.pan, false)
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
  zoom: viewZoom,
  leaveFocus,
  outlineMenu,
  toggleLock(id: string) {
    const item = items.value.find((entry) => entry.id === id)
    if (item) void commands.toggleLock(item)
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
    camera.fit(
      true,
      cards.map((item) => displayBounds(item)),
    )
  },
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
        'is-marquee-mode': selectMode,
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
          :visible="wiresVisible"
          :focus-enabled="focusEnabled"
          :model="model"
          :selected="selectedSet"
          :bounds="displayBounds"
          :world="screenPoint"
          :zoom="zoom"
          @continue-shot="commands.continueBlocking"
          @add-camera="(source, point) => commands.addCamera(point, source)"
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
            :blocking-previews="blockingPreviews"
            :obstacle-tool="obstacleTool?.cardId === item.id ? obstacleTool : undefined"
            :class="[
              {
                'is-drop-target': item.id === dropTargetId,
                'is-under-review':
                  item.kind === 'page' &&
                  selected?.kind === 'review' &&
                  item.pageId === selected.review.pageId,
              },
              wires?.targetClass(item),
            ]"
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
            :resizable="!areaMode && !placement"
            @locate-note="locateNote(item)"
            @review-ai="emit('reviewAi', item.id)"
            @wire="(event, side) => wires?.start(event, item, side)"
            @preview-blocking="previewBlocking(item.id, $event)"
            @obstacle="obstacleTool = $event ? { cardId: item.id, id: $event } : undefined"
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
      >
        <span
          v-if="area?.createGroup"
          class="group-preview-label"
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
            :exporting="exporting"
            :busy="state?.busy"
            @asset-pointer="(event, id, onStart) => emit('assetPointer', event, id, onStart)"
            @configure="configure(toolItem, $event)"
            @generate="generate(toolItem)"
            @from-gpt="commands.addGpt(undefined, toolItem)"
            @from-image="addV5(undefined, toolItem)"
            @extract="extract(toolItem, $event)"
            @upload="commands.fillImage(toolItem.id)"
            @browse="emit('browseAssets', [toolItem.x, toolItem.y], toolItem.id)"
            @primary="toolItem.kind === 'image' ? editImage(toolItem) : openItem(toolItem)"
            @draw-obstacle="toggleObstacleTool(toolItem.id)"
            @continue-shot="commands.continueBlocking(toolItem)"
            @add-camera="commands.addCamera(undefined, toolItem)"
            @choose-version="chooseVersion(toolItem)"
            @retarget="openPortal(undefined, toolItem, undefined, $event)"
            @rename="beginRename(toolItem)"
            @duplicate="duplicateItems([toolItem])"
            @note="commands.addNote(toolItem)"
            @review="commands.addReview(toolItem)"
            @export="exportItem(toolItem)"
            @toggle-lock="commands.toggleLock(toolItem)"
            @remove="deleteSelection"
            @arrange="commands.arrange"
            @group="grouping.create()"
            @lock-many="commands.setLocked"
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
          !areaMode &&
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
          <span role="status">松开以导入到画布</span>
        </div>
      </Transition>

      <div
        ref="compositionToolbar"
        class="board-composition-toolbar"
      />
      <CanvasMinimap
        v-if="minimapVisible && minimapElements.length && viewport && !areaMode && !placement"
        :view="viewport"
        :elements="minimapElements"
        :selected="minimapSelection"
        :edges="wires?.minimapEdges ?? ''"
        @navigate="navigateMap"
        @zoom="setZoom(viewZoom * $event)"
      />
      <BoardViewBar
        v-model:select-mode="selectMode"
        v-model:minimap-visible="minimapVisible"
        v-model:focus-enabled="focusEnabled"
        v-model:wires-visible="wiresVisible"
        :zoom="viewZoom"
        :offscreen="contentOffscreen"
        :empty="!minimapElements.length"
        :hint="
          areaMode
            ? '拖动框选导出范围 · Esc 取消'
            : placement?.kind === 'group'
              ? '拖动框选成组，或单击放置分组 · Esc 取消'
              : placement?.kind === 'portal'
                ? '点击画布选择联动目标 · Esc 取消'
                : placement
                  ? '点击画布放置 · Esc 取消'
                  : undefined
        "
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
      @close="dismissPortal"
      @choose="choosePortal"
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
