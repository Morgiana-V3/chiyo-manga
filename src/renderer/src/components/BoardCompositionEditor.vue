<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Ellipsis,
  LockKeyhole,
  Scaling,
  Focus,
  Contrast,
  Camera,
  ScanLine,
  CircleCheck,
  Layers3,
  LayoutDashboard,
  Lasso,
  ListOrdered,
  MapPin,
  MessageCircle,
  MousePointer2,
  PanelsTopLeft,
  Scissors,
  Spline,
  Type,
  X,
} from 'lucide-vue-next'
import {
  isLayerLocked,
  isLayerVisible,
  linkedOriginal,
  visiblePrintLayers,
} from '../../../shared/layers'
import { defaultBinding } from '../../../shared/book-spreads'
import { findCanvasBoard } from '../../../shared/board'
import type { Page } from '../../../shared/model'
import { buildTechniqueLayers, planTechniqueEdits } from '../../../shared/storyboard-application'
import type { StoryboardTechnique } from '../../../shared/storyboard-techniques'
import {
  composition,
  openCompositionEditor,
  type CompositionTool,
} from '../board/composition-context'
import { imageSize, limitCoordinate, pagePixelScale, pasteOffset } from '../board/geometry'
import { createFrameAction, newFrame } from '../board/panel-drawing'
import { regionMode, regionReady, removeRegion, startRegion } from '../board/use-art-region'
import { contextMenu, renameRequest } from '../context-menu'
import {
  activeRegion,
  activeRegionId,
  deleteSelection,
  error,
  execute,
  notifyUndo,
  notice,
  run,
  selectedAnnotation,
  page,
  placeAsset as addAssetLayer,
  selected,
  state,
} from '../editor'
import { copyLayer, duplicateLayer, pasteLayers } from '../layer-clipboard'
import BoardPopover from '../board/BoardPopover.vue'
import CompositionCreateTools from './CompositionCreateTools.vue'
import StoryboardTechniquePicker from './StoryboardTechniquePicker.vue'
import ScriptPlacement from './ScriptPlacement.vue'
import PanelSplitBar from './PanelSplitBar.vue'
import PanelOrderDialog from './PanelOrderDialog.vue'
import ImageFramingDialog from './ImageFramingDialog.vue'
import InkRepairDialog from './InkRepairDialog.vue'
import RegionBar from './RegionBar.vue'
import { placeScriptLine, scriptLineMime } from '../board/script-placement'
import PrintPage from './PrintPage.vue'
import PageCanvas from './PageCanvas.vue'

const props = defineProps<{
  pageId: string
  width: number
  height: number
  boardZoom?: number
  toolbarHost?: HTMLElement
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  close: []
  lock: []
  focusMode: []
  frame: [actual?: boolean]
  toggleLayers: []
}>()
const assetMime = 'application/x-chiyo-asset'

