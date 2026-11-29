<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { anchoredLayer } from '../../../shared/tail-anchor'
import { annotationHitPanel } from '../../../shared/annotations'
import { defaultTail } from '../../../shared/balloon-geometry'
import { makeLayer, type Layer, type Page } from '../../../shared/model'
import {
  activeRegion,
  createAnnotationAt,
  error,
  execute,
  notice,
  page,
  run,
  selected,
  showAnnotations,
  state,
} from '../editor'
import { draftFrame } from '../../../shared/draft-studio'
import { renderWorkspacePage } from '../print-page'
import LayerVisual from './LayerVisual.vue'
import PanelClips from './PanelClips.vue'
import LayerArtwork from './LayerArtwork.vue'
import AnnotationOverlay from './AnnotationOverlay.vue'
import { isLayerLocked, isLayerVisible } from '../../../shared/layers'
import { layerMenu, openMenu, pasteMenuItem, type MenuItem } from '../context-menu'
import RegionOverlay from './RegionOverlay.vue'
import ShapeHandles from './ShapeHandles.vue'
import { moveShapeHandle, type ShapeHandle } from '../canvas-geometry'
import {
  localPoint,
  panelPoints,
  resizeLayerFromVisibleHandle,
  splitPanel,
  visibleLocalBounds,
  type Point,
} from '../../../shared/panel-geometry'
import { useCanvasViewport } from '../canvas-viewport'

const props = defineProps<{
  tool: string
  zoom: number
  showGuides: boolean
  splitGap: number
  embedded?: boolean
  boardZoom?: number
}>()
const emit = defineEmits<{
  'update:zoom': [value: number]
  'update:tool': [value: string]
  'hand-active': [value: boolean]
}>()

const canvas = ref<SVGSVGElement>()
const viewport = ref<HTMLElement>()
const navigation = useCanvasViewport(
  viewport,
  () => props.zoom,
  () => props.tool,
  (value) => emit('update:zoom', value),
  !props.embedded,
)
watch(navigation.hand, (value) => emit('hand-active', value), { immediate: true })

const preview = ref<Layer>()
let moveFrame = 0
let pendingMove: PointerEvent | undefined

const gesture = ref<{
  mode: string
  pageId: string
  startX: number
  startY: number
  layer?: Layer
  revision: number
  handle?: ShapeHandle
  resizeHandle?: 'nw' | 'ne' | 'se' | 'sw'
  end?: Point
}>()

const layers = computed(() => {
  if (!page.value || !state.value) {
    return []
  }
  if (!preview.value) {
    return page.value.layers
  }
  const next = {
    ...page.value,
    layers: page.value.layers.map((l) => (l.id === preview.value?.id ? preview.value : l)),
  }
  return next.layers.map((l) => anchoredLayer(next, state.value!.project.assets, l))
})

const selection = computed(() =>
  preview.value
    ? (layers.value.find((l) => l.id === preview.value?.id) ?? preview.value)
    : selected.value,
)
const selectionBounds = computed(() =>
  selection.value && selection.value.kind !== 'group'
    ? visibleLocalBounds(selection.value)
    : undefined,
)
const selectionHandles = computed(() => {
  const b = selectionBounds.value
  if (!b) {
    return []
  }
  return [
    { id: 'nw' as const, x: b.minX, y: b.minY, cursor: 'nwse-resize' },
    { id: 'ne' as const, x: b.maxX, y: b.minY, cursor: 'nesw-resize' },
    { id: 'se' as const, x: b.maxX, y: b.maxY, cursor: 'nwse-resize' },
    { id: 'sw' as const, x: b.minX, y: b.maxY, cursor: 'nesw-resize' },
  ]
})
const panels = computed(() => layers.value.filter((layer) => layer.kind === 'panel'))
const svgWidth = computed(() => (page.value?.width ?? 1200) * props.zoom)
const svgHeight = computed(() => (page.value?.height ?? 1800) * props.zoom)
const interactionZoom = computed(() => props.zoom * (props.boardZoom ?? 1))
const clipPrefix = computed(() => (props.embedded ? `inline-${page.value?.id}-` : 'clip-'))

