<script setup lang="ts">
import { layoutBalloonText } from '../balloon-text'
import { fontFamily, fontWeight } from '../../../shared/manga-fonts'
import { cloneEditorSnapshot } from '../editor'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, toRaw, watch } from 'vue'
import { reframedMask } from '../../../shared/breakout'
import { resolvedArtwork } from '../../../shared/layers'
import { sharedGutters, adjustGutter, type SharedGutter } from '../../../shared/shared-gutter'
import { imageViewport } from '../../../shared/regions'
import { annotationHitPanel } from '../../../shared/annotations'
import { defaultMotion, motionPath } from '../../../shared/motion-lines'
import { LockKeyhole } from 'lucide-vue-next'
import { dialoguePath, profiledBalloon } from '../../../shared/lettering'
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
  selectAnnotation,
  showAnnotations,
  state,
} from '../editor'
import { bindingEdge, spineGuide as paperSpineGuide } from '../../../shared/book-spreads'
import { draftFrame } from '../../../shared/draft-studio'
import LayerVisual from './LayerVisual.vue'
import BreakoutEditor from './BreakoutEditor.vue'
import ArtworkSurface from './ArtworkSurface.vue'
import AnnotationOverlay from './AnnotationOverlay.vue'
import { isLayerLocked, isLayerVisible } from '../../../shared/layers'
import { layerMenu, openMenu, pasteMenuItem, type MenuItem } from '../context-menu'
import RegionOverlay from './RegionOverlay.vue'
import ShapeHandles from './ShapeHandles.vue'
import { moveShapeHandle, type ShapeHandle } from '../canvas-geometry'
import {
  localPoint,
  area,
  panelPoints,
  resizeLayerFromVisibleHandle,
  splitPanel,
  visibleLocalBounds,
  type ResizeHandle,
  type Point,
} from '../../../shared/panel-geometry'
import { buildTemplatePanels } from '../../../shared/panel-templates'
import { applyTemplate } from '../../../shared/panel-actions'
import {
  startTransform,
  transformedLayers,
  transformAction,
  type TransformSession,
} from '../../../shared/free-transform'
import { composition, type CompositionTool } from '../board/composition-context'

const props = defineProps<{
  tool: CompositionTool
  zoom: number
  showGuides: boolean
  storyboardGuides?: boolean
  splitGap: number
  boardZoom?: number
}>()
const emit = defineEmits<{
  inspect: [kind: 'text' | 'annotation', id: string]
  'update:tool': [value: CompositionTool]
}>()

const annotationOverlay = ref<InstanceType<typeof AnnotationOverlay>>()
const canvas = ref<SVGSVGElement>()
const viewport = ref<HTMLElement>()
const preview = ref<Layer>()
const dialogueInput = ref<HTMLTextAreaElement>()
const editingText = ref<{
  pageId: string
  layerId: string
  lobe?: number
  original: string
  text: string
}>()
const editedBalloon = computed(() => {
  const edit = editingText.value
  const target = page.value?.layers.find((layer) => layer.id === edit?.layerId)
  if (!edit || edit.pageId !== page.value?.id || !target) {
    return
  }
  if (edit.lobe === undefined) {
    return { ...target, text: edit.text }
  }
  return {
    ...target,
    lobes: target.lobes?.map((lobe, index) =>
      index === edit.lobe ? { ...lobe, text: edit.text } : lobe,
    ),
  }
})
const inputBox = computed(() => {
  const layer = editedBalloon.value
  const edit = editingText.value
  if (!layer || !edit) {
    return
  }
  const lobe = edit.lobe === undefined ? undefined : layer.lobes?.[edit.lobe]
  const box = layoutBalloonText(
    layer,
    (lobe?.width ?? 1) * layer.width,
    (lobe?.height ?? 1) * layer.height,
    edit.text,
  )
  // Leave room for the native caret and CJK font metrics at a column break.
  const allowance = layer.vertical ? Math.min(box.top, box.size * 0.3) : 0
  const blockExtent = layer.vertical ? box.usableWidth : box.usableHeight
  return {
    ...box,
    x: (lobe?.x ?? 0) * layer.width + box.left,
    y: (lobe?.y ?? 0) * layer.height + box.top - allowance,
    inputHeight: Math.max(box.size * 1.4, box.usableHeight + 2 * allowance),
    blockPadding: Math.max(0, (blockExtent - box.lines.length * box.lineHeight) / 2 - 1),
  }
})
function finishText(commit: boolean) {
  const edit = editingText.value
  // A pointer outside can arrive before the IME's final compositionend event.
  const text = dialogueInput.value?.value ?? edit?.text
  editingText.value = undefined
  if (!commit || !edit || text === undefined || edit.original === text) {
    return
  }
  void execute(() => {
    const targetPage = state.value?.project.pages.find((entry) => entry.id === edit.pageId)
    const layer = targetPage?.layers.find((entry) => entry.id === edit.layerId)
    if (!targetPage || !layer || isLayerLocked(targetPage.layers, layer)) {
      return
    }
    const current = edit.lobe === undefined ? layer.text : layer.lobes?.[edit.lobe]?.text
    if (current !== edit.original) {
      throw new Error('对白已变更，请重新打开气泡编辑')
    }
    const patch =
      edit.lobe === undefined
        ? { text }
        : {
            lobes: layer.lobes?.map((lobe, index) =>
              index === edit.lobe ? { ...lobe, text } : lobe,
            ),
          }
    return { type: 'layer.update', pageId: targetPage.id, id: layer.id, patch }
  })
}
function dialogueKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) {
    event.preventDefault()
    finishText(event.key === 'Enter')
    viewport.value
      ?.closest<HTMLElement>('.board-composition-editor')
      ?.focus({ preventScroll: true })
  }
}
watch(
  () => editingText.value?.layerId,
  (id, _, cleanup) => {
    if (!id) {
      return
    }
    function outside(event: PointerEvent) {
      if (!dialogueInput.value?.contains(event.target as Node)) {
        finishText(true)
      }
    }
    window.addEventListener('pointerdown', outside, true)
    cleanup(() => window.removeEventListener('pointerdown', outside, true))
  },
)
watch([() => page.value?.id, () => props.tool], () => finishText(false))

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
  resizeHandle?: ResizeHandle | 'rotate'
  pointerStart?: Point
  moving?: boolean
  gutter?: SharedGutter
  delta?: number
  end?: Point
  maskPoints?: Point[]
}>()