const more = ref<{ x: number; y: number }>()
function showMore(event: MouseEvent) {
  const bounds = (event.currentTarget as Element).getBoundingClientRect()
  more.value = { x: bounds.left, y: bounds.bottom }
}
const capturing = ref(false)
async function capture() {
  const project = state.value?.project
  const boardId = composition.boardId === 'default' ? undefined : composition.boardId
  const board = project && findCanvasBoard(project, boardId)
  const card = board?.items.find((item) => item.id === composition.itemId)
  if (
    !project ||
    !board ||
    card?.kind !== 'page' ||
    card.pageId !== props.pageId ||
    state.value?.busy ||
    capturing.value
  ) {
    return
  }
  capturing.value = true
  try {
    await run(async () => {
      const asset = await window.chiyo.captureComposition(
        card.pageId,
        project.revision,
        undefined,
        'visible',
      )
      if (state.value?.project.id !== project.id) {
        return
      }
      const target = findCanvasBoard(state.value.project, boardId)
      if (!target) {
        throw new Error('构图已存为工作图，原画布已关闭')
      }
      await execute({
        type: 'board.item.add',
        boardId,
        item: {
          id: crypto.randomUUID(),
          kind: 'image',
          assetId: asset.id,
          title: asset.name,
          x: limitCoordinate(card.x + card.width + 48),
          y: card.y,
          ...imageSize(asset),
          z: Math.min(100000, 1 + Math.max(0, ...target.items.map((item) => item.z))),
        },
      })
      if (error.value) {
        error.value = '构图已存为工作图，放入画布失败：' + error.value
      } else {
        notice.value = '已将「' + asset.name + '」放入当前画布'
      }
    })
  } finally {
    capturing.value = false
  }
}
const valueCheck = ref(false)
const storyboardGuides = ref(true)
function toggleStoryboardGuides() {
  storyboardGuides.value = !storyboardGuides.value
  more.value = undefined
}
const visiblePanels = computed(() =>
  page.value ? visiblePrintLayers(page.value).filter((l) => l.kind === 'panel') : [],
)
const canOrder = computed(
  () =>
    !state.value?.busy &&
    !composition.transforming &&
    !composition.templatePreview &&
    !splitBar.value?.division &&
    visiblePanels.value.length > 0,
)
function orderPanels() {
  if (!canOrder.value) return
  more.value = undefined
  composition.orderingPanels = true
}
function closeOrder() {
  composition.orderingPanels = false
  root.value?.focus({ preventScroll: true })
}
const framing = computed(() => {
  if (!composition.framingId || page.value?.id !== props.pageId) return
  const hit = page.value.layers.find((entry) => entry.id === composition.framingId)
  if (hit?.kind !== 'image' || !hit.parentId) return
  const target = linkedOriginal(page.value.layers, hit) ?? hit
  const panel = page.value.layers.find(
    (entry) => entry.id === target.parentId && entry.kind === 'panel',
  )
  const asset = state.value?.project.assets.find((entry) => entry.id === target.assetId)
  return panel && asset ? { layer: target, panel, asset } : undefined
})
function closeFraming() {
  composition.framingId = undefined
  root.value?.focus({ preventScroll: true })
}
watch(framing, (value, previous) => {
  if (!value && previous && composition.framingId) closeFraming()
})
const root = ref<HTMLElement>()
const canvas = ref<InstanceType<typeof PageCanvas>>()
const splitBar = ref<InstanceType<typeof PanelSplitBar>>()
const pageIsActive = computed(() => page.value?.id === props.pageId)
watch(
  () => !!canvas.value?.activeGesture || !!splitBar.value?.division,
  (active) => {
    if (composition.pageId === props.pageId) composition.activeGesture = active
  },
)
const layer = computed(() => (pageIsActive.value ? selected.value : undefined))
const locked = computed(
  () => !!(layer.value && page.value && isLayerLocked(page.value.layers, layer.value)),
)
const activePanel = computed(() =>
  visiblePanels.value.find(
    (item) => item.id === layer.value?.id || item.id === layer.value?.parentId,
  ),
)
const techniquePicker = ref<InstanceType<typeof StoryboardTechniquePicker>>()
const techniqueBusy = ref(false)
const techniqueFailure = ref('')
const readDirection = computed(() => (state.value?.project.binding ?? defaultBinding).direction)
const openComposition = inject(openCompositionEditor)
watch(
  [techniquePicker, () => composition.openTechniques],
  ([picker, requested]) => {
    if (picker && requested && composition.pageId === props.pageId) {
      composition.openTechniques = false
      void picker.open()
    }
  },
  { flush: 'post' },
)
async function applyTechnique(request: {
  technique: StoryboardTechnique
  beats: StoryboardTechnique['beats']
  mode: 'create' | 'apply' | 'new'
  startId?: string
  step?: number
  pageId: string
  revision: number
}) {
  if (techniqueBusy.value) return
  const source = page.value
  const host = state.value
  const boardId = composition.boardId === 'default' ? undefined : composition.boardId
  const board = host && findCanvasBoard(host.project, boardId)
  const item = board?.items.find((entry) => entry.id === composition.itemId)
  if (
    !host ||
    !source ||
    source.id !== request.pageId ||
    host.project.revision !== request.revision ||
    !board ||
    item?.kind !== 'page' ||
    item.pageId !== source.id ||
    item.locked ||
    host.busy
  ) {
    techniqueFailure.value = '当前画页已变化或已锁定，请重新读取后再应用。'
    return
  }
  techniqueBusy.value = true
  techniqueFailure.value = ''
  try {
    let newItemId: string | undefined
    if (request.mode === 'new') {
      const { width, height, margin, dpi, printRenderer } = source
      const next: Page = {
        id: crypto.randomUUID(),
        name: request.technique.name,
        ...(source.spread ? { spread: true } : {}),
        width,
        height,
        margin,
        dpi,
        printRenderer,
        layers: [],
      }
      next.layers = buildTechniqueLayers(
        next,
        request.technique,
        readDirection.value,
        request.beats,
      )
      newItemId = crypto.randomUUID()
      const { offsetX, offsetY } = pasteOffset([item], board.items, item.width + 32, 0)
      await execute(
        {
          type: 'page.add',
          draftOf: source.adopted === false && !source.variantGroupId ? 'standalone' : source.id,
          page: next,
          anchor: { id: source.id, side: 'after' },
          boardPlacement: {
            id: newItemId,
            boardId,
            x: item.x + offsetX,
            y: item.y + offsetY,
            width: item.width,
            height: item.height,
            z: Math.min(100000, Math.max(...board.items.map((entry) => entry.z)) + 1),
          },
        },
        request.revision,
      )
    } else {
      const edit = planTechniqueEdits(
        source,
        request.technique,
        readDirection.value,
        request.beats,
        request.mode,
        request.startId,
        request.step,
      )
      await execute({ ...edit, boardId }, request.revision)
    }
    if (error.value) {
      techniqueFailure.value = error.value
      return
    }
    techniquePicker.value?.close()
    if (newItemId) {
      await nextTick()
      await openComposition?.(newItemId)
    }
    notifyUndo('已应用「' + request.technique.name + '」')
  } catch (failure) {
    techniqueFailure.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    techniqueBusy.value = false
  }
}
const zoom = computed(() => {
  if (!page.value) {
    return 1
  }
  return pagePixelScale(props, page.value)
})