function point(event: MouseEvent | PointerEvent): DOMPoint {
  const matrix = canvas.value?.getScreenCTM()
  if (!matrix) {
    return new DOMPoint()
  }
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
}

function flushMove(): void {
  cancelAnimationFrame(moveFrame)
  moveFrame = 0
  if (pendingMove) {
    applyMove(pendingMove)
  }
  pendingMove = undefined
}

function move(event: PointerEvent): void {
  if (!gesture.value) {
    return
  }
  if (gesture.value.mode === 'draw') {
    applyMove(event)
    return
  }
  pendingMove = event
  if (!moveFrame) {
    moveFrame = requestAnimationFrame(flushMove)
  }
}

function menu(event: MouseEvent): void {
  const paperPt = point(event)
  const insidePaper =
    !!page.value &&
    paperPt.x >= 0 &&
    paperPt.y >= 0 &&
    paperPt.x <= page.value.width &&
    paperPt.y <= page.value.height

  const annotationItems: MenuItem[] = insidePaper
    ? [
        {
          label: '在此添加修图批注（局部 Mask）',
          shortcut: 'A',
          disabled: !!state.value?.busy,
          run: () => void createAnnotationAt(paperPt.x, paperPt.y, { mode: 'local' }),
        },
        {
          label: '为此格添加整格重绘批注',
          disabled: !!state.value?.busy,
          run: () => void createAnnotationAt(paperPt.x, paperPt.y, { mode: 'whole-panel' }),
        },
      ]
    : []

  const id = (event.target as Element).closest('[data-layer]')?.getAttribute('data-layer')
  const layer = page.value?.layers.find((entry) => entry.id === id)
  if (layer) {
    if (selected.value?.id !== layer.id) {
      void execute({ type: 'selection.set', id: layer.id })
    }
    openMenu(event, [...annotationItems, ...layerMenu(layer)])
  } else {
    openMenu(event, [
      ...annotationItems,
      pasteMenuItem(),
      ...(!props.embedded
        ? [
            { label: '适合窗口', shortcut: 'Ctrl+0', run: navigation.fit },
            { label: '实际大小 · 100%', shortcut: 'Ctrl+1', run: () => navigation.setZoom(1) },
            { label: '抓手工具', shortcut: 'H', run: () => emit('update:tool', 'hand') },
          ]
        : []),
      { label: '选择工具', shortcut: 'V', run: () => emit('update:tool', 'select') },
    ])
  }
}

async function placeText(kind: 'text' | 'balloon', targetPage: Page, position: DOMPoint) {
  const width = Math.min(260, targetPage.width * 0.75)
  const height = Math.min(142, targetPage.height * 0.5)
  const layer = makeLayer(kind, {
    x: Math.max(0, Math.min(targetPage.width - width, position.x - width / 2)),
    y: Math.max(0, Math.min(targetPage.height - height, position.y - height / 2)),
    width,
    height,
    fontSize: Math.min(28, width / 7),
    text: kind === 'balloon' ? '输入对白' : '输入文字',
    ...(kind === 'balloon'
      ? { balloonStyle: 'organic', tails: [defaultTail()], autoFit: true, textPadding: 14 }
      : { fill: 'none', strokeWidth: 0 }),
  })
  emit('update:tool', 'select')
  await execute({ type: 'layer.add', pageId: targetPage.id, layer })
}