const gutterLayers = ref<Layer[]>()
const session = shallowRef<TransformSession>()
const draft = ref<Layer>()
let transformRevision = 0
const templateFrames = computed(() => {
  const p = page.value
  const t = composition.templatePreview
  if (!p || !t || t.pageId !== p.id) return []
  return buildTemplatePanels(p, t.templateId, {
    gap: props.splitGap,
    gutterH: t.gutterH,
    gutterV: t.gutterV,
  }).map((frame) => makeLayer('panel', frame))
})
const mappedPreview = computed(() => {
  const p = page.value
  const t = composition.templatePreview
  if (!p || !t || t.pageId !== p.id || t.mode !== 'remap') return
  const copy = cloneEditorSnapshot(p)
  applyTemplate(copy, { type: 'panel.apply-template', ...t, gap: props.splitGap })
  return copy.layers
})
const layers = computed(() => {
  if (!page.value || !state.value) return []
  let source = mappedPreview.value ?? page.value.layers
  if (gesture.value?.gutter && gutterLayers.value) source = gutterLayers.value
  else if (session.value && draft.value) {
    const updates = new Map(
      transformedLayers(session.value, preview.value ?? draft.value).map((l) => [l.id, l]),
    )
    source = source.map((l) => updates.get(l.id) ?? l)
  } else if (preview.value)
    source = source.map((l) => (l.id === preview.value?.id ? preview.value : l))
  const balloon = editedBalloon.value
  if (balloon) {
    source = source.map((layer) => (layer.id === balloon.id ? balloon : layer))
  }
  return resolvedArtwork({ ...page.value, layers: source }, state.value.project.assets, 'final')
})