const tools = [
  { id: 'select', key: 'v', label: '选择', icon: MousePointer2 },
  { id: 'panel', key: 'f', label: '画格', icon: PanelsTopLeft },
  { id: 'knife', key: 'k', label: '切分画格', icon: Scissors },
  { id: 'layout', key: 'g', label: '调整版式', icon: LayoutDashboard },
  { id: 'nodes', key: 'n', label: '调整节点', icon: Spline },
  { id: 'balloon', key: 'b', label: '气泡', icon: MessageCircle },
  { id: 'text', key: 't', label: '文字', icon: Type },
  { id: 'region', key: 'l', label: '圈选修稿', icon: Lasso },
  { id: 'annotate', key: 'a', label: '批注', icon: MapPin },
] as const

const availableTools = computed(() =>
  tools.filter((entry) => {
    if (entry.id === 'region') return regionReady.value
    if (entry.id === 'layout') return page.value?.storyboard && visiblePanels.value.length > 0
    if (entry.id === 'knife') {
      return !!activePanel.value
    }
    if (entry.id === 'nodes') {
      return (
        layer.value?.kind === 'panel' ||
        layer.value?.kind === 'balloon' ||
        !!layer.value?.soundCurve ||
        (layer.value?.kind === 'effect' && layer.value.effect === 'action')
      )
    }
    return true
  }),
)

watch([availableTools, () => composition.tool, activeRegion], ([entries]) => {
  if (regionMode.value && regionReady.value) {
    if (composition.tool === 'region-erase' && (!activeRegion.value || activeRegion.value.inverted))
      composition.tool = 'region'
    return
  }
  if (
    (composition.tool === 'breakout' && layer.value?.kind === 'image' && layer.value.parentId) ||
    (composition.tool === 'tone-mask' &&
      layer.value?.kind === 'effect' &&
      layer.value.effect === 'tone')
  ) {
    return
  }
  if (!entries.some((entry) => entry.id === composition.tool)) {
    composition.tool = 'select'
  }
})

watch(regionMode, (on) => {
  if (!pageIsActive.value) return
  if (on) {
    void nextTick(() => root.value?.focus({ preventScroll: true }))
  } else {
    activeRegionId.value = undefined
  }
})