function down(event: PointerEvent, layer?: Layer, resize = false): void {
  if (event.button !== 0 || !state.value || state.value.busy || !canvas.value || !page.value) {
    return
  }
  event.stopPropagation()
  const location = point(event)
  if (props.tool === 'text' || props.tool === 'balloon') {
    void placeText(props.tool, page.value, location)
    return
  }
  canvas.value.setPointerCapture(event.pointerId)
  window.chiyo.setEditing(true)

  const currentPageId = page.value.id

  if (props.tool === 'annotate') {
    gesture.value = {
      mode: 'annotate',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      end: [location.x, location.y],
      revision: state.value.project.revision,
    }
    return
  }

  if (props.tool === 'pen' || props.tool === 'white') {
    const stroke = makeLayer('stroke', {
      x: 0,
      y: 0,
      width: page.value.width,
      height: page.value.height,
      stroke: props.tool === 'white' ? '#ffffff' : '#171717',
      strokeWidth: props.tool === 'white' ? 18 : 4,
      points: [[location.x, location.y]],
    })
    preview.value = stroke
    gesture.value = {
      mode: 'draw',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      layer: stroke,
      revision: state.value.project.revision,
    }
    return
  }

  if (props.tool === 'panel') {
    const hasUnderlay =
      !!page.value.approvedDraft ||
      page.value.layers.some((entry) => entry.kind === 'image' && !entry.parentId)
    const panel = makeLayer('panel', {
      x: location.x,
      y: location.y,
      width: 8,
      height: 8,
      ...(hasUnderlay ? { fill: 'none' } : {}),
    })
    preview.value = panel
    gesture.value = {
      mode: 'create',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      layer: panel,
      revision: state.value.project.revision,
    }
    return
  }

  if (props.tool === 'knife') {
    const target =
      layer?.kind === 'panel'
        ? layer
        : (page.value.layers.find((entry) => entry.id === layer?.parentId) ??
          (selected.value?.kind === 'panel' ? selected.value : undefined))
    if (!target || isLayerLocked(page.value.layers, target)) {
      notice.value = '请先选择一个未锁定的漫画格，再拖动切线'
      window.chiyo.setEditing(false)
      return
    }
    preview.value = JSON.parse(JSON.stringify(target))
    gesture.value = {
      mode: 'knife',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      end: [location.x, location.y],
      layer: JSON.parse(JSON.stringify(target)),
      revision: state.value.project.revision,
    }
    return
  }

  if (!layer) {
    void execute({ type: 'selection.set', id: null })
    window.chiyo.setEditing(false)
    return
  }
  if (selected.value?.id !== layer.id) {
    void execute({ type: 'selection.set', id: layer.id })
  }
  if (isLayerLocked(page.value.layers, layer)) {
    window.chiyo.setEditing(false)
    return
  }
  if (props.tool === 'nodes') {
    window.chiyo.setEditing(false)
    return
  }
  gesture.value = {
    mode: resize ? 'resize' : 'move',
    pageId: currentPageId,
    startX: location.x,
    startY: location.y,
    layer: JSON.parse(JSON.stringify(layer)),
    revision: state.value.project.revision,
  }
  preview.value = JSON.parse(JSON.stringify(layer))
}

function beginVisibleResize(
  event: PointerEvent,
  layer: Layer,
  handle: 'nw' | 'ne' | 'se' | 'sw',
): void {
  if (
    !page.value ||
    !state.value ||
    state.value.busy ||
    event.button !== 0 ||
    isLayerLocked(page.value.layers, layer)
  ) {
    return
  }
  event.stopPropagation()
  canvas.value?.setPointerCapture(event.pointerId)
  window.chiyo.setEditing(true)
  const location = point(event)
  const snapshot: Layer = JSON.parse(JSON.stringify(layer))
  gesture.value = {
    mode: 'visible-resize',
    pageId: page.value.id,
    resizeHandle: handle,
    layer: snapshot,
    startX: location.x,
    startY: location.y,
    revision: state.value.project.revision,
  }
  preview.value = JSON.parse(JSON.stringify(layer))
}