const selection = computed(() => {
  if (session.value) return preview.value ?? draft.value
  const id = preview.value?.id ?? selected.value?.id
  return layers.value.find((l) => l.id === id) ?? preview.value ?? selected.value
})
const locked = computed(
  () => !!(page.value && selected.value && isLayerLocked(page.value.layers, selected.value)),
)
function beginTransform() {
  composition.transforming = true
}
function prepareTransform() {
  if (!page.value || !selected.value || !state.value || state.value.busy) return
  const next = startTransform(toRaw(page.value.layers), selected.value.id)
  if (!next) return
  cancel()
  framing.value = undefined
  composition.templatePreview = undefined
  emit('update:tool', 'select')
  session.value = next
  draft.value = next.draft
  transformRevision = state.value.project.revision
  viewport.value?.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
}
function endTransform(commit = false) {
  if (!session.value) return
  flushMove()
  const current = session.value
  current.draft = preview.value ?? draft.value ?? current.original
  const action = commit && page.value ? transformAction(current, page.value.id) : undefined
  composition.transforming = false
  if (action) void execute(action, transformRevision)
}
watch(
  () => composition.transforming,
  (active) => {
    if (active) {
      prepareTransform()
      if (!session.value) composition.transforming = false
    } else if (session.value) {
      session.value = undefined
      draft.value = undefined
      cancel()
    }
  },
  { flush: 'sync' },
)
watch([() => selected.value?.id, () => page.value?.id, () => props.tool, locked], () => {
  if (selected.value?.id !== framing.value || props.tool !== 'select' || locked.value)
    framing.value = undefined
  if (
    session.value &&
    (selected.value?.id !== session.value.original.id || locked.value || props.tool !== 'select')
  )
    endTransform()
})
// Draft artwork can still be inspected from the layer tree without entering the final render.
const selectedDraft = computed(() =>
  selection.value &&
  !layers.value.some((l) => l.id === selection.value?.id) &&
  !gesture.value?.mode &&
  selection.value.draft
    ? selection.value
    : undefined,
)
const selectionBounds = computed(() =>
  selection.value ? visibleLocalBounds(selection.value) : undefined,
)
const inkBounds = ref<DOMRect>()
watch(
  [selection, canvas, () => props.tool, () => composition.transforming],
  () => {
    const l = selection.value
    inkBounds.value = undefined
    if (!l || composition.transforming || !['text', 'effect'].includes(l.kind)) return
    const visual = canvas.value?.querySelector<SVGGElement>(`[data-layer="${l.id}"] > g > g`)
    if (visual) inkBounds.value = visual.getBBox()
  },
  { flush: 'post' },
)
const selectionHandles = computed(() => {
  const b = selectionBounds.value
  if (!b) {
    return []
  }
  return [
    { id: 'n' as const, x: (b.minX + b.maxX) / 2, y: b.minY, cursor: 'ns-resize' },
    { id: 's' as const, x: (b.minX + b.maxX) / 2, y: b.maxY, cursor: 'ns-resize' },
    { id: 'e' as const, x: b.maxX, y: (b.minY + b.maxY) / 2, cursor: 'ew-resize' },
    { id: 'w' as const, x: b.minX, y: (b.minY + b.maxY) / 2, cursor: 'ew-resize' },
    { id: 'nw' as const, x: b.minX, y: b.minY, cursor: 'nwse-resize' },
    { id: 'ne' as const, x: b.maxX, y: b.minY, cursor: 'nesw-resize' },
    { id: 'se' as const, x: b.maxX, y: b.maxY, cursor: 'nwse-resize' },
    { id: 'sw' as const, x: b.minX, y: b.maxY, cursor: 'nesw-resize' },
  ]
})
// Three millimetres of artwork inside the outer paper edge form the bleed area.
const trimInset = computed(() => Math.round(((page.value?.dpi ?? 300) * 3) / 25.4))
// Allow 6 mm inside the trim edge for the fold, capped on unusually small pages.
const spineGuide = computed(() => {
  if (!state.value || !page.value || (!page.value.spread && !props.showGuides)) {
    return
  }
  return paperSpineGuide(page.value, bindingEdge(state.value.project, page.value.id))
})

const svgWidth = computed(() => (page.value?.width ?? 1200) * props.zoom)
const svgHeight = computed(() => (page.value?.height ?? 1800) * props.zoom)
const interactionZoom = computed(() => props.zoom * (props.boardZoom ?? 1))

function point(event: { clientX: number; clientY: number }): DOMPoint {
  const matrix = canvas.value?.getScreenCTM()
  if (!matrix) {
    return new DOMPoint()
  }
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
}

