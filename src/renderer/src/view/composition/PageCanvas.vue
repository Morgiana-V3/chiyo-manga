<template>
  <div
    ref="viewport"
    class="view--page-canvas canvas-viewport embedded-viewport"
    :class="{ 'is-drawing': tool !== 'select' }"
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
        class="page-canvas vector-img"
        :width="svgWidth"
        :height="svgHeight"
        :viewBox="`0 0 ${page.width} ${page.height}`"
        aria-label="漫画页面画布"
        @dblclick="beginFraming"
        @pointerdown="down($event)"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="handlePointerCancel"
      >
        <rect
          :width="page.width"
          :height="page.height"
          fill="#ffffff"
        />
        <ArtworkSurface
          :layers="layers"
          :storyboard-guides="storyboardGuides"
          :storyboard-view="page.storyboard ? 'edit' : undefined"
          interactive
          @down="down"
        />
        <rect
          v-if="showGuides || tool === 'panel'"
          data-editor-only="true"
          :x="page.margin"
          :y="page.margin"
          :width="page.width - page.margin * 2"
          :height="page.height - page.margin * 2"
          fill="none"
          stroke="#888"
          :stroke-width="1 / interactionZoom"
          :stroke-dasharray="`${4 / interactionZoom} ${4 / interactionZoom}`"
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
        <g
          v-if="gesture?.mode === 'create' && preview"
          data-editor-only="true"
          pointer-events="none"
        >
          <g
            v-if="snappedFrame"
            stroke="#777"
            :stroke-width="1 / interactionZoom"
            :stroke-dasharray="`${3 / interactionZoom} ${3 / interactionZoom}`"
          >
            <line
              v-for="x in snappedFrame.x"
              :key="'x' + x"
              :x1="x"
              :x2="x"
              y1="0"
              :y2="page.height"
            />
            <line
              v-for="y in snappedFrame.y"
              :key="'y' + y"
              :y1="y"
              :y2="y"
              x1="0"
              :x2="page.width"
            />
          </g>
          <rect
            :x="preview.x"
            :y="preview.y"
            :width="preview.width"
            :height="preview.height"
            fill="#8882"
            stroke="#303030"
            :stroke-width="Math.max(1 / interactionZoom, preview.strokeWidth)"
          />
        </g>
        <LayerVisual
          v-if="preview && gesture?.mode === 'lettering'"
          :layer="preview"
          data-editor-only="true"
        />
        <rect
          v-if="gesture?.mode === 'lettering' && preview?.kind === 'text'"
          data-editor-only="true"
          :x="preview.x"
          :y="preview.y"
          :width="preview.width"
          :height="preview.height"
          stroke="var(--board-selection)"
          :stroke-width="1 / interactionZoom"
          fill="none"
          pointer-events="none"
        />
        <LayerVisual
          v-if="selectedDraft && selectedDraft.visible"
          :layer="selectedDraft"
          data-editor-only="true"
          pointer-events="none"
        />
        <g
          v-if="tool === 'select' && !composition.transforming"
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
          v-if="isDropPage"
          data-editor-only="true"
          :width="page.width"
          :height="page.height"
          fill="#94949414"
          stroke="var(--board-selection)"
          :stroke-width="1.5 / interactionZoom"
          pointer-events="none"
        />
        <polygon
          v-if="dropPanel"
          data-editor-only="true"
          :transform="`translate(${dropPanel.x} ${dropPanel.y}) rotate(${dropPanel.rotation} ${dropPanel.width / 2} ${dropPanel.height / 2})`"
          :points="panelPoints({ layer: dropPanel })"
          fill="#94949418"
          stroke="var(--board-selection)"
          :stroke-width="1.5 / interactionZoom"
          pointer-events="none"
        />
        <StoryboardLayout
          v-if="page.storyboard && tool === 'layout' && !composition.transforming"
          :page="page"
          :direction="(state?.project.binding ?? defaultBinding).direction"
          :selected-id="selected?.id"
          :zoom="interactionZoom"
          :preview="gutterLayers"
          :drag="gesture?.layout"
          @select="down"
          @begin="beginLayout"
          @nudge="nudgeDivider"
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
          fill="var(--board-selection)"
          fill-opacity="0.2"
          stroke="var(--board-selection)"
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
            v-for="(piece, i) in splitPreview"
            :key="i"
            :points="piece.points"
            :transform="`translate(${gesture.layer!.x} ${gesture.layer!.y}) rotate(${gesture.layer!.rotation} ${gesture.layer!.width / 2} ${gesture.layer!.height / 2})`"
            :fill="piece.camera ? '#3184cb' : splitEmptyFill"
            :fill-opacity="piece.camera ? 0.12 : 0.62"
            :stroke="piece.camera ? '#2074bf' : '#767676'"
            :stroke-width="(piece.camera ? 2 : 1) / interactionZoom"
          />
          <template
            v-for="(piece, i) in splitPreview"
            :key="'shot' + i"
          >
            <g
              v-if="piece.camera"
              :transform="`translate(${piece.camera.join(' ')}) scale(${1 / interactionZoom})`"
              data-keep-shot=""
              aria-label="保留镜头"
            >
              <circle
                r="13"
                fill="#1768ac"
                stroke="white"
                stroke-width="1.5"
              />
              <Camera
                :size="16"
                :x="-8"
                :y="-8"
                color="white"
              />
            </g>
          </template>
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
            stroke="#595959"
            :stroke-width="1.5 / interactionZoom"
            :stroke-dasharray="`${5 / interactionZoom} ${5 / interactionZoom}`"
          />
        </g>
        <g
          v-if="
            selection &&
            selectionBounds &&
            !editingText &&
            isLayerVisible(layers, selection) &&
            (tool === 'select' || (tool === 'nodes' && isLocked))
          "
          :transform="`translate(${selection.x} ${selection.y}) rotate(${selection.rotation} ${selection.width / 2} ${selection.height / 2})`"
          data-editor-only="true"
          fill="none"
          stroke="var(--layer-selection)"
          :stroke-width="1.75 / interactionZoom"
          pointer-events="none"
        >
          <LayerOutline
            v-if="!composition.transforming"
            :page="page"
            :layer="selection"
            :zoom="interactionZoom"
            :ink="inkBounds"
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
            v-if="isLocked"
            :x="selectionBounds.minX"
            :y="selectionBounds.minY"
            :size="14 / interactionZoom"
          />
          <template v-if="composition.transforming && !isLocked">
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
              stroke="var(--layer-selection-edge)"
              :stroke-width="1.2 / interactionZoom"
              :style="{ cursor: handle.cursor }"
              @pointerdown="beginVisibleResize($event, selection, handle.id)"
            />
          </template>
        </g>
        <AnnotationOverlay
          v-if="page.annotations?.length"
          ref="annotationOverlay"
          :page="page"
          :layers="layers"
          :zoom="interactionZoom"
          :svg="canvas"
          :annotate="tool === 'annotate'"
          @edit="emit('inspect', 'annotation', $event)"
        />
        <BreakoutEditor
          v-if="
            tool === 'breakout' && selection?.kind === 'image' && selection.parentId && !isLocked
          "
          :key="selection.id"
          :page="page"
          :layer="selection"
          :zoom="interactionZoom"
        />
        <PaperRegion
          v-if="
            selection?.kind === 'image' &&
            isLayerVisible(page.layers, selection) &&
            (isRegionTool(tool) || activeRegion)
          "
          :key="selection.id"
          ref="paperRegion"
          :layer="selection"
          :paper="page"
          :tool="isRegionTool(tool) && !isLocked ? tool : undefined"
          :zoom="interactionZoom"
        />
      </svg>
      <CanvasLettering
        v-if="editingText && canvas"
        v-model="editingText"
        :canvas="canvas"
        :toolbar="toolbarHost"
        :position="textIndex"
        :count="textTargets.length"
        :zoom="interactionZoom"
        @finish="
          (isCommitRequested, step, isFocusReturned) =>
            finishText({ isCommitRequested, step, isFocusReturned })
        "
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 管理纸面上的指针、选区与编辑工具，协调画格切分、变换和画稿预览。 */
import { computed, onMounted, onUnmounted, provide, ref, shallowRef, toRaw, watch } from 'vue'
import { Camera, LockKeyhole } from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import {
  compositionService,
  composition,
  type CompositionTool,
} from '@/renderer/src/store/composition-context'
import { canFitBalloon } from '@/shared/lettering/balloon-fit'
import {
  attachLettering,
  editedLettering,
  letteringAction,
  letteringBox,
  letteringTargets,
  partText,
  startLetteringLayer,
  type LetteringEdit,
} from '@/renderer/src/service/lettering'
import {
  cloneEditorSnapshot,
  editorFeedback,
  activeRegion,
  page,
  selected,
  state,
  annotationService,
  commandService,
} from '@/renderer/src/service/editor'
import {
  resolvedArtwork,
  translationTargets,
  translateLayers,
  isLayerLocked,
  isLayerVisible,
} from '@/shared/layer/layers'
import { sharedGutters, adjustGutter, type SharedGutter } from '@/shared/panel/shared-gutter'
import { annotationHitPanel } from '@/shared/review/annotations'
import { profiledBalloon } from '@/shared/lettering/dialogue'
import type { Layer } from '@/shared/model'
import {
  bindingEdge,
  defaultBinding,
  spineGuide as paperSpineGuide,
} from '@/shared/book/book-spreads'
import { storyboardService, type LayoutDivider, type LayoutHandle } from '@/shared/storyboard'
import {
  createFrameAction,
  newFrame,
  panelGuides,
  snapPanelPoint,
  layoutDrag,
  layoutFeedback,
  previewLayout,
  type LayoutDrag,
} from '@/renderer/src/service/storyboard'
import { type MenuItem, menuService } from '@/renderer/src/store/context-menu'
import { isRegionTool, moveShapeHandle, type ShapeHandle } from '@/renderer/src/service/artwork'
import {
  localPoint,
  area,
  panelPoints,
  resizeLayerFromVisibleHandle,
  panelInterior,
  layerPaperPoint,
  visibleLocalBounds,
  type ResizeHandle,
  type Point,
} from '@/shared/panel/panel-geometry'
import {
  startTransform,
  transformedLayers,
  transformAction,
  type TransformSession,
} from '@/shared/layer/free-transform'
import CanvasLettering from '@/renderer/src/view/lettering/CanvasLettering.vue'
import LayerOutline from '@/renderer/src/view/layer/LayerOutline.vue'
import LayerVisual from '@/renderer/src/view/layer/LayerVisual.vue'
import BreakoutEditor from '@/renderer/src/view/layer/BreakoutEditor.vue'
import ArtworkSurface from '@/renderer/src/view/layer/ArtworkSurface.vue'
import AnnotationOverlay from '@/renderer/src/view/review/AnnotationOverlay.vue'
import StoryboardLayout from '@/renderer/src/view/storyboard/StoryboardLayout.vue'