function handleDown(event: PointerEvent, handle: ShapeHandle): void {
  if (
    !selection.value ||
    !page.value ||
    !state.value ||
    state.value.busy ||
    event.button !== 0 ||
    isLayerLocked(page.value.layers, selection.value)
  ) {
    return
  }
  event.stopPropagation()
  canvas.value?.setPointerCapture(event.pointerId)
  window.chiyo.setEditing(true)
  const location = point(event)
  const layer: Layer = JSON.parse(JSON.stringify(selection.value))
  gesture.value = {
    mode: 'handle',
    pageId: page.value.id,
    handle,
    layer,
    startX: location.x,
    startY: location.y,
    revision: state.value.project.revision,
  }
  preview.value = JSON.parse(JSON.stringify(layer))
}

function applyMove(event: PointerEvent): void {
  const current = gesture.value
  if (!current) {
    return
  }
  const location = point(event)
  if (current.mode === 'annotate') {
    current.end = [location.x, location.y]
    return
  }
  if (!preview.value || !current.layer) {
    return
  }
  const deltaX = location.x - current.startX
  const deltaY = location.y - current.startY
  if (current.mode === 'knife') {
    let end: Point = [location.x, location.y]
    if (event.shiftKey) {
      end =
        Math.abs(deltaX) > Math.abs(deltaY)
          ? [location.x, current.startY]
          : [current.startX, location.y]
    }
    current.end = end
  } else if (current.mode === 'handle' && current.handle) {
    Object.assign(
      preview.value,
      moveShapeHandle(current.layer, current.handle, [location.x, location.y]),
    )
  } else if (current.mode === 'draw') {
    if (preview.value.points.length < 4999) {
      preview.value.points.push([location.x, location.y])
    }
  } else if (current.mode === 'create') {
    preview.value.x = Math.min(current.startX, location.x)
    preview.value.y = Math.min(current.startY, location.y)
    preview.value.width = Math.max(8, Math.abs(deltaX))
    preview.value.height = Math.max(8, Math.abs(deltaY))
  } else if (current.mode === 'visible-resize' && current.resizeHandle) {
    Object.assign(
      preview.value,
      resizeLayerFromVisibleHandle(current.layer, current.resizeHandle, [location.x, location.y]),
    )
  } else if (current.mode === 'resize') {
    preview.value.width = Math.max(8, current.layer.width + deltaX)
    preview.value.height = Math.max(8, current.layer.height + deltaY)
  } else {
    preview.value.x = Math.round(current.layer.x + deltaX)
    preview.value.y = Math.round(current.layer.y + deltaY)
  }
}