const splitPreview = computed(() => {
  const g = gesture.value
  if (g?.mode !== 'knife' || !g.layer || !g.end) return []
  try {
    return splitPanel(g.layer, [g.startX, g.startY], g.end, props.splitGap).map((r) =>
      r.map(([x, y]) => [x * g.layer!.width, y * g.layer!.height].join(',')).join(' '),
    )
  } catch {
    return []
  }
})
const gutters = computed(() => (page.value ? sharedGutters(page.value.layers) : []))
const dropPanel = ref<Layer>()
const dropPage = ref(false)
function presetHit(event: PointerEvent, whole: boolean) {
  const svg = canvas.value
  const hit = document.elementFromPoint(event.clientX, event.clientY)
  clearPreset()
  if (!svg || !hit || !svg.contains(hit) || !page.value) return
  const { x, y } = point(event)
  if (x < 0 || y < 0 || x > page.value.width || y > page.value.height) return
  dropPage.value = whole
  if (!whole) dropPanel.value = annotationHitPanel(page.value, x, y)?.panel
  return { x, y, panel: dropPanel.value }
}
function clearPreset() {
  dropPage.value = false
  dropPanel.value = undefined
}
const framing = ref<string>()
function hoverAsset(clientX?: number, clientY?: number) {
  dropPanel.value = undefined
  if (clientX === undefined || clientY === undefined || !page.value) return
  const p = point({ clientX, clientY })
  dropPanel.value = annotationHitPanel(page.value, p.x, p.y)?.panel
  return dropPanel.value
}
function beginGutter(e: PointerEvent, g: SharedGutter) {
  if (e.button || !page.value || !state.value || state.value.busy) return
  try {
    gutterLayers.value = adjustGutter(
      page.value.layers,
      g.before,
      g.after,
      g.axis,
      0,
      gutters.value,
    )
  } catch (err) {
    notice.value = String(err)
    return
  }
  const p = point(e)
  canvas.value?.setPointerCapture(e.pointerId)
  window.chiyo.setEditing(true)
  gesture.value = {
    mode: 'gutter',
    gutter: g,
    delta: 0,
    pageId: page.value.id,
    startX: p.x,
    startY: p.y,
    revision: state.value.project.revision,
  }
}
async function beginFraming(e: MouseEvent) {
  if (props.tool !== 'select' || composition.transforming || composition.templatePreview) return
  const id = (e.target as Element).closest('[data-layer]')?.getAttribute('data-layer')
  const l = page.value?.layers.find((l) => l.id === id)
  if (
    l?.kind === 'balloon' &&
    page.value &&
    !state.value?.busy &&
    !isLayerLocked(page.value.layers, l)
  ) {
    const hit = (e.target as Element).closest('[data-dialogue-lobe]')
    const lobe = hit ? Number(hit.getAttribute('data-dialogue-lobe')) : undefined
    const text = lobe === undefined ? l.text : l.lobes?.[lobe]?.text
    if (text !== undefined) {
      editingText.value = { pageId: page.value.id, layerId: l.id, lobe, original: text, text }
      await nextTick()
      dialogueInput.value?.focus({ preventScroll: true })
      dialogueInput.value?.select()
    }
    return
  }
  if (l?.kind === 'text' && !isLayerLocked(page.value!.layers, l)) {
    emit('inspect', 'text', l.id)
  }
  if (l?.kind === 'image' && l.parentId && !isLayerLocked(page.value!.layers, l)) {
    framing.value = framing.value === id ? undefined : id!
    if (framing.value) notice.value = '拖动平移取景，按住 Shift 拖动缩放，双击结束'
  }
}
function crop(layer: Layer, start: Point, end: Point, zoom: boolean): Layer['sourceCrop'] {
  const asset = state.value?.project.assets.find((a) => a.id === layer.assetId)
  if (!asset) return layer.sourceCrop
  const v = imageViewport(layer, asset)
  const scale = Math.max(layer.width / v.width, layer.height / v.height)
  const a = localPoint(layer, start)
  const b = localPoint(layer, end)
  const factor = zoom ? Math.exp(Math.min(5, Math.max(-5, ((b[1] - a[1]) / layer.height) * 2))) : 1
  const max = Math.min((asset.width * scale) / layer.width, (asset.height * scale) / layer.height)
  const f = Math.min(max, Math.max(0.01, factor))
  const w = (f * layer.width) / scale
  const h = (f * layer.height) / scale
  const x = Math.max(
    0,
    Math.min(asset.width - w, v.x + v.width / 2 - w / 2 - (zoom ? 0 : (b[0] - a[0]) / scale)),
  )
  const y = Math.max(
    0,
    Math.min(asset.height - h, v.y + v.height / 2 - h / 2 - (zoom ? 0 : (b[1] - a[1]) / scale)),
  )
  return [
    x / asset.width,
    y / asset.height,
    Math.min(1, (x + w) / asset.width),
    Math.min(1, (y + h) / asset.height),
  ]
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
    openMenu(event, [
      {
        label: '自由变换 (Ctrl+T)',
        disabled: isLayerLocked(page.value!.layers, layer) || !!state.value?.busy,
        run: async () => {
          if (selected.value?.id !== layer.id)
            await execute({ type: 'selection.set', id: layer.id })
          if (selected.value?.id === layer.id) beginTransform()
        },
      },
      ...annotationItems,
      ...layerMenu(layer),
    ])
  } else {
    openMenu(event, [
      {
        label: '自由变换 (Ctrl+T)',
        disabled: !selected.value || locked.value || !!state.value?.busy,
        run: beginTransform,
      },
      ...annotationItems,
      pasteMenuItem(),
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

function down(event: PointerEvent, layer?: Layer): void {
  if (event.button !== 0 || !state.value || state.value.busy || !canvas.value || !page.value) {
    return
  }
  event.stopPropagation()
  viewport.value?.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
  if (composition.templatePreview) return
  composition.settingsPage = undefined
  if (layer) composition.inspectorHidden = false
  const location = point(event)
  if (props.tool === 'text' || props.tool === 'balloon') {
    void placeText(props.tool, page.value, location)
    return
  }
  if (props.tool !== 'select') canvas.value.setPointerCapture(event.pointerId)
  window.chiyo.setEditing(true)

  const currentPageId = page.value.id

  if (props.tool === 'tone-mask') {
    const target = selected.value
    if (
      !target ||
      target.kind !== 'effect' ||
      target.effect !== 'tone' ||
      isLayerLocked(page.value.layers, target)
    ) {
      window.chiyo.setEditing(false)
      return
    }
    preview.value = { ...target }
    gesture.value = {
      mode: 'tone-mask',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      layer: target,
      revision: state.value.project.revision,
      maskPoints: [toneMaskPoint(target, location)],
    }
    return
  }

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
    if (
      page.value.layers.some(
        (l) =>
          l.parentId === target.id && (l.kind === 'group' || isLayerLocked(page.value!.layers, l)),
      )
    ) {
      notice.value = '请先解锁格内图层或移出裁切文件夹，再切分画格'
      window.chiyo.setEditing(false)
      return
    }
    preview.value = cloneEditorSnapshot(target)
    gesture.value = {
      mode: 'knife',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      end: [location.x, location.y],
      layer: cloneEditorSnapshot(target),
      revision: state.value.project.revision,
    }
    return
  }

  if (!layer) {
    selectAnnotation(undefined)
    endTransform()
    void execute({ type: 'selection.set', id: null })
    window.chiyo.setEditing(false)
    return
  }
  if (selected.value?.id !== layer.id) {
    endTransform()
    window.chiyo.setEditing(false)
    void execute({ type: 'selection.set', id: layer.id })
    return
  }
  if (isLayerLocked(page.value.layers, layer)) {
    window.chiyo.setEditing(false)
    return
  }
  if (props.tool === 'nodes') {
    window.chiyo.setEditing(false)
    return
  }
  let mode = 'move'
  if (layer.id === framing.value) mode = event.shiftKey ? 'frame-zoom' : 'frame-pan'
  gesture.value = {
    mode,
    pointerStart: [event.clientX, event.clientY],
    pageId: currentPageId,
    startX: location.x,
    startY: location.y,
    layer: cloneEditorSnapshot(layer),
    revision: state.value.project.revision,
  }
  preview.value = cloneEditorSnapshot(layer)
}

function beginVisibleResize(
  event: PointerEvent,
  layer: Layer,
  handle: ResizeHandle | 'rotate',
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
  const snapshot: Layer = cloneEditorSnapshot(layer)
  gesture.value = {
    mode: 'visible-resize',
    pageId: page.value.id,
    resizeHandle: handle,
    layer: snapshot,
    startX: location.x,
    startY: location.y,
    revision: state.value.project.revision,
  }
  preview.value = cloneEditorSnapshot(layer)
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
  const layer: Layer = cloneEditorSnapshot(selection.value)
  gesture.value = {
    mode: 'handle',
    pageId: page.value.id,
    handle,
    layer,
    startX: location.x,
    startY: location.y,
    revision: state.value.project.revision,
  }
  preview.value = cloneEditorSnapshot(layer)
}

function toneMaskPoint(layer: Layer, point: { x: number; y: number }): Point {
  const [x, y] = localPoint(layer, [point.x, point.y])
  return [Math.max(0, Math.min(1, x / layer.width)), Math.max(0, Math.min(1, y / layer.height))]
}

function applyMove(event: PointerEvent): void {
  const current = gesture.value
  if (!current) {
    return
  }
  const location = point(event)
  if (current.gutter && page.value) {
    const { axis, before, after } = current.gutter
    const delta = axis === 'x' ? location.x - current.startX : location.y - current.startY
    try {
      gutterLayers.value = adjustGutter(
        page.value.layers,
        before,
        after,
        axis,
        delta,
        gutters.value,
      )
      current.delta = delta
    } catch {
      /* Keep the last valid frame. */
    }
    return
  }
  if (current.mode === 'annotate') {
    current.end = [location.x, location.y]
    return
  }
  if (!preview.value || !current.layer) {
    return
  }
  const deltaX = location.x - current.startX
  const deltaY = location.y - current.startY
  if (current.maskPoints) {
    const points = current.maskPoints
    const next = toneMaskPoint(current.layer, location)
    const last = points.at(-1)!
    if (
      points.length < 512 &&
      Math.hypot(
        (next[0] - last[0]) * current.layer.width,
        (next[1] - last[1]) * current.layer.height,
      ) >= 2
    ) {
      points.push(next)
    }
    if (points.length >= 3) {
      preview.value.toneMask = { points: [...points], inverted: false }
    }
  } else if (current.mode.startsWith('frame-')) {
    preview.value.sourceCrop = crop(
      current.layer,
      [current.startX, current.startY],
      [location.x, location.y],
      current.mode === 'frame-zoom',
    )
    const asset = state.value?.project.assets.find((a) => a.id === current.layer?.assetId)
    if (asset && current.layer.breakoutMask)
      preview.value.breakoutMask = reframedMask(current.layer, preview.value, asset)
  } else if (current.mode === 'knife') {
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
  } else if (current.resizeHandle === 'rotate') {
    const cx = current.layer.x + current.layer.width / 2
    const cy = current.layer.y + current.layer.height / 2
    const angle =
      Math.atan2(location.y - cy, location.x - cx) -
      Math.atan2(current.startY - cy, current.startX - cx)
    preview.value.rotation = (current.layer.rotation + (angle * 180) / Math.PI) % 360
  } else if (current.resizeHandle) {
    const proportional =
      current.layer.kind === 'group' || (current.layer.kind === 'image' && !event.shiftKey)
    Object.assign(
      preview.value,
      resizeLayerFromVisibleHandle(
        current.layer,
        current.resizeHandle,
        [location.x, location.y],
        proportional,
        page.value?.spread ? Math.max(10000, page.value.width) : 10000,
      ),
    )
  } else {
    if (
      !current.moving &&
      current.pointerStart &&
      Math.hypot(
        event.clientX - current.pointerStart[0],
        event.clientY - current.pointerStart[1],
      ) <= 5
    )
      return
    current.moving = true
    canvas.value?.setPointerCapture(event.pointerId)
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
  gutterLayers.value = undefined
  if (canvas.value?.hasPointerCapture(event.pointerId)) {
    canvas.value.releasePointerCapture(event.pointerId)
  }

  if (session.value && result) {
    draft.value = result
    preview.value = undefined
    window.chiyo.setEditing(false)
    return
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

  if (current.gutter) {
    const { before, after, axis } = current.gutter
    if (current.delta)
      await execute(
        {
          type: 'panel.adjust-gutter',
          pageId: current.pageId,
          before,
          after,
          axis,
          delta: current.delta,
        },
        current.revision,
      )
    window.chiyo.setEditing(false)
    return
  }
  if (!result || !current.layer) {
    preview.value = undefined
    window.chiyo.setEditing(false)
    return
  }

  if (current.maskPoints) {
    if (
      current.maskPoints.length >= 3 &&
      Math.abs(area(current.maskPoints)) * result.width * result.height >= 16
    ) {
      await execute(
        {
          type: 'layer.update',
          pageId: current.pageId,
          id: result.id,
          patch: { toneMask: result.toneMask },
        },
        current.revision,
      )
    }
    emit('update:tool', 'select')
  } else if (current.mode === 'knife' && current.end) {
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
          balloonStyle: result.balloonStyle,
          outline: result.outline,
          tails: result.tails,
          lobes: result.lobes,
          motion: result.motion,
          soundCurve: result.soundCurve,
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
      patch: current.mode.startsWith('frame-')
        ? { sourceCrop: result.sourceCrop, followArtVersion: false }
        : { x: result.x, y: result.y, width: result.width, height: result.height },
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
  gutterLayers.value = undefined
  preview.value = undefined
}

function cancelGesture(): boolean {
  if (annotationOverlay.value?.cancelGesture()) return true
  if (!gesture.value) {
    return false
  }
  cancel()
  return true
}

onMounted(() => {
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
})

onUnmounted(() => {
  endTransform()
  cancel()
  delete (window as Partial<Window>).chiyoCanvasPoints
})

defineExpose({
  presetHit,
  clearPreset,
  cancelGesture,
  hoverAsset,
  point,
  beginTransform,
  endTransform,
})
</script>

<template>
  <div
    ref="viewport"
    class="canvas-viewport embedded-viewport"
    :class="{ drawing: tool !== 'select' }"
    @auxclick.middle.prevent
    @contextmenu="menu"
  >
    <div
      v-if="page"
      class="paper-wrap"
      :style="{
        width: `${svgWidth}px`,
        height: `${svgHeight}px`,
        transform: 'translate(-50%, -50%)',
      }"
    >
      <svg
        ref="canvas"
        class="page-canvas"
        :width="svgWidth"
        :height="svgHeight"
        :viewBox="`0 0 ${page.width} ${page.height}`"
        aria-label="漫画页面画布"
        @dblclick="beginFraming"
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
        <ArtworkSurface
          :layers="layers"
          :storyboard-guides="storyboardGuides"
          interactive
          @down="down"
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
        <rect
          v-if="showGuides"
          data-editor-only="true"
          :x="trimInset"
          :y="trimInset"
          :width="page.width - 2 * trimInset"
          :height="page.height - 2 * trimInset"
          fill="none"
          stroke="#638aab"
          stroke-dasharray="12 8"
          pointer-events="none"
        />
        <g
          v-if="spineGuide"
          data-editor-only="true"
          pointer-events="none"
          aria-label="装订中缝安全带"
        >
          <rect
            :x="spineGuide.x"
            y="0"
            :width="spineGuide.width"
            :height="page.height"
            fill="#bd996d"
            fill-opacity="0.08"
          />
          <line
            :x1="spineGuide.line"
            :x2="spineGuide.line"
            y1="0"
            :y2="page.height"
            stroke="#a98962"
            stroke-dasharray="5 6"
            vector-effect="non-scaling-stroke"
          />
        </g>
        <LayerVisual
          v-if="preview && (gesture?.mode === 'create' || gesture?.mode === 'draw')"
          :layer="preview"
          data-editor-only="true"
        />
        <LayerVisual
          v-if="selectedDraft && selectedDraft.visible"
          :layer="selectedDraft"
          data-editor-only="true"
          pointer-events="none"
        />
        <RegionOverlay
          v-if="selection?.kind === 'image' && activeRegion"
          :layer="selection"
          :points="activeRegion.points"
          :holes="activeRegion.holes"
          :inverted="activeRegion.inverted"
          :zoom="interactionZoom"
        />
        <g
          v-if="tool === 'select' && !composition.transforming && !composition.templatePreview"
          data-editor-only="true"
        >
          <line
            v-for="g in gutters"
            :key="g.before + g.after + g.axis"
            class="gutter-guide"
            :x1="g.axis === 'x' ? g.middle : g.start"
            :x2="g.axis === 'x' ? g.middle : g.end"
            :y1="g.axis === 'y' ? g.middle : g.start"
            :y2="g.axis === 'y' ? g.middle : g.end"
            :stroke-width="Math.min(8 / interactionZoom, 12)"
            :style="{ cursor: g.axis === 'x' ? 'col-resize' : 'row-resize' }"
            @pointerdown.stop="beginGutter($event, g)"
          />
        </g>
        <rect
          v-if="dropPage"
          data-editor-only="true"
          :width="page.width"
          :height="page.height"
          fill="#e87ca014"
          stroke="#e87ca0"
          :stroke-width="5 / interactionZoom"
          pointer-events="none"
        />
        <polygon
          v-if="dropPanel"
          data-editor-only="true"
          :transform="`translate(${dropPanel.x} ${dropPanel.y}) rotate(${dropPanel.rotation} ${dropPanel.width / 2} ${dropPanel.height / 2})`"
          :points="panelPoints(dropPanel)"
          fill="#e87ca018"
          stroke="#e87ca0"
          :stroke-width="3 / interactionZoom"
          pointer-events="none"
        />
        <ShapeHandles
          v-if="
            selection &&
            tool === 'nodes' &&
            isLayerVisible(layers, selection) &&
            !isLayerLocked(layers, selection)
          "
          :layer="
            profiledBalloon(selection) || selection.balloonStyle === 'borderless'
              ? { ...selection, balloonStyle: 'oval' }
              : selection
          "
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
          <polygon
            v-for="(pts, i) in splitPreview"
            :key="i"
            :points="pts"
            :transform="`translate(${gesture.layer!.x} ${gesture.layer!.y}) rotate(${gesture.layer!.rotation} ${gesture.layer!.width / 2} ${gesture.layer!.height / 2})`"
            fill="none"
            stroke="#db7690"
            :stroke-width="1 / interactionZoom"
          />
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
            isLayerVisible(layers, selection) &&
            (tool === 'select' || (tool === 'nodes' && locked)) &&
            !composition.templatePreview
          "
          :transform="`translate(${selection.x} ${selection.y}) rotate(${selection.rotation} ${selection.width / 2} ${selection.height / 2})`"
          data-editor-only="true"
          fill="none"
          :stroke="locked ? '#b999a6' : '#e87ca0'"
          :stroke-width="1.25 / interactionZoom"
          pointer-events="none"
        >
          <polygon
            v-if="!composition.transforming && selection.kind === 'panel'"
            :points="panelPoints(selection)"
          />
          <path
            v-else-if="!composition.transforming && selection.kind === 'balloon'"
            :d="dialoguePath(selection)"
          />
          <path
            v-else-if="
              !composition.transforming &&
              selection.kind === 'effect' &&
              selection.effect === 'action'
            "
            :d="
              motionPath(
                selection.motion ?? defaultMotion(),
                selection.width,
                selection.height,
                selection.strokeWidth,
              )
            "
          />
          <rect
            v-else-if="inkBounds && !composition.transforming"
            :x="inkBounds.x"
            :y="inkBounds.y"
            :width="inkBounds.width"
            :height="inkBounds.height"
          />
          <polyline
            v-else-if="!composition.transforming && selection.kind === 'stroke'"
            :points="selection.points.map((p) => p.join(',')).join(' ')"
          />
          <rect
            v-else
            :x="selectionBounds.minX"
            :y="selectionBounds.minY"
            :width="selectionBounds.width"
            :height="selectionBounds.height"
            :pointer-events="composition.transforming ? 'all' : 'none'"
            @pointerdown="down($event, selection)"
          />
          <LockKeyhole
            v-if="locked"
            :x="selectionBounds.minX"
            :y="selectionBounds.minY"
            :size="14 / interactionZoom"
          />
          <template v-if="composition.transforming && !locked">
            <line
              :x1="(selectionBounds.minX + selectionBounds.maxX) / 2"
              :x2="(selectionBounds.minX + selectionBounds.maxX) / 2"
              :y1="selectionBounds.minY"
              :y2="selectionBounds.minY - 20 / interactionZoom"
            />
            <circle
              :cx="(selectionBounds.minX + selectionBounds.maxX) / 2"
              :cy="selectionBounds.minY - 20 / interactionZoom"
              :r="5 / interactionZoom"
              fill="white"
              pointer-events="all"
              cursor="grab"
              aria-label="旋转"
              @pointerdown="beginVisibleResize($event, selection, 'rotate')"
            />
            <rect
              v-for="handle in selectionHandles"
              :key="handle.id"
              pointer-events="all"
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
        <g
          v-if="templateFrames.length"
          data-editor-only="true"
          aria-label="分镜模板预览"
          pointer-events="none"
          fill="#ff76ad"
          fill-opacity="0.07"
          stroke="#ff67a5"
          :stroke-width="2 / interactionZoom"
        >
          <polygon
            v-for="frame in templateFrames"
            :key="frame.id"
            :points="panelPoints(frame, true)"
            :transform="`rotate(${frame.rotation} ${frame.x + frame.width / 2} ${frame.y + frame.height / 2})`"
          />
        </g>
        <AnnotationOverlay
          v-if="showAnnotations && page.annotations?.length"
          ref="annotationOverlay"
          :page="page"
          :layers="layers"
          :zoom="interactionZoom"
          :svg="canvas"
          :annotate="tool === 'annotate'"
          @edit="emit('inspect', 'annotation', $event)"
        />
        <BreakoutEditor
          v-if="tool === 'breakout' && selection?.kind === 'image' && selection.parentId && !locked"
          :key="selection.id"
          :page="page"
          :layer="selection"
          :zoom="interactionZoom"
        />
        <g
          v-if="editingText && editedBalloon && inputBox"
          data-editor-only="true"
          :transform="`translate(${editedBalloon.x} ${editedBalloon.y}) rotate(${editedBalloon.rotation} ${editedBalloon.width / 2} ${editedBalloon.height / 2})`"
        >
          <foreignObject
            :x="inputBox.x"
            :y="inputBox.y"
            :width="Math.max(inputBox.size, inputBox.usableWidth)"
            :height="inputBox.inputHeight"
          >
            <textarea
              ref="dialogueInput"
              v-model="editingText.text"
              class="canvas-dialogue-input"
              aria-label="原地编辑对白"
              maxlength="10000"
              spellcheck="false"
              :style="{
                fontFamily: fontFamily(editedBalloon.fontFamily),
                fontWeight: fontWeight(editedBalloon),
                fontSize: inputBox.size + 'px',
                lineHeight: inputBox.lineHeight + 'px',
                letterSpacing: (editedBalloon.letterSpacing ?? 0) + 'px',
                paddingBlockStart: inputBox.blockPadding + 'px',
                textAlign: editedBalloon.vertical ? 'start' : 'center',
                writingMode: editedBalloon.vertical ? 'vertical-rl' : 'horizontal-tb',
              }"
              @keydown.stop="dialogueKey"
              @keyup.stop
              @pointerdown.stop
              @pointerup.stop
              @pointermove.stop
              @dblclick.stop
              @click.stop
              @contextmenu.stop
              @blur="finishText(true)"
            />
          </foreignObject>
        </g>
      </svg>
    </div>
  </div>
</template>

<style scoped lang="less">
.canvas-dialogue-input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 0;
  resize: none;
  scrollbar-width: none;
  line-break: strict;
  color: #171717;
  background: white;
  border: 1px solid var(--accent);
  border-radius: 2px;
}

.canvas-dialogue-input:focus {
  border-color: var(--accent);
}

.gutter-guide {
  stroke: transparent;
  pointer-events: stroke;
  transition: stroke var(--motion-fast) var(--ease-standard);
}

.gutter-guide:hover {
  stroke: #db769088;
}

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