import PaperRegion from './PaperRegion.vue'
import ShapeHandles from './ShapeHandles.vue'

const props = defineProps<{
  tool: CompositionTool
  zoom: number
  showGuides: boolean
  storyboardGuides?: boolean
  splitGap: number
  division?: { plan?: ReturnType<typeof storyboardService.planPanelDivision> }
  boardZoom?: number
  toolbarHost?: HTMLElement
}>()
const emit = defineEmits<{
  inspect: [kind: 'text' | 'annotation', id: string]
  'update:tool': [value: CompositionTool]
}>()

const annotationOverlay = ref<InstanceType<typeof AnnotationOverlay>>()
const paperRegion = ref<InstanceType<typeof PaperRegion>>()
const canvas = ref<SVGSVGElement>()
const viewport = ref<HTMLElement>()
const preview = ref<Layer>()
const editingText = ref<LetteringEdit>()
const textTargets = computed(() =>
  page.value && editingText.value && !editingText.value.creating
    ? letteringTargets(page.value, state.value?.project.binding?.direction)
    : [],
)
const textIndex = computed(() =>
  textTargets.value.findIndex(
    (target) =>
      target.layerId === editingText.value?.layer.id && target.lobe === editingText.value.lobe,
  ),
)

const editLettering = ({
  layer,
  isCreating = false,
  lobe,
  fit: isFit = isCreating,
}: {
  layer: Layer
  isCreating?: boolean
  lobe?: number
  fit?: boolean
}) => {
  const paper = page.value
  if (
    !paper ||
    state.value?.busy ||
    !['text', 'balloon'].includes(layer.kind) ||
    isLayerLocked(paper.layers, layer) ||
    composition.transforming
  )
    return
  if (layer.soundCurve) {
    emit('inspect', 'text', layer.id)
    return
  }
  const text = partText(layer, lobe)
  if (text === undefined) return
  emit('update:tool', 'select')
  editingText.value = {
    pageId: paper.id,
    layer,
    creating: isCreating,
    lobe,
    text,
    fontSize: layer.fontSize,
    vertical: layer.vertical,
    balanceDialogue: layer.balanceDialogue,
    fit: isFit && canFitBalloon(layer),
    inline:
      !props.toolbarHost ||
      (layer.fontSize * interactionZoom.value >= 14 &&
        !layer.verticalRuby &&
        !layer.tateChuYoko &&
        !layer.balanceDialogue),
  }
}
const finishText = async ({
  isCommitRequested,
  step = 0,
  isFocusReturned = true,
}: {
  isCommitRequested: boolean
  step?: number
  isFocusReturned?: boolean
}) => {
  const edit = editingText.value
  if (!edit) return
  const targets = textTargets.value
  const next =
    step && targets.length
      ? targets[(textIndex.value + step + targets.length) % targets.length]
      : undefined
  editingText.value = undefined
  if (isFocusReturned) {
    viewport.value
      ?.closest<HTMLElement>('.board-composition-editor')
      ?.focus({ preventScroll: true })
  }
  if (isCommitRequested) {
    const committed = await commandService.execute(() => {
      const target = state.value?.project.pages.find((entry) => entry.id === edit.pageId)
      return target && letteringAction(target, edit)
    })
    if (!committed.success) return
  }
  if (!next || !canvas.value || editingText.value || page.value?.id !== edit.pageId) return
  if (selected.value?.id !== next.layerId) {
    const selection = await commandService.execute({ type: 'selection.set', id: next.layerId })
    if (!selection.success) return
  }
  const layer = page.value?.layers.find((entry) => entry.id === next.layerId)
  if (canvas.value && layer && !editingText.value) {
    editLettering({ layer, isCreating: false, lobe: next.lobe })
  }
}