async function up(event: PointerEvent): Promise<void> {
  flushMove()
  const current = gesture.value
  const result = preview.value
  if (!current) {
    return
  }
  gesture.value = undefined
  if (canvas.value?.hasPointerCapture(event.pointerId)) {
    canvas.value.releasePointerCapture(event.pointerId)
  }

  if (current.mode === 'annotate' && page.value) {
    const endX = current.end?.[0] ?? current.startX
    const endY = current.end?.[1] ?? current.startY
    const dx = Math.abs(endX - current.startX)
    const dy = Math.abs(endY - current.startY)
    const cx = (current.startX + endX) / 2
    const cy = (current.startY + endY) / 2
    if (dx > 16 && dy > 16) {
      const hit = annotationHitPanel(page.value, cx, cy)
      if (hit) {
        const corners: Point[] = [
          [current.startX, current.startY],
          [endX, current.startY],
          [endX, endY],
          [current.startX, endY],
        ]
        const locals = corners.map((corner) => localPoint(hit.panel, corner))
        const xs = locals.map(([lx]) => Math.min(1, Math.max(0, lx / hit.panel.width)))
        const ys = locals.map(([, ly]) => Math.min(1, Math.max(0, ly / hit.panel.height)))
        const rx = Math.min(...xs)
        const ry = Math.min(...ys)
        const rw = Math.min(1 - rx, Math.max(0.05, Math.max(...xs) - rx))
        const rh = Math.min(1 - ry, Math.max(0.05, Math.max(...ys) - ry))
        await createAnnotationAt(cx, cy, {
          mode: 'local',
          shape: 'rect',
          rect: [rx, ry, rw, rh],
          panelId: hit.panel.id,
        })
      } else {
        const rx = Math.min(current.startX, endX) / page.value.width
        const ry = Math.min(current.startY, endY) / page.value.height
        const rw = Math.min(1 - rx, Math.max(0.05, dx / page.value.width))
        const rh = Math.min(1 - ry, Math.max(0.05, dy / page.value.height))
        await createAnnotationAt(cx, cy, {
          mode: 'local',
          shape: 'rect',
          rect: [Math.max(0, rx), Math.max(0, ry), rw, rh],
          panelId: null,
        })
      }
    } else {
      await createAnnotationAt(current.startX, current.startY, { mode: 'local', shape: 'circle' })
    }
    emit('update:tool', 'select')
    window.chiyo.setEditing(false)
    return
  }

  if (!result || !current.layer) {
    preview.value = undefined
    window.chiyo.setEditing(false)
    return
  }

  if (current.mode === 'knife' && current.end) {
    const from: Point = [current.startX, current.startY]
    await run(async () => {
      splitPanel(current.layer!, from, current.end!, props.splitGap)
      await execute({
        type: 'panel.split',
        pageId: current.pageId,
        id: current.layer!.id,
        newPanelId: crypto.randomUUID(),
        from,
        to: current.end!,
        gap: props.splitGap,
        childIds: Object.fromEntries(
          (page.value?.layers ?? [])
            .filter((entry) => entry.parentId === current.layer!.id)
            .map((entry) => [entry.id, crypto.randomUUID()]),
        ),
      })
    })
  } else if (current.mode === 'handle') {
    if (JSON.stringify(current.layer) !== JSON.stringify(result)) {
      await execute({
        type: 'layer.update',
        pageId: current.pageId,
        id: result.id,
        patch: {
          shape: result.shape,
          vertices: result.vertices,
          outline: result.outline,
          tails: result.tails,
          lobes: result.lobes,
        },
      })
    }
  } else if (current.mode === 'draw' || current.mode === 'create') {
    if (current.mode === 'draw') {
      const xs = result.points.map((entry) => entry[0])
      const ys = result.points.map((entry) => entry[1])
      result.x = Math.min(...xs)
      result.y = Math.min(...ys)
      result.width = Math.max(8, Math.max(...xs) - result.x)
      result.height = Math.max(8, Math.max(...ys) - result.y)
      result.points = result.points.map(([x, y]) => [x - result.x, y - result.y])
    }
    const draftAsset =
      current.mode === 'create' && page.value?.approvedDraft
        ? state.value?.project.assets.find((a) => a.id === page.value?.approvedDraft?.assetId)
        : undefined
    if (draftAsset && page.value) {
      const left = Math.max(
        0,
        Math.min(draftAsset.width - 8, (result.x / page.value.width) * draftAsset.width),
      )
      const top = Math.max(
        0,
        Math.min(draftAsset.height - 8, (result.y / page.value.height) * draftAsset.height),
      )
      const right = Math.max(
        left + 8,
        Math.min(
          draftAsset.width,
          ((result.x + result.width) / page.value.width) * draftAsset.width,
        ),
      )
      const bottom = Math.max(
        top + 8,
        Math.min(
          draftAsset.height,
          ((result.y + result.height) / page.value.height) * draftAsset.height,
        ),
      )
      const frame = draftFrame(
        [
          [left, top],
          [right, top],
          [right, bottom],
          [left, bottom],
        ],
        crypto.randomUUID(),
      )
      await execute({
        type: 'draft.cut',
        pageId: current.pageId,
        panelId: crypto.randomUUID(),
        frame,
      })
    } else {
      await execute({ type: 'layer.add', pageId: current.pageId, layer: result })
    }
    if (current.mode === 'create') {
      emit('update:tool', 'select')
    }
  } else if (JSON.stringify(current.layer) !== JSON.stringify(result)) {
    await execute({
      type: 'layer.update',
      pageId: current.pageId,
      id: result.id,
      patch: { x: result.x, y: result.y, width: result.width, height: result.height },
    })
  }
  preview.value = undefined
  window.chiyo.setEditing(false)
}