watch(
  () => composition.focusMode,
  (focused, previous) => {
    if (previous && !focused) root.value?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)

function chooseTool(id: CompositionTool): void {
  if (state.value?.busy || !pageIsActive.value) {
    return
  }
  more.value = undefined
  canvas.value?.endTransform()
  canvas.value?.cancelGesture()
  if (id === 'region') startRegion()
  else composition.tool = id
  root.value?.focus({ preventScroll: true })
}

const repairAsset = computed(() =>
  regionReady.value && regionMode.value && activeRegion.value && !activeRegion.value.inverted
    ? state.value?.project.assets.find((a) => a.id === layer.value?.assetId)
    : undefined,
)
const repairing = ref(false)
watch([() => repairAsset.value?.id, () => activeRegion.value?.id, () => layer.value?.id], () => {
  repairing.value = false
})
const canFramePage = computed(
  () =>
    page.value &&
    !page.value.layers.some((entry) => entry.kind === 'panel') &&
    Math.min(page.value.width, page.value.height) - 2 * page.value.margin >= 8,
)
async function framePage() {
  const paper = page.value
  if (
    !canFramePage.value ||
    !paper ||
    !state.value ||
    state.value.busy ||
    canvas.value?.drawingFrame
  )
    return
  const { margin, width, height } = paper
  const frame = newFrame(paper, [margin, margin], width - margin * 2, height - margin * 2)
  frame.readingOrder = 1
  await execute(
    createFrameAction(paper, frame, state.value.project.assets),
    state.value.project.revision,
  )
  if (!error.value && paper.id === composition.pageId) chooseTool('select')
}

function handleKey(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  const target = event.target as HTMLElement
  const typing =
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (composition.templatePreview) composition.templatePreview = undefined
    else if (composition.transforming) canvas.value?.endTransform()
    else if (canvas.value?.cancelGesture()) return
    else if (!typing && composition.tool !== 'select') chooseTool('select')
    else if (typing) {
      if (target instanceof HTMLInputElement && target.type === 'number') {
        target.value = String(composition.splitGap)
      }
      target.blur()
      root.value?.focus({ preventScroll: true })
    } else {
      if (composition.focusMode) emit('focusMode')
      else emit('close')
    }
    return
  }
  if (typing || event.altKey || (state.value?.busy && !selectedAnnotation.value)) {
    return
  }
  const key = event.key.toLowerCase()
  if (regionMode.value && key === 'l' && !event.ctrlKey && !event.metaKey) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat && !canvas.value?.activeGesture) chooseTool('select')
    return
  }
  if (regionMode.value && (event.key === 'Delete' || event.key === 'Backspace')) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) void removeRegion()
    return
  }
  if ((regionMode.value || composition.tool === 'layout') && canvas.value?.activeGesture) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (
    repairAsset.value &&
    key === 'enter' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !target.closest('button, [role="combobox"]')
  ) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat && !composition.activeGesture) repairing.value = true
    return
  }
  if (composition.tool === 'panel' && key === 'enter' && !target.closest('button')) {
    event.preventDefault()
    event.stopPropagation()
    void framePage()
    return
  }
  if (composition.tool === 'knife' && key === 'enter' && !target.closest('button')) {
    event.preventDefault()
    event.stopPropagation()
    void splitBar.value?.confirm()
    return
  }
  if (splitBar.value?.division && !['v', 'k'].includes(key)) return
  if (composition.transforming && key === 'enter') {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.endTransform(true)
    return
  }
  if (event.ctrlKey || event.metaKey) {
    if (key === 't') {
      event.preventDefault()
      event.stopPropagation()
      canvas.value?.beginTransform()
      return
    }
    if (['c', 'v', 'd'].includes(key)) {
      event.preventDefault()
      event.stopPropagation()
      if (key === 'c' && layer.value) {
        copyLayer(layer.value.id)
      } else if (key === 'v') {
        void pasteLayers()
      } else if (key === 'd' && layer.value) {
        void duplicateLayer(layer.value.id)
      }
    }
    return
  }
  if (
    key === 'c' &&
    !event.repeat &&
    !composition.transforming &&
    !composition.templatePreview &&
    page.value &&
    layer.value?.kind === 'image' &&
    layer.value.parentId &&
    layer.value.assetId &&
    !locked.value &&
    isLayerVisible(page.value.layers, layer.value)
  ) {
    event.preventDefault()
    event.stopPropagation()
    composition.framingId = layer.value.id
    return
  }
  if (key === 'r' && canOrder.value && !event.repeat) {
    event.preventDefault()
    event.stopPropagation()
    orderPanels()
    return
  }
  if (
    composition.tool === 'select' &&
    layer.value &&
    /^Arrow(Left|Right|Up|Down)$/u.test(event.key)
  ) {
    event.preventDefault()
    event.stopPropagation()
    const step = event.shiftKey ? 10 : 1
    canvas.value?.nudge(
      (Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')) * step,
      (Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')) * step,
    )
    return
  }
  if (event.key === 'F2' && layer.value && !locked.value) {
    event.preventDefault()
    event.stopPropagation()
    if (!props.layersOpen) {
      emit('toggleLayers')
    }
    renameRequest.value = layer.value.id
    return
  }
  if (
    event.key === 'Enter' &&
    !target.closest('button') &&
    layer.value &&
    ['balloon', 'text'].includes(layer.value.kind) &&
    !locked.value
  ) {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.editLettering(layer.value)
    return
  }
  if (['Delete', 'Backspace'].includes(event.key) && (layer.value || selectedAnnotation.value)) {
    event.preventDefault()
    event.stopPropagation()
    void deleteSelection(props.pageId)
    return
  }
  const active = availableTools.value.find((entry) => entry.key === key)
  if (active) {
    event.preventDefault()
    event.stopPropagation()
    chooseTool(active.id)
  }
}

function inspect(kind: 'text' | 'annotation', id: string) {
  composition.inspectorFocus = { kind, id }
}
// The sidebar and teleported toolbar share the active canvas transaction.
function sessionKey(e: KeyboardEvent) {
  if (
    !pageIsActive.value ||
    e.defaultPrevented ||
    e.isComposing ||
    e.keyCode === 229 ||
    contextMenu.value
  )
    return
  const el = e.target as HTMLElement
  if (el.closest('dialog, [role="combobox"][aria-expanded="true"]')) return
  const outsidePaper = el === document.body || !!el.closest('.composition-sidebar')
  if (!outsidePaper && !el.closest('.board-composition-editor, .composition-controls')) return
  const key = e.key.toLowerCase()
  // Applying a repair removes the button that opened the dialog. Chromium
  // may leave focus on the body, as it also does after saving an edit.
  if (outsidePaper) {
    if (!root.value?.getClientRects().length || document.querySelector('dialog[open]')) return
    if (
      !e.altKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      (key === 'c' || key === 'r' || tools.some((entry) => entry.key === key))
    ) {
      handleKey(e)
      return
    }
  }
  const escape =
    e.key === 'Escape' &&
    (composition.templatePreview || composition.transforming || composition.tool !== 'select')
  const shortcut = (e.ctrlKey || e.metaKey) && key === 't'
  if (escape || shortcut || (composition.transforming && e.key === 'Enter')) handleKey(e)
}
function dragOver(event: DragEvent): void {
  if (event.dataTransfer?.types.some((type) => type === assetMime || type === scriptLineMime)) {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.hoverAsset(event.clientX, event.clientY)
    event.dataTransfer.dropEffect = 'copy'
  }
}

function dropAsset(event: DragEvent): void {
  const script = event.dataTransfer?.getData(scriptLineMime)
  if (script && pageIsActive.value) {
    event.preventDefault()
    event.stopPropagation()
    const hit = canvas.value?.hoverAsset(event.clientX, event.clientY)
    canvas.value?.hoverAsset()
    try {
      const data: unknown = JSON.parse(script)
      if (
        !Array.isArray(data) ||
        data[0] !== props.pageId ||
        typeof data[1] !== 'number' ||
        data[2] !== state.value?.project.revision ||
        !hit
      ) {
        notice.value = !hit ? '请将台词拖到画格内' : '剧本已变更，请重新选择台词'
        return
      }
      void placeScriptLine(data[1], hit, canvas.value?.point(event))
    } catch {
      return
    }
    return
  }
  const id = event.dataTransfer?.getData(assetMime)
  if (!id || !pageIsActive.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  void placeAsset(id, event.clientX, event.clientY)
}

async function placeAsset(
  id: string,
  clientX: number,
  clientY: number,
  viewId?: string,
): Promise<boolean> {
  if (!pageIsActive.value) {
    return false
  }
  const asset = state.value?.project.assets.find((entry) => entry.id === id)
  const panel = canvas.value?.hoverAsset(clientX, clientY)
  canvas.value?.hoverAsset()
  return asset
    ? addAssetLayer(
        asset,
        panel ?? null,
        asset.referenceViews?.find((v) => v.id === viewId),
        undefined,
        canvas.value?.point({ clientX, clientY }),
      )
    : false
}

function hoverAsset(x?: number, y?: number) {
  canvas.value?.hoverAsset(x, y)
}
defineExpose({ placeAsset, hoverAsset })

onMounted(() => {
  root.value?.focus({ preventScroll: true })
  window.addEventListener('keydown', sessionKey, true)
})
onUnmounted(() => window.removeEventListener('keydown', sessionKey, true))
</script>

<template>
  <section
    v-if="pageIsActive"
    ref="root"
    class="board-composition-editor"
    aria-label="画布内构图编辑"
    tabindex="-1"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
    @dragleave="hoverAsset()"
    @dragover="dragOver"
    @drop="dropAsset"
    @keydown="handleKey"
  >
    <PageCanvas
      ref="canvas"
      v-model:tool="composition.tool"
      class="composition-artwork"
      :zoom="zoom"
      :board-zoom="boardZoom"
      :toolbar-host="toolbarHost"
      :show-guides="composition.showGuides"
      :storyboard-guides="storyboardGuides"
      :split-gap="composition.splitGap"
      :division="splitBar?.division"
      @inspect="inspect"
    />

    <Teleport to="body">
      <InkRepairDialog
        v-if="repairing && repairAsset && activeRegion && layer"
        :key="activeRegion.id"
        :page-id="pageId"
        :layer="layer"
        :asset="repairAsset"
        :region="activeRegion"
        @close="repairing = false" />
      <ImageFramingDialog
        v-if="framing && page && state"
        :key="framing.layer.id"
        v-bind="framing"
        :page="page"
        :assets="state.project.assets"
        @close="closeFraming" />
      <PanelOrderDialog
        v-if="composition.orderingPanels && page && state"
        :page="page"
        :direction="readDirection"
        :assets="state.project.assets"
        :initial-id="activePanel?.id"
        @close="closeOrder" />
      <aside
        v-if="composition.focusMode && valueCheck && page"
        class="value-check"
      >
        <button
          title="关闭黑白缩略检查"
          @click="valueCheck = false"
        >
          ×</button
        ><PrintPage
          :page="page"
          view="final"
          show-spine
        /></aside
    ></Teleport>
    <Teleport
      v-if="toolbarHost"
      :to="toolbarHost"
    >
      <RegionBar
        v-if="regionMode && regionReady"
        @repair="repairing = true"
        @close="chooseTool('select')"
        @keydown="handleKey"
      />
      <PanelSplitBar
        v-if="composition.tool === 'knife' && page && activePanel"
        ref="splitBar"
        :page="page"
        :panel="activePanel"
        @close="chooseTool('select')"
        @focus-paper="root?.focus({ preventScroll: true })"
        @keydown="handleKey"
      />
      <div
        v-if="composition.tool === 'layout'"
        class="composition-controls frame-bar layout-bar"
        role="toolbar"
        aria-label="版式调整工具"
        @keydown="handleKey"
        @wheel.stop
      >
        <LayoutDashboard :size="16" />
        <span>拖中点移动格线 · 拖端点调角度 · 按住 Alt 只调整一格</span>
        <button
          type="button"
          class="text-control"
          aria-label="返回选择"
          data-tooltip="返回选择"
          data-shortcut="Esc"
          @click="chooseTool('select')"
        >
          <CircleCheck :size="16" /> 返回选择
        </button>
      </div>
      <div
        v-if="composition.tool === 'panel'"
        class="composition-controls frame-bar"
        role="toolbar"
        aria-label="绘制画格"
        @keydown="handleKey"
        @wheel.stop
      >
        <PanelsTopLeft :size="16" />
        <span v-if="canvas?.drawingFrame"
          >{{ Math.round(canvas.drawingFrame.width) }} ×
          {{ Math.round(canvas.drawingFrame.height) }} px</span
        >
        <span v-else>拖动画格 · 按住 Alt 暂停吸附</span>
        <button
          v-if="canFramePage"
          class="text-control"
          :disabled="state?.busy || !!canvas?.drawingFrame"
          data-tooltip="沿安全边距创建整页画格"
          data-shortcut="Enter"
          @click="framePage"
        >
          按安全框建格
        </button>
        <button
          aria-label="取消绘制画格"
          data-tooltip="取消"
          data-shortcut="Esc"
          @click="chooseTool('select')"
        >
          <X :size="16" />
        </button>
      </div>
      <div
        v-show="
          !canvas?.editingText &&
          !regionMode &&
          !['knife', 'panel', 'layout'].includes(composition.tool)
        "
        class="composition-controls"
        role="toolbar"
        aria-label="构图工具"
        @wheel.stop
        @keydown="handleKey"
      >
        <StoryboardTechniquePicker
          v-if="page && state"
          ref="techniquePicker"
          :page="page"
          :direction="readDirection"
          :selected-panel-id="activePanel?.id"
          :revision="state.project.revision"
          :busy="techniqueBusy || state.busy"
          :failure="techniqueFailure"
          @clear-error="techniqueFailure = ''"
          @apply="applyTechnique"
        />
        <ScriptPlacement :panel="activePanel" />
        <CompositionCreateTools
          :hit="(e, whole) => canvas?.presetHit(e, whole)"
          :clear="() => canvas?.clearPreset()"
          @lettering="canvas?.editLettering($event, true)"
        />
        <button
          data-tooltip="自由变换"
          data-shortcut="Ctrl+T"
          aria-label="自由变换"
          aria-keyshortcuts="Control+t"
          :aria-pressed="composition.transforming"
          :disabled="state?.busy || !layer || locked"
          @click="canvas?.beginTransform()"
        >
          <Scaling :size="16" />
        </button>
        <div
          v-if="composition.transforming"
          class="transform-confirm"
        >
          <button
            class="text-control"
            @click="canvas?.endTransform(true)"
          >
            确认 <kbd>Enter</kbd>
          </button>
          <button
            class="text-control"
            @click="canvas?.endTransform()"
          >
            取消 <kbd>Esc</kbd>
          </button>
        </div>
        <button
          v-for="entry in tools.filter(
            (t) =>
              t.id !== 'balloon' &&
              (t.id !== 'region' || regionReady) &&
              (t.id !== 'layout' || page?.storyboard),
          )"
          :key="entry.id"
          type="button"
          :class="{ 'text-control': entry.id === 'layout' }"
          :aria-label="entry.label"
          :data-tooltip="
            entry.id === 'layout' && !visiblePanels.length ? '先绘制画格' : entry.label
          "
          :data-shortcut="entry.key.toUpperCase()"
          :aria-pressed="composition.tool === entry.id"
          :disabled="state?.busy || !availableTools.includes(entry)"
          @click="chooseTool(entry.id)"
        >
          <component
            :is="entry.icon"
            :size="16"
          />
          <span v-if="entry.id === 'layout'">{{ entry.label }}</span>
        </button>
        <button
          type="button"
          :aria-pressed="layersOpen"
          :aria-label="layersOpen ? '收起图层' : '展开图层'"
          :title="layersOpen ? '收起图层' : '展开图层'"
          @click="emit('toggleLayers')"
        >
          <Layers3 :size="16" />
        </button>
        <button
          :disabled="capturing || state?.busy || composition.transforming"
          :title="capturing ? '正在捕获…' : '捕获构图到画布'"
          aria-label="捕获构图到画布"
          @click="capture"
        >
          <Camera :size="16" />
        </button>
        <button
          aria-label="聚焦精修"
          data-tooltip="聚焦精修"
          :aria-pressed="composition.focusMode"
          @click="emit('focusMode')"
        >
          <Focus :size="16" />
        </button>
        <button
          title="更多操作"
          aria-label="更多操作"
          @click="showMore"
        >
          <Ellipsis :size="16" />
        </button>
        <BoardPopover
          v-if="more"
          v-bind="more"
          label="更多操作"
          @close="more = undefined"
          ><div class="composition-more">
            <button
              v-if="page?.layers.some((item) => item.storyboardTechniques?.length)"
              type="button"
              :aria-pressed="storyboardGuides"
              @click="toggleStoryboardGuides"
            >
              <PanelsTopLeft :size="14" />分镜指引
            </button>
            <button
              :disabled="state?.busy"
              @click="chooseTool('balloon')"
            >
              <MessageCircle :size="14" />绘制气泡 <kbd>B</kbd>
            </button>
            <button
              :disabled="!canOrder"
              @click="orderPanels"
            >
              <ListOrdered :size="14" />画格读序 <kbd>R</kbd>
            </button>
            <button
              :disabled="state?.busy"
              @click="emit('lock')"
            >
              <LockKeyhole :size="14" />锁定漫画页
            </button>
            <template v-if="composition.focusMode"
              ><button
                aria-label="黑白缩略检查"
                title="黑白缩略检查"
                :aria-pressed="valueCheck"
                @click="valueCheck = !valueCheck"
              >
                <Contrast :size="16" />
              </button>
              <button
                aria-label="安全框与出血线"
                data-tooltip="安全框与 3 mm 出血参考线"
                :aria-pressed="composition.showGuides"
                @click="composition.showGuides = !composition.showGuides"
              >
                <ScanLine :size="16" />
              </button>
              <button
                class="text-control"
                @click="emit('frame', true)"
              >
                100%
              </button>
              <button
                class="text-control"
                @click="emit('frame')"
              >
                适配
              </button>
            </template>
          </div></BoardPopover
        >
        <button
          type="button"
          class="finish-composition"
          aria-label="结束构图编辑"
          data-tooltip="完成编辑"
          data-shortcut="Esc"
          @click="emit('close')"
        >
          <CircleCheck :size="16" />
        </button>
      </div>
    </Teleport>
  </section>
</template>

<style scoped lang="less">
.value-check {
  position: fixed;
  right: 18px;
  bottom: 64px;
  width: 106px;
  z-index: 30;
  pointer-events: none;
}

.value-check svg {
  display: block;
  width: 100%;
  height: auto;
  max-height: 152px;
  filter: grayscale(1) contrast(1.5);
}

.value-check button {
  position: absolute;
  right: 0;
  top: -22px;
  height: 22px;
  min-height: 0;
  pointer-events: auto;
}

.board-composition-editor {
  position: relative;
  width: 100%;
  height: 100%;
}

.frame-bar {
  padding-left: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.frame-bar span {
  margin-inline: 6px;
}

.frame-bar .text-control {
  background: var(--surface-raised);
}

.transform-confirm {
  position: absolute;
  top: calc(100% + 4px);
  display: flex;
  gap: 3px;
  padding: 4px;
  white-space: nowrap;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
}

.composition-more {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.composition-more label {
  grid-column: 1 / -1;
}
</style>

<style lang="less">
.composition-controls {
  position: relative;
  display: flex;
  max-width: 100%;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px;
  pointer-events: auto;
  background: var(--surface);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: var(--workspace-radius);
  box-shadow: 0 6px 20px #0005;
  cursor: default;
}

.composition-controls .finish-composition {
  margin-left: 3px;
  color: var(--accent);
  background: var(--accent-soft);
}

.composition-controls .text-control {
  width: auto;
  padding: 0 6px;
}

.composition-controls label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--text-muted);
}

.composition-controls input {
  width: 52px;
}
</style>

<style lang="less">
/* Direct controls also include buttons rendered by child components. */
.composition-controls > button {
  flex: none;
  width: 31px;
  min-height: 30px;
  padding: 0;
  background: transparent;
  border-color: transparent;
}

.composition-controls > button:where(:enabled):hover {
  background: var(--surface-raised);
}

.composition-controls > button:is([aria-pressed='true'], [aria-expanded='true']) {
  color: var(--accent);
  background: var(--accent-soft);
}

.composition-controls > .technique-trigger {
  width: auto;
  padding-inline: 9px;
  color: var(--accent);
  background: var(--accent-soft);
}

@container (width < 700px) {
  .composition-controls > button,
  .composition-controls > .technique-trigger {
    width: 28px;
    padding-inline: 0;
  }

  .technique-trigger span {
    display: none;
  }
}

@container (width < 585px) {
  .composition-controls {
    width: min(100%, 310px);
  }
}
</style>