const cancel = (): void => {
  cancelAnimationFrame(moveFrame)
  moveFrame = 0
  pendingMove = undefined
  const pointerId = gesture.value?.pointerId
  if (pointerId !== undefined) {
    if (clickTarget?.hasPointerCapture(pointerId)) {
      clickTarget.releasePointerCapture(pointerId)
    }
    if (canvas.value?.hasPointerCapture(pointerId)) {
      canvas.value.releasePointerCapture(pointerId)
    }
  }
  clickTarget = undefined
  window.chiyo.setEditing({ isEditing: false })
  gesture.value = undefined
  gutterLayers.value = undefined
  preview.value = undefined
}

watch(
  () => page.value?.id,
  () => {
    if (gesture.value?.layout) {
      cancel()
    }
    committingLayout.value = undefined
    editingText.value = undefined
  },
)

let moveFrame = 0
let pendingMove: PointerEvent | undefined
let clickTarget: Element | undefined
const pendingMoves = shallowRef<{ ids: Set<string>; dx: number; dy: number }[]>([])

const gesture = ref<{
  pointerId: number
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
  frameOnly?: boolean
  movingIds?: Set<string>
  blocked?: boolean
  layout?: LayoutDrag
  gutter?: SharedGutter
  delta?: number
  end?: Point
  swapShot?: boolean
  maskPoints?: Point[]
}>()

const gutterLayers = ref<Layer[]>()
const committingLayout = shallowRef<Layer[]>()
provide(
  'movingStoryboardEdges',
  computed(() => !!gesture.value?.layout),
)
const session = shallowRef<TransformSession>()
const draft = ref<Layer>()
let transformRevision = 0
const layers = computed(() => {
  if (!page.value || !state.value) return []
  let source = props.division?.plan?.layers ?? page.value.layers
  for (const { ids, dx, dy } of pendingMoves.value) {
    source = translateLayers({ layers: source, ids, dx, dy })
  }
  if (committingLayout.value) {
    source = committingLayout.value
  } else if ((gesture.value?.gutter || gesture.value?.layout) && gutterLayers.value) {
    source = gutterLayers.value
  } else if (session.value && draft.value) {
    const updates = new Map(
      transformedLayers(session.value, preview.value ?? draft.value).map((l) => [l.id, l]),
    )
    source = source.map((l) => updates.get(l.id) ?? l)
  } else if (preview.value) {
    const drag = gesture.value
    if (drag?.movingIds && drag.layer) {
      source = translateLayers({
        layers: source,
        ids: drag.movingIds,
        dx: preview.value.x - drag.layer.x,
        dy: preview.value.y - drag.layer.y,
      })
    } else {
      source = source.map((l) => (l.id === preview.value?.id ? preview.value : l))
    }
  }
  const edit = editingText.value
  if (edit) {
    const lettering = editedLettering({ layer: edit.layer, edit, isBlank: edit.inline })
    source = edit.creating
      ? [...source, lettering]
      : source.map((layer) => (layer.id === lettering.id ? lettering : layer))
  }
  return resolvedArtwork({ ...page.value, layers: source }, state.value.project.assets, 'final')
})