function cancel(): void {
  cancelAnimationFrame(moveFrame)
  moveFrame = 0
  pendingMove = undefined
  window.chiyo.setEditing(false)
  gesture.value = undefined
  preview.value = undefined
}

function cancelGesture(): boolean {
  if (!gesture.value) {
    return false
  }
  cancel()
  return true
}

async function exportPage(): Promise<void> {
  await run(async () => {
    const image = await renderWorkspacePage(state.value?.project.pages, page.value?.id)
    const path = await window.chiyo.exportPng(image)
    if (path) {
      notice.value = `已导出：${path}`
    }
  })
}

function escape(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    cancel()
  }
}

onMounted(() => {
  if (props.embedded) {
    return
  }
  window.chiyoFrontendError = () => error.value
  window.chiyoCanvasPoints = (points) => {
    const matrix = canvas.value?.getScreenCTM()
    const bounds = viewport.value?.getBoundingClientRect()
    if (!matrix || !bounds) {
      throw new Error('画布未就绪')
    }
    const projected = points.map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
    if (
      projected.some(
        (p) =>
          p.x < bounds.left + 1 ||
          p.x > bounds.right - 1 ||
          p.y < bounds.top + 1 ||
          p.y > bounds.bottom - 1,
      )
    ) {
      throw new Error('坐标不在可见画布内，请先适合窗口或调整缩放')
    }
    return projected.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
  }
  window.addEventListener('keydown', escape)
})

onUnmounted(() => {
  cancel()
  window.removeEventListener('keydown', escape)
})

defineExpose({ fit: navigation.fit, setZoom: navigation.setZoom, exportPage, cancelGesture })
</script>