const selection = computed(() => {
  if (session.value) return preview.value ?? draft.value
  const id = preview.value?.id ?? selected.value?.id
  return layers.value.find((l) => l.id === id) ?? preview.value ?? selected.value
})
const isLocked = computed(
  () => !!(page.value && selection.value && isLayerLocked(page.value.layers, selection.value)),
)
const beginTransform = () => {
  compositionService.beginTransform()
}
const prepareTransform = () => {
  if (!page.value || !selected.value || !state.value || state.value.busy) return
  const next = startTransform(toRaw(page.value.layers), selected.value.id)
  if (!next) return
  cancel()
  emit('update:tool', 'select')
  session.value = next
  draft.value = next.draft
  transformRevision = state.value.project.revision
  viewport.value?.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
}
const endTransform = ({ isCommitRequested = false }: { isCommitRequested?: boolean } = {}) => {
  if (!session.value) return
  flushMove()
  const current = session.value
  current.draft = preview.value ?? draft.value ?? current.original
  const action =
    isCommitRequested && page.value ? transformAction(current, page.value.id) : undefined
  compositionService.finishTransform()
  if (action) {
    void commandService.execute(action, transformRevision)
  }
}
watch(
  () => composition.transforming,
  (active) => {
    if (active) {
      prepareTransform()
      if (!session.value) {
        compositionService.finishTransform()
      }
    } else if (session.value) {
      session.value = undefined
      draft.value = undefined
      cancel()
    }
  },
  { flush: 'sync' },
)

const panelPoint = ({ location, isFree }: { location: DOMPoint; isFree: boolean }) => {
  const position: Point = [location.x, location.y]
  if (isFree || !frameGuides.value) return position
  return snapPanelPoint(position, frameGuides.value, interactionZoom.value)
}

const point = (event: { clientX: number; clientY: number }): DOMPoint => {
  const matrix = canvas.value?.getScreenCTM()
  if (!matrix) {
    return new DOMPoint()
  }
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
}

const flushMove = (): void => {
  cancelAnimationFrame(moveFrame)
  moveFrame = 0
  if (pendingMove) {
    applyMove(pendingMove)
  }
  pendingMove = undefined
}

const toneMaskPoint = (layer: Layer, point: { x: number; y: number }): Point => {
  const [x, y] = localPoint(layer, [point.x, point.y])
  return [Math.max(0, Math.min(1, x / layer.width)), Math.max(0, Math.min(1, y / layer.height))]
}

const applyMove = (event: PointerEvent): void => {
  const current = gesture.value
  if (!current) {
    return
  }
  const location = point(event)
  if (current.layout && page.value) {
    const delta: Point = [location.x - current.startX, location.y - current.startY]
    try {
      gutterLayers.value = previewLayout(page.value.layers, current.layout, delta)
    } catch (err) {
      // 边线即将翻转时沿用上一次有效交点。
      current.layout.limit = outcome.fromIssue(err, '已到边界').message
    }
    return
  }
  if (current.gutter && page.value) {
    const { axis, before, after } = current.gutter
    const delta = axis === 'x' ? location.x - current.startX : location.y - current.startY
    try {
      gutterLayers.value = adjustGutter({
        layers: page.value.layers,
        before,
        after,
        axis,
        delta,
        candidates: gutters.value,
      })
      current.delta = delta
    } catch {
      /* 暂时保留上一帧有效格框。 */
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
  if (current.mode === 'lettering' && page.value && current.pointerStart) {
    const isMoving =
      Math.hypot(event.clientX - current.pointerStart[0], event.clientY - current.pointerStart[1]) >
      4
    const start: Point = [current.startX, current.startY]
    const end: Point | undefined = isMoving
      ? [
          Math.max(0, Math.min(page.value.width, location.x)),
          Math.max(0, Math.min(page.value.height, location.y)),
        ]
      : undefined
    Object.assign(
      preview.value,
      letteringBox({ paper: page.value, layer: current.layer, start, end }),
    )
  } else if (current.maskPoints) {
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
  } else if (current.mode === 'knife') {
    let end: Point = [location.x, location.y]
    if (event.shiftKey) {
      end =
        Math.abs(deltaX) > Math.abs(deltaY)
          ? [location.x, current.startY]
          : [current.startX, location.y]
    }
    current.end = end
    current.swapShot = event.altKey
  } else if (current.mode === 'handle' && current.handle) {
    Object.assign(
      preview.value,
      moveShapeHandle(current.layer, current.handle, [location.x, location.y]),
    )
  } else if (current.mode === 'create') {
    const [x, y] = panelPoint({ location, isFree: event.altKey })
    preview.value.x = Math.min(current.startX, x)
    preview.value.y = Math.min(current.startY, y)
    preview.value.width = Math.max(8, Math.abs(x - current.startX))
    preview.value.height = Math.max(8, Math.abs(y - current.startY))
    current.end = [x, y]
  } else if (current.resizeHandle === 'rotate') {
    const cx = current.layer.x + current.layer.width / 2
    const cy = current.layer.y + current.layer.height / 2
    const angle =
      Math.atan2(location.y - cy, location.x - cx) -
      Math.atan2(current.startY - cy, current.startX - cx)
    preview.value.rotation = (current.layer.rotation + (angle * 180) / Math.PI) % 360
  } else if (current.resizeHandle) {
    const isProportional =
      current.layer.kind === 'group' || (current.layer.kind === 'image' && !event.shiftKey)
    Object.assign(
      preview.value,
      resizeLayerFromVisibleHandle({
        layer: current.layer,
        handle: current.resizeHandle,
        targetPagePoint: [location.x, location.y],
        isProportional: isProportional,
        maxWidth: page.value?.spread ? Math.max(10000, page.value.width) : 10000,
      }),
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
    if (current.blocked || !page.value) return
    if (!current.moving && !session.value) {
      try {
        current.movingIds = translationTargets({
          layers: page.value.layers,
          id: current.layer.id,
          isFrameOnly: current.frameOnly,
        })
      } catch (failure) {
        current.blocked = true
        editorFeedback.notify(
          outcome.fromIssue(failure, '未能调整画格，请检查范围和锁定状态。').message,
        )
        return
      }
    }
    current.moving = true
    if (event.buttons & 1) {
      canvas.value?.setPointerCapture(event.pointerId)
    }
    const isHorizontal = Math.abs(deltaX) >= Math.abs(deltaY)
    preview.value.x = current.layer.x + (event.shiftKey && !isHorizontal ? 0 : Math.round(deltaX))
    preview.value.y = current.layer.y + (event.shiftKey && isHorizontal ? 0 : Math.round(deltaY))
  }
}

watch([() => selected.value?.id, () => page.value?.id, () => props.tool, isLocked], () => {
  if (
    session.value &&
    (selected.value?.id !== session.value.original.id || isLocked.value || props.tool !== 'select')
  ) {
    endTransform()
  }
})
// 底稿可以从图层树单独检查，正式输出时仍须排除。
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
    if (visual) {
      inkBounds.value = visual.getBBox()
    }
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
// 纸张最外沿以内的 3 毫米作为出血区。
const trimInset = computed(() => Math.round(((page.value?.dpi ?? 300) * 3) / 25.4))
// 裁切线内预留 6 毫米给装订折口，特别小的纸张需要限制留白。
const spineGuide = computed(() => {
  if (!state.value || !page.value || (!page.value.spread && !props.showGuides)) {
    return
  }
  return paperSpineGuide(page.value, bindingEdge(state.value.project, page.value.id))
})

const svgWidth = computed(() => (page.value?.width ?? 1200) * props.zoom)
const svgHeight = computed(() => (page.value?.height ?? 1800) * props.zoom)
const interactionZoom = computed(() => props.zoom * (props.boardZoom ?? 1))
const frameGuides = computed(() => page.value && panelGuides(page.value, props.splitGap))

const snappedFrame = computed(() => {
  const current = gesture.value
  const guides = frameGuides.value
  if (!guides || current?.mode !== 'create' || !current.end) return
  return {
    x: [current.startX, current.end[0]].filter((x) => guides.x.includes(x)),
    y: [current.startY, current.end[1]].filter((y) => guides.y.includes(y)),
  }
})

const switchShotSide = (event: KeyboardEvent) => {
  const cut = gesture.value
  if (event.key === 'Alt' && cut?.mode === 'knife' && cut.layer?.storyboardShot) {
    cut.swapShot = event.type === 'keydown'
  }
}

const splitPreview = computed(() => {
  const g = gesture.value
  if (g?.mode !== 'knife' || !g.layer || !g.end) return []
  try {
    const panel = g.layer
    const direction = (state.value?.project.binding ?? defaultBinding).direction
    const { pieces, target } = storyboardService.previewSplit({
      panel,
      from: [g.startX, g.startY],
      to: g.end,
      direction,
      gapPx: props.splitGap,
      isSwap: g.swapShot,
    })
    return pieces.map((vertices, index) => {
      const keepsShot = panel.storyboardShot && target === (index ? 'new' : 'original')
      return {
        points: vertices.map(([x, y]) => [x * panel.width, y * panel.height].join(',')).join(' '),
        camera: keepsShot ? layerPaperPoint(panel, panelInterior(panel, vertices)) : undefined,
      }
    })
  } catch {
    return []
  }
})
const gutters = computed(() => (page.value ? sharedGutters(page.value.layers) : []))
const dropPanel = ref<Layer>()
const isDropPage = ref(false)
const presetHit = ({ event, isWhole }: { event: PointerEvent; isWhole: boolean }) => {
  const svg = canvas.value
  const hit = document.elementFromPoint(event.clientX, event.clientY)
  clearPreset()
  if (!svg || !hit || !svg.contains(hit) || !page.value) return
  const { x, y } = point(event)
  if (x < 0 || y < 0 || x > page.value.width || y > page.value.height) return
  isDropPage.value = isWhole
  if (!isWhole) {
    dropPanel.value = annotationHitPanel({ page: page.value, pageX: x, pageY: y })?.panel
  }
  return { x, y, panel: dropPanel.value }
}
const clearPreset = () => {
  isDropPage.value = false
  dropPanel.value = undefined
}
const hoverAsset = (clientX?: number, clientY?: number) => {
  dropPanel.value = undefined
  if (clientX === undefined || clientY === undefined || !page.value) return
  const p = point({ clientX, clientY })
  dropPanel.value = annotationHitPanel({ page: page.value, pageX: p.x, pageY: p.y })?.panel
  return dropPanel.value
}
const nudgeDivider = async (drag: LayoutDrag) => {
  if (
    gesture.value ||
    committingLayout.value ||
    !page.value?.storyboard ||
    !state.value ||
    state.value.busy ||
    props.tool !== 'layout'
  )
    return
  const { panelId, edge, handle, delta, solo: isSolo } = drag
  try {
    committingLayout.value = previewLayout(page.value.layers, drag, delta)
    if (drag.delta.some(Boolean)) {
      await commandService.execute(
        {
          type: 'panel.adjust-layout',
          pageId: page.value.id,
          panelId,
          edge,
          handle,
          delta,
          solo: isSolo,
        },
        state.value.project.revision,
      )
    }
  } catch (err) {
    editorFeedback.notify(outcome.fromIssue(err, '未能调整画格，请检查范围和锁定状态。').message)
  } finally {
    committingLayout.value = undefined
  }
}
const beginLayout = (e: PointerEvent, line: LayoutDivider, handle: LayoutHandle) => {
  if (
    gesture.value ||
    !e.isPrimary ||
    e.button ||
    !page.value?.storyboard ||
    !state.value ||
    state.value.busy ||
    !canvas.value
  )
    return
  const p = point(e)
  const layout = layoutDrag({
    divider: line,
    handle,
    point: [p.x, p.y],
    isSolo: e.altKey,
    selectedId: selected.value?.id,
  })
  try {
    gutterLayers.value = previewLayout(page.value.layers, layout, [0, 0])
  } catch (err) {
    editorFeedback.notify(outcome.fromIssue(err, '未能调整画格，请检查范围和锁定状态。').message)
    return
  }
  viewport.value?.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
  canvas.value.setPointerCapture(e.pointerId)
  window.chiyo.setEditing({ isEditing: true })
  gesture.value = {
    pointerId: e.pointerId,
    mode: 'layout',
    layout,
    pageId: page.value.id,
    startX: p.x,
    startY: p.y,
    revision: state.value.project.revision,
  }
}
const beginGutter = (e: PointerEvent, g: SharedGutter) => {
  if (gesture.value || !e.isPrimary || e.button || !page.value || !state.value || state.value.busy)
    return
  try {
    gutterLayers.value = adjustGutter({
      layers: page.value.layers,
      before: g.before,
      after: g.after,
      axis: g.axis,
      delta: 0,
      candidates: gutters.value,
    })
  } catch (err) {
    editorFeedback.notify(outcome.fromIssue(err, '未能调整画格，请检查范围和锁定状态。').message)
    return
  }
  const p = point(e)
  canvas.value?.setPointerCapture(e.pointerId)
  window.chiyo.setEditing({ isEditing: true })
  gesture.value = {
    pointerId: e.pointerId,
    mode: 'gutter',
    gutter: g,
    delta: 0,
    pageId: page.value.id,
    startX: p.x,
    startY: p.y,
    revision: state.value.project.revision,
  }
}
const beginFraming = (e: MouseEvent) => {
  if (props.tool !== 'select' || composition.transforming) return
  const id = (e.target as Element).closest('[data-layer]')?.getAttribute('data-layer')
  const l = page.value?.layers.find((l) => l.id === id)
  if (l?.kind === 'balloon' || l?.kind === 'text') {
    const hit = (e.target as Element).closest('[data-dialogue-lobe]')
    const lobe = hit ? Number(hit.getAttribute('data-dialogue-lobe')) : undefined
    editLettering({ layer: l, isCreating: false, lobe })
    return
  }
  if (
    l?.kind === 'image' &&
    l.parentId &&
    l.assetId &&
    !state.value?.busy &&
    !isLayerLocked(page.value!.layers, l)
  ) {
    compositionService.frameLayer(l.id)
  }
}

const move = (event: PointerEvent): void => {
  if (event.pointerId !== gesture.value?.pointerId) {
    return
  }
  pendingMove = event
  if (!moveFrame) {
    moveFrame = requestAnimationFrame(flushMove)
  }
}

const menu = (event: MouseEvent): void => {
  if (props.division) {
    event.preventDefault()
    return
  }
  const paperPt = point(event)
  const isInsidePaper =
    !!page.value &&
    paperPt.x >= 0 &&
    paperPt.y >= 0 &&
    paperPt.x <= page.value.width &&
    paperPt.y <= page.value.height

  const annotationItems: MenuItem[] = isInsidePaper
    ? [
        {
          label: '在此添加修图批注（局部 Mask）',
          shortcut: 'A',
          disabled: !!state.value?.busy,
          run: () =>
            void annotationService.createAnnotationAt(paperPt.x, paperPt.y, { mode: 'local' }),
        },
        {
          label: '为此格添加整格重绘批注',
          disabled: !!state.value?.busy,
          run: () =>
            void annotationService.createAnnotationAt(paperPt.x, paperPt.y, {
              mode: 'whole-panel',
            }),
        },
      ]
    : []

  const id = (event.target as Element).closest('[data-layer]')?.getAttribute('data-layer')
  const layer = page.value?.layers.find((entry) => entry.id === id)
  if (layer) {
    if (selected.value?.id !== layer.id) {
      void commandService.execute({ type: 'selection.set', id: layer.id })
    }
    menuService.open(event, [
      {
        label: '自由变换 (Ctrl+T)',
        disabled: isLayerLocked(page.value!.layers, layer) || !!state.value?.busy,
        run: async () => {
          if (selected.value?.id !== layer.id) {
            await commandService.execute({ type: 'selection.set', id: layer.id })
          }
          if (selected.value?.id === layer.id) {
            beginTransform()
          }
        },
      },
      ...annotationItems,
      ...menuService.getLayerItems(layer),
    ])
  } else {
    menuService.open(event, [
      {
        label: '自由变换 (Ctrl+T)',
        disabled: !selected.value || isLocked.value || !!state.value?.busy,
        run: beginTransform,
      },
      ...annotationItems,
      menuService.getPasteItem(),
      { label: '选择工具', shortcut: 'V', run: () => emit('update:tool', 'select') },
    ])
  }
}

const down = (event: PointerEvent, layer?: Layer): void => {
  if (
    gesture.value ||
    !event.isPrimary ||
    event.button !== 0 ||
    !state.value ||
    state.value.busy ||
    !canvas.value ||
    !page.value
  ) {
    return
  }
  event.stopPropagation()
  viewport.value?.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
  if (props.division) return
  compositionService.closeSettings()
  const location = point(event)
  if (props.tool === 'text' || props.tool === 'balloon') {
    const draft = startLetteringLayer(props.tool, page.value, [location.x, location.y])
    canvas.value.setPointerCapture(event.pointerId)
    window.chiyo.setEditing({ isEditing: true })
    preview.value = draft
    gesture.value = {
      pointerId: event.pointerId,
      mode: 'lettering',
      pageId: page.value.id,
      startX: location.x,
      startY: location.y,
      pointerStart: [event.clientX, event.clientY],
      layer: draft,
      revision: state.value.project.revision,
    }
    return
  }
  if (props.tool !== 'select') {
    canvas.value.setPointerCapture(event.pointerId)
  }
  window.chiyo.setEditing({ isEditing: true })

  const currentPageId = page.value.id

  if (props.tool === 'tone-mask') {
    const target = selected.value
    if (
      !target ||
      target.kind !== 'effect' ||
      target.effect !== 'tone' ||
      isLayerLocked(page.value.layers, target)
    ) {
      window.chiyo.setEditing({ isEditing: false })
      return
    }
    preview.value = { ...target }
    gesture.value = {
      pointerId: event.pointerId,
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
      pointerId: event.pointerId,
      mode: 'annotate',
      pageId: currentPageId,
      startX: location.x,
      startY: location.y,
      end: [location.x, location.y],
      revision: state.value.project.revision,
    }
    return
  }

  if (props.tool === 'panel') {
    const start = panelPoint({ location, isFree: event.altKey })
    const panel = newFrame({ page: page.value, start })
    preview.value = panel
    gesture.value = {
      pointerId: event.pointerId,
      mode: 'create',
      pageId: currentPageId,
      startX: start[0],
      startY: start[1],
      pointerStart: [event.clientX, event.clientY],
      layer: panel,
      revision: state.value.project.revision,
    }
    return
  }

  if (props.tool === 'knife') {
    const pointed = layer?.kind === 'panel' ? layer.id : layer?.parentId
    const fallback = selected.value?.kind === 'panel' ? selected.value.id : selected.value?.parentId
    const target = page.value.layers.find(
      (entry) => entry.id === (pointed ?? fallback) && entry.kind === 'panel',
    )
    if (!target || isLayerLocked(page.value.layers, target)) {
      editorFeedback.notify('请先选择一个未锁定的漫画格，再拖动切线')
      window.chiyo.setEditing({ isEditing: false })
      return
    }
    if (
      page.value.layers.some(
        (l) =>
          l.parentId === target.id && (l.kind === 'group' || isLayerLocked(page.value!.layers, l)),
      )
    ) {
      editorFeedback.notify('请先解锁格内图层或移出裁切文件夹，再切分画格')
      window.chiyo.setEditing({ isEditing: false })
      return
    }
    preview.value = cloneEditorSnapshot(target)
    gesture.value = {
      pointerId: event.pointerId,
      mode: 'knife',
      swapShot: event.altKey,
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
    annotationService.selectAnnotation(undefined)
    endTransform()
    void commandService.execute({ type: 'selection.set', id: null })
    window.chiyo.setEditing({ isEditing: false })
    return
  }
  if (selected.value?.id !== layer.id) {
    endTransform()
  }
  if (isLayerLocked(page.value.layers, layer) || props.tool !== 'select') {
    if (selected.value?.id !== layer.id) {
      void commandService.execute({ type: 'selection.set', id: layer.id })
    }
    window.chiyo.setEditing({ isEditing: false })
    return
  }
  // 实际开始拖动之前，单击和双击都交给画稿处理。
  if (event.target instanceof Element) {
    clickTarget = event.target
    clickTarget.setPointerCapture(event.pointerId)
  }
  gesture.value = {
    pointerId: event.pointerId,
    frameOnly: event.altKey && layer.kind === 'panel',
    mode: 'move',
    pointerStart: [event.clientX, event.clientY],
    pageId: currentPageId,
    startX: location.x,
    startY: location.y,
    layer: cloneEditorSnapshot(layer),
    revision: state.value.project.revision,
  }
  preview.value = cloneEditorSnapshot(layer)
}

const beginVisibleResize = (
  event: PointerEvent,
  layer: Layer,
  handle: ResizeHandle | 'rotate',
): void => {
  if (
    gesture.value ||
    !event.isPrimary ||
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
  window.chiyo.setEditing({ isEditing: true })
  const location = point(event)
  const snapshot: Layer = cloneEditorSnapshot(layer)
  gesture.value = {
    pointerId: event.pointerId,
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

const handleDown = (event: PointerEvent, handle: ShapeHandle): void => {
  if (
    gesture.value ||
    !event.isPrimary ||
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
  window.chiyo.setEditing({ isEditing: true })
  const location = point(event)
  const layer: Layer = cloneEditorSnapshot(selection.value)
  gesture.value = {
    pointerId: event.pointerId,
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

const translate = async ({
  pageId,
  id,
  ids,
  dx,
  dy,
  isFrameOnly = false,
}: {
  pageId: string
  id: string
  ids: Set<string>
  dx: number
  dy: number
  isFrameOnly?: boolean
}) => {
  const pending = { ids, dx, dy }
  pendingMoves.value = [...pendingMoves.value, pending]
  await commandService.execute({
    type: 'layer.translate',
    pageId,
    id,
    dx,
    dy,
    frameOnly: isFrameOnly,
  })
  pendingMoves.value = pendingMoves.value.filter((entry) => entry !== pending)
}

const nudge = (dx: number, dy: number) => {
  const layer = selected.value
  const paper = page.value
  if (!layer || !paper || gesture.value || editingText.value || isLocked.value) return
  if (session.value && draft.value) {
    draft.value.x += dx
    draft.value.y += dy
    return
  }
  try {
    const ids = translationTargets({ layers: paper.layers, id: layer.id })
    void translate({ pageId: paper.id, id: layer.id, ids, dx, dy })
  } catch (failure) {
    editorFeedback.notify(
      outcome.fromIssue(failure, '未能调整画格，请检查范围和锁定状态。').message,
    )
  }
}

const up = async (event: PointerEvent): Promise<void> => {
  if (event.pointerId !== gesture.value?.pointerId) return
  flushMove()
  const current = gesture.value
  if (current && ['lettering', 'create', 'knife', 'move', 'layout'].includes(current.mode)) {
    applyMove(event)
  }
  const result = preview.value
  if (!current) {
    return
  }
  if (current.layout?.delta.some(Boolean)) {
    committingLayout.value = gutterLayers.value
  }
  gesture.value = undefined
  clickTarget = undefined
  window.chiyo.setEditing({ isEditing: false })
  gutterLayers.value = undefined
  if (canvas.value?.hasPointerCapture(event.pointerId)) {
    canvas.value.releasePointerCapture(event.pointerId)
  }

  if (current.mode === 'lettering') {
    preview.value = undefined
    if (result && page.value?.id === current.pageId) {
      const click =
        current.pointerStart &&
        Math.hypot(
          event.clientX - current.pointerStart[0],
          event.clientY - current.pointerStart[1],
        ) <= 4
      editLettering({
        layer: event.altKey ? result : attachLettering(page.value, result),
        isCreating: true,
        lobe: undefined,
        fit: !!click,
      })
    }
    return
  }

  if (session.value && result) {
    draft.value = result
    preview.value = undefined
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
      const hit = annotationHitPanel({ page: page.value, pageX: cx, pageY: cy })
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
        await annotationService.createAnnotationAt(cx, cy, {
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
        await annotationService.createAnnotationAt(cx, cy, {
          mode: 'local',
          shape: 'rect',
          rect: [Math.max(0, rx), Math.max(0, ry), rw, rh],
          panelId: null,
        })
      }
    } else {
      await annotationService.createAnnotationAt(current.startX, current.startY, {
        mode: 'local',
        shape: 'circle',
      })
    }
    emit('update:tool', 'select')
    return
  }

  if (current.layout) {
    const { panelId, edge, handle, solo: isSolo, delta } = current.layout
    if (!delta[0] && !delta[1]) return
    try {
      await commandService.execute(
        {
          type: 'panel.adjust-layout',
          pageId: current.pageId,
          panelId,
          edge,
          handle,
          solo: isSolo,
          delta: [delta[0], delta[1]],
        },
        current.revision,
      )
    } finally {
      committingLayout.value = undefined
    }
    return
  }
  if (current.gutter) {
    const { before, after, axis } = current.gutter
    if (current.delta) {
      await commandService.execute(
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
    }
    return
  }
  if (!result || !current.layer) {
    preview.value = undefined
    return
  }

  if (current.maskPoints) {
    if (
      current.maskPoints.length >= 3 &&
      Math.abs(area(current.maskPoints)) * result.width * result.height >= 16
    ) {
      await commandService.execute(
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
    const paper = page.value
    const panel = current.layer
    const to = current.end
    if (paper && paper.id === current.pageId && Math.hypot(to[0] - from[0], to[1] - from[1]) >= 8) {
      await commandService.run(async () => {
        const direction = (state.value?.project.binding ?? defaultBinding).direction
        const cut = storyboardService.createSplitAction({
          page: paper,
          panel,
          from,
          to,
          gapPx: props.splitGap,
          direction,
          isSwap: current.swapShot,
        })
        const operationResult = await commandService.execute(cut, current.revision)
        if (panel.storyboardShot && operationResult.success) {
          editorFeedback.notifyUndo('已切为两格，原镜头保留在一格')
        }
      })
    }
  } else if (current.mode === 'handle') {
    if (JSON.stringify(current.layer) !== JSON.stringify(result)) {
      await commandService.execute({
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
  } else if (current.mode === 'create') {
    if (
      current.end &&
      current.pointerStart &&
      page.value?.id === current.pageId &&
      state.value &&
      Math.hypot(event.clientX - current.pointerStart[0], event.clientY - current.pointerStart[1]) >
        4 &&
      Math.abs(current.end[0] - current.startX) >= 8 &&
      Math.abs(current.end[1] - current.startY) >= 8
    ) {
      const operationResult = await commandService.execute(
        createFrameAction(page.value, result, state.value.project.assets),
        current.revision,
      )
      if (operationResult.success && !gesture.value && props.tool === 'panel') {
        emit('update:tool', 'select')
      }
    }
  } else if (current.mode === 'move') {
    const dx = result.x - current.layer.x
    const dy = result.y - current.layer.y
    const id = result.id
    preview.value = undefined
    if (current.movingIds && (dx || dy)) {
      await translate({
        pageId: current.pageId,
        id,
        ids: current.movingIds,
        dx,
        dy,
        isFrameOnly: current.frameOnly,
      })
    } else {
      if (id !== selected.value?.id) {
        await commandService.execute(() =>
          page.value?.id === current.pageId && selected.value?.id !== id
            ? { type: 'selection.set', id }
            : undefined,
        )
      }
    }
    return
  } else if (JSON.stringify(current.layer) !== JSON.stringify(result)) {
    await commandService.execute({
      type: 'layer.update',
      pageId: current.pageId,
      id: result.id,
      patch: { x: result.x, y: result.y, width: result.width, height: result.height },
    })
  }
  if (preview.value === result) {
    preview.value = undefined
  }
}

watch(
  () => props.tool,
  (tool) => {
    if (tool !== 'layout' && gesture.value?.layout) {
      cancel()
    }
  },
)
const cancelGesture = (): boolean => {
  if (paperRegion.value?.cancel()) return true
  if (annotationOverlay.value?.cancelGesture()) return true
  if (!gesture.value) {
    return false
  }
  cancel()
  return true
}

onMounted(() => {
  window.addEventListener('blur', cancelGesture)
  window.addEventListener('keydown', switchShotSide, true)
  window.addEventListener('keyup', switchShotSide, true)
  window.chiyoCanvasPoints = (points) => {
    const matrix = canvas.value?.getScreenCTM()
    const bounds = viewport.value?.getBoundingClientRect()
    if (!matrix || !bounds) {
      throw new UserIssue('画布未就绪')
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
      throw new UserIssue('坐标不在可见画布内，请先适合窗口或调整缩放')
    }
    return projected.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
  }
})

onUnmounted(() => {
  window.removeEventListener('blur', cancelGesture)
  window.removeEventListener('keydown', switchShotSide, true)
  window.removeEventListener('keyup', switchShotSide, true)
  endTransform()
  cancel()
  delete (window as Partial<Window>).chiyoCanvasPoints
})

defineExpose({
  nudge,
  editLettering,
  editingText,
  activeGesture: computed(
    () => !!gesture.value || !!editingText.value || !!paperRegion.value?.drawing,
  ),
  layoutStatus: computed(() => (gesture.value?.layout ? layoutFeedback(gesture.value.layout) : '')),
  layoutAtLimit: computed(() => !!gesture.value?.layout?.limit),
  drawingFrame: computed(() => (gesture.value?.mode === 'create' ? preview.value : undefined)),
  presetHit,
  clearPreset,
  cancelGesture,
  hoverAsset,
  point,
  beginTransform,
  endTransform,
})

const splitEmptyFill = computed(() => {
  return gesture.value?.layer?.storyboardShot ? '#fff' : 'none'
})

const handlePointerCancel = (event: PointerEvent) => {
  if (gesture.value?.pointerId === event.pointerId) {
    cancel()
  }
}
</script>

<style lang="less" scoped>
:where(.view--page-canvas) {
  .gutter-guide {
    stroke: transparent;
    pointer-events: stroke;
    transition: stroke var(--motion-fast) var(--ease-standard);
  }

  .gutter-guide:hover {
    stroke: #80808080;
  }

  &.embedded-viewport {
    width: 100%;
    height: 100%;
    overflow: clip;
    background: transparent;
  }

  &.embedded-viewport .paper-wrap {
    box-shadow: none;
  }
}
</style>