<template>
  <div
    ref="viewport"
    class="canvas-viewport"
    :class="{
      drawing: tool !== 'select',
      'hand-tool': navigation.hand.value,
      panning: !!navigation.pan.value,
      'embedded-viewport': embedded,
    }"
    @pointerdown.capture="navigation.beginPan"
    @pointermove="navigation.movePan"
    @pointerup="navigation.endPan"
    @pointercancel="navigation.endPan"
    @lostpointercapture="navigation.endPan"
    @auxclick.middle.prevent
    @contextmenu="menu"
  >
    <div
      v-if="page"
      class="paper-wrap"
      :style="{
        width: `${svgWidth}px`,
        height: `${svgHeight}px`,
        transform: embedded ? 'translate(-50%, -50%)' : navigation.paperTransform.value,
      }"
    >
      <svg
        ref="canvas"
        class="page-canvas"
        :width="svgWidth"
        :height="svgHeight"
        :viewBox="`0 0 ${page.width} ${page.height}`"
        aria-label="漫画页面画布"
        @pointerdown="down($event)"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="cancel"
      >
        <rect
          :width="page.width"
          :height="page.height"
          fill="#ffffff"
        />
        <PanelClips
          :panels="panels"
          :prefix="clipPrefix"
        />
        <rect
          v-if="showGuides"
          data-editor-only="true"
          :x="page.margin"
          :y="page.margin"
          :width="page.width - page.margin * 2"
          :height="page.height - page.margin * 2"
          fill="none"
          stroke="#d49ca6"
          stroke-width="1"
          stroke-dasharray="8 8"
          pointer-events="none"
        />
        <LayerArtwork
          :layers="layers"
          :clip-prefix="clipPrefix"
          interactive
          @down="down"
        />
        <LayerVisual
          v-if="preview && (gesture?.mode === 'create' || gesture?.mode === 'draw')"
          :layer="preview"
          data-editor-only="true"
        />
        <RegionOverlay
          v-if="selection?.kind === 'image' && activeRegion"
          :layer="selection"
          :points="activeRegion.points"
          :holes="activeRegion.holes"
          :inverted="activeRegion.inverted"
          :zoom="interactionZoom"
        />
        <ShapeHandles
          v-if="
            selection &&
            tool === 'nodes' &&
            isLayerVisible(layers, selection) &&
            !isLayerLocked(layers, selection)
          "
          :layer="selection"
          :zoom="interactionZoom"
          @down="handleDown"
        />
        <rect
          v-if="gesture?.mode === 'annotate' && gesture.end"
          data-editor-only="true"
          :x="Math.min(gesture.startX, gesture.end[0])"
          :y="Math.min(gesture.startY, gesture.end[1])"
          :width="Math.max(2, Math.abs(gesture.end[0] - gesture.startX))"
          :height="Math.max(2, Math.abs(gesture.end[1] - gesture.startY))"
          fill="#e87ca0"
          fill-opacity="0.2"
          stroke="#e87ca0"
          :stroke-width="2 / interactionZoom"
          :stroke-dasharray="`${6 / interactionZoom} ${4 / interactionZoom}`"
          pointer-events="none"
        />
        <g
          v-if="gesture?.mode === 'knife' && gesture.end"
          data-editor-only="true"
          pointer-events="none"
        >
          <line
            :x1="gesture.startX"
            :y1="gesture.startY"
            :x2="gesture.end[0]"
            :y2="gesture.end[1]"
            stroke="#ffffff"
            :stroke-width="splitGap"
            opacity="0.75"
          />
          <line
            :x1="gesture.startX"
            :y1="gesture.startY"
            :x2="gesture.end[0]"
            :y2="gesture.end[1]"
            stroke="#d86c93"
            :stroke-width="1.5 / interactionZoom"
            :stroke-dasharray="`${5 / interactionZoom} ${5 / interactionZoom}`"
          />
        </g>
        <g
          v-if="
            selection &&
            selectionBounds &&
            selection.kind !== 'group' &&
            isLayerVisible(layers, selection) &&
            tool === 'select'
          "
          :transform="`translate(${selection.x} ${selection.y}) rotate(${selection.rotation} ${selection.width / 2} ${selection.height / 2})`"
          data-editor-only="true"
        >
          <polygon
            v-if="selection.kind === 'panel'"
            :points="panelPoints(selection)"
            fill="none"
            stroke="#e87ca0"
            :stroke-width="2 / interactionZoom"
            pointer-events="none"
          />
          <rect
            :x="selectionBounds.minX"
            :y="selectionBounds.minY"
            :width="selectionBounds.width"
            :height="selectionBounds.height"
            fill="none"
            stroke="#db7690"
            :stroke-width="(selection.kind === 'panel' ? 1 : 1.5) / interactionZoom"
            :stroke-dasharray="
              selection.kind === 'panel'
                ? `${5 / interactionZoom} ${4 / interactionZoom}`
                : undefined
            "
            pointer-events="none"
          />
          <template v-if="!isLayerLocked(layers, selection)">
            <rect
              v-for="handle in selectionHandles"
              :key="handle.id"
              :x="handle.x - 5 / interactionZoom"
              :y="handle.y - 5 / interactionZoom"
              :width="10 / interactionZoom"
              :height="10 / interactionZoom"
              fill="#ffffff"
              stroke="#db7690"
              :stroke-width="1.2 / interactionZoom"
              :style="{ cursor: handle.cursor }"
              @pointerdown="beginVisibleResize($event, selection, handle.id)"
            />
          </template>
        </g>
        <AnnotationOverlay
          v-if="showAnnotations && page.annotations?.length"
          :page="page"
          :layers="layers"
          :zoom="interactionZoom"
          :svg="canvas"
        />
      </svg>
    </div>
  </div>
</template>

<style scoped lang="less">
.embedded-viewport {
  overflow: clip;
  width: 100%;
  height: 100%;
  background: transparent;
}

.embedded-viewport .paper-wrap {
  box-shadow: none;
}
</style>
