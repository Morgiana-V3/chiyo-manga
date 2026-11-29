<script setup lang="ts">
import { Pencil, Trash2 } from 'lucide-vue-next'
import { composition } from '../board/composition-context'
import { openMenu } from '../context-menu'
import { computed, ref } from 'vue'
import type { PageAnnotation } from '../../../shared/annotations'
import { panelPoints } from '../../../shared/panel-geometry'
import type { Layer, Page } from '../../../shared/model'
import {
  removeAnnotation,
  reviewAnnotation,
  selectAnnotation,
  selectedAnnotationId,
  updateAnnotation,
} from '../editor'

const props = defineProps<{
  page: Page
  layers: Layer[]
  zoom: number
  annotate: boolean
  svg?: SVGSVGElement
}>()

const emit = defineEmits<{ edit: [id: string] }>()
function pick(annotation: PageAnnotation) {
  composition.inspectorHidden = false
  composition.settingsPage = undefined
  selectAnnotation(annotation.id)
  props.svg?.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
}
function edit(annotation: PageAnnotation) {
  pick(annotation)
  emit('edit', annotation.id)
}
function menu(event: MouseEvent, a: PageAnnotation) {
  pick(a)
  openMenu(event, [
    { label: '编辑批注', run: () => edit(a) },
    { label: '审稿对比', disabled: !a.candidateAssetIds.length, run: () => openReview(a) },
    { label: '删除批注', danger: true, run: () => removeAnnotation(a.id, props.page.id) },
  ])
}
const dragging = ref<{
  id: string
  panel?: Layer
  clientX: number
  clientY: number
  moved: boolean
  startX: number
  startY: number
  originCenter: [number, number]
  originRect?: [number, number, number, number]
  currentCenter: [number, number]
  currentRect?: [number, number, number, number]
}>()

const entries = computed(() =>
  (props.page.annotations ?? []).map((annotation) => ({
    annotation,
    panel: panelFor(annotation),
  })),
)

function panelFor(annotation: PageAnnotation): Layer | undefined {
  return annotation.panelId
    ? props.layers.find((layer) => layer.id === annotation.panelId && layer.kind === 'panel')
    : undefined
}

function toPageCoords(
  annotation: PageAnnotation,
  normalized: [number, number],
  panel?: Layer,
): [number, number] {
  if (!panel) {
    return [normalized[0] * props.page.width, normalized[1] * props.page.height]
  }
  const lx = normalized[0] * panel.width
  const ly = normalized[1] * panel.height
  const rad = (panel.rotation * Math.PI) / 180
  const cx = panel.width / 2
  const cy = panel.height / 2
  const dx = lx - cx
  const dy = ly - cy
  return [
    panel.x + cx + dx * Math.cos(rad) - dy * Math.sin(rad),
    panel.y + cy + dx * Math.sin(rad) + dy * Math.cos(rad),
  ]
}

function effectiveCenter(annotation: PageAnnotation): [number, number] {
  if (dragging.value?.id === annotation.id) {
    return dragging.value.currentCenter
  }
  return annotation.region.center
}

function effectiveRect(annotation: PageAnnotation): [number, number, number, number] | undefined {
  if (dragging.value?.id === annotation.id) {
    return dragging.value.currentRect
  }
  return annotation.region.rect
}

function statusColor(status: PageAnnotation['status']): string {
  if (status === 'running' || status === 'queued') {
    return '#5aa9e6'
  }
  if (status === 'ready') {
    return '#49c487'
  }
  if (status === 'adopted') {
    return '#70b88a'
  }
  if (status === 'failed') {
    return '#e56b6f'
  }
  return '#e87ca0'
}

function clientToPaper(event: PointerEvent): [number, number] {
  const matrix = props.svg?.getScreenCTM()
  if (!matrix) {
    return [0, 0]
  }
  const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return [pt.x, pt.y]
}

function startDrag(event: PointerEvent, annotation: PageAnnotation): void {
  if (event.button !== 0) {
    return
  }
  event.stopPropagation()
  event.preventDefault()
  pick(annotation)
  const panel = panelFor(annotation)
  const [startX, startY] = clientToPaper(event)
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  dragging.value = {
    id: annotation.id,
    clientX: event.clientX,
    clientY: event.clientY,
    moved: false,
    panel,
    startX,
    startY,
    originCenter: [...annotation.region.center],
    originRect: annotation.region.rect ? [...annotation.region.rect] : undefined,
    currentCenter: [...annotation.region.center],
    currentRect: annotation.region.rect ? [...annotation.region.rect] : undefined,
  }
}

function moveDrag(event: PointerEvent): void {
  const current = dragging.value
  if (!current) {
    return
  }
  event.stopPropagation()
  if (
    !current.moved &&
    Math.hypot(event.clientX - current.clientX, event.clientY - current.clientY) <= 5
  )
    return
  current.moved = true
  const [x, y] = clientToPaper(event)
  const dx = x - current.startX
  const dy = y - current.startY
  const boxW = current.panel ? current.panel.width : props.page.width
  const boxH = current.panel ? current.panel.height : props.page.height
  const rad = current.panel ? (-current.panel.rotation * Math.PI) / 180 : 0
  const ldx = dx * Math.cos(rad) - dy * Math.sin(rad)
  const ldy = dx * Math.sin(rad) + dy * Math.cos(rad)
  const nx = Math.min(1, Math.max(0, current.originCenter[0] + ldx / boxW))
  const ny = Math.min(1, Math.max(0, current.originCenter[1] + ldy / boxH))
  current.currentCenter = [nx, ny]
  if (current.originRect) {
    const [rx, ry, rw, rh] = current.originRect
    const nextRx = Math.min(1 - rw, Math.max(0, rx + ldx / boxW))
    const nextRy = Math.min(1 - rh, Math.max(0, ry + ldy / boxH))
    current.currentRect = [nextRx, nextRy, rw, rh]
  }
}

async function endDrag(event: PointerEvent, annotation: PageAnnotation): Promise<void> {
  const current = dragging.value
  if (!current || current.id !== annotation.id) {
    return
  }
  event.stopPropagation()
  dragging.value = undefined
  if (
    current.moved &&
    (current.currentCenter[0] !== current.originCenter[0] ||
      current.currentCenter[1] !== current.originCenter[1])
  ) {
    await updateAnnotation(
      annotation.id,
      {
        region: {
          ...annotation.region,
          center: current.currentCenter,
          ...(current.currentRect ? { rect: current.currentRect } : {}),
        },
      },
      props.page.id,
    )
  }
}

function openReview(annotation: PageAnnotation): void {
  selectAnnotation(annotation.id)
  if (annotation.candidateAssetIds.length) {
    reviewAnnotation(annotation.id, props.page.id)
  }
}
function cancelGesture() {
  if (!dragging.value) return false
  dragging.value = undefined
  return true
}
defineExpose({ cancelGesture })
</script>

<template>
  <g
    class="annotation-overlay"
    data-editor-only="true"
  >
    <g
      v-for="{ annotation, panel } in entries"
      :key="annotation.id"
      class="annotation-item"
      :class="{ selected: annotation.id === selectedAnnotationId }"
    >
      <g
        v-if="panel && annotation.mode === 'whole-panel'"
        :transform="`translate(${panel.x} ${panel.y}) rotate(${panel.rotation} ${panel.width / 2} ${panel.height / 2})`"
        pointer-events="none"
      >
        <polygon
          :points="panelPoints(panel)"
          :fill="statusColor(annotation.status)"
          fill-opacity="0.1"
          :stroke="statusColor(annotation.status)"
          :stroke-width="(annotation.id === selectedAnnotationId ? 2.5 : 1.5) / zoom"
          :stroke-dasharray="`${8 / zoom} ${5 / zoom}`"
        />
      </g>

      <g
        v-else-if="annotation.region.shape === 'circle'"
        :pointer-events="annotate ? 'stroke' : 'none'"
        @pointerdown.stop.prevent="pick(annotation)"
      >
        <circle
          :cx="toPageCoords(annotation, effectiveCenter(annotation), panel)[0]"
          :cy="toPageCoords(annotation, effectiveCenter(annotation), panel)[1]"
          :r="
            (annotation.region.radius ?? 0.15) *
            Math.min(panel ? panel.width : page.width, panel ? panel.height : page.height)
          "
          :fill="statusColor(annotation.status)"
          fill-opacity="0.16"
          :stroke="statusColor(annotation.status)"
          :stroke-width="(annotation.id === selectedAnnotationId ? 2.4 : 1.5) / zoom"
          :stroke-dasharray="`${6 / zoom} ${4 / zoom}`"
        />
      </g>

      <g
        v-else-if="annotation.region.shape === 'rect' && effectiveRect(annotation)"
        :transform="
          panel
            ? `translate(${panel.x} ${panel.y}) rotate(${panel.rotation} ${panel.width / 2} ${panel.height / 2})`
            : undefined
        "
        :pointer-events="annotate ? 'stroke' : 'none'"
        @pointerdown.stop.prevent="pick(annotation)"
      >
        <rect
          :x="effectiveRect(annotation)![0] * (panel ? panel.width : page.width)"
          :y="effectiveRect(annotation)![1] * (panel ? panel.height : page.height)"
          :width="effectiveRect(annotation)![2] * (panel ? panel.width : page.width)"
          :height="effectiveRect(annotation)![3] * (panel ? panel.height : page.height)"
          :fill="statusColor(annotation.status)"
          fill-opacity="0.16"
          :stroke="statusColor(annotation.status)"
          :stroke-width="(annotation.id === selectedAnnotationId ? 2.4 : 1.5) / zoom"
          :stroke-dasharray="`${6 / zoom} ${4 / zoom}`"
        />
      </g>

      <g
        class="annotation-pin"
        :transform="`translate(${toPageCoords(annotation, effectiveCenter(annotation), panel)[0]} ${toPageCoords(annotation, effectiveCenter(annotation), panel)[1]})`"
        @pointerdown="startDrag($event, annotation)"
        @pointermove="moveDrag"
        @contextmenu.stop.prevent="menu($event, annotation)"
        @pointercancel="cancelGesture"
        @pointerup="endDrag($event, annotation)"
        @dblclick.stop="openReview(annotation)"
      >
        <circle
          :r="(annotation.id === selectedAnnotationId ? 15 : 13) / zoom"
          :fill="statusColor(annotation.status)"
          stroke="#1b1c20"
          :stroke-width="2 / zoom"
        />
        <text
          :font-size="11 / zoom"
          font-weight="700"
          fill="#141518"
          text-anchor="middle"
          dominant-baseline="central"
          pointer-events="none"
        >
          {{ annotation.index }}
        </text>
      </g>
      <g
        v-if="annotation.id === selectedAnnotationId"
        :transform="`translate(${toPageCoords(annotation, effectiveCenter(annotation), panel)[0]} ${toPageCoords(annotation, effectiveCenter(annotation), panel)[1]}) scale(${1 / zoom})`"
      >
        <foreignObject
          :x="
            toPageCoords(annotation, effectiveCenter(annotation), panel)[0] * zoom + 76 >
            page.width * zoom
              ? -76
              : 18
          "
          :y="
            Math.min(
              -1,
              Math.max(
                -28,
                -toPageCoords(annotation, effectiveCenter(annotation), panel)[1] * zoom,
              ),
            )
          "
          width="58"
          height="28"
        >
          <div
            class="pin-actions"
            @pointerdown.stop
            @dblclick.stop
          >
            <button
              title="编辑批注"
              aria-label="编辑批注"
              @click.stop="edit(annotation)"
            >
              <Pencil :size="13" />
            </button>
            <button
              title="删除批注"
              aria-label="删除批注"
              @click.stop="removeAnnotation(annotation.id, page.id)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </foreignObject>
      </g>
    </g>
  </g>
</template>

<style scoped lang="less">
.pin-actions {
  display: flex;
  width: fit-content;
  padding: 2px;
  background: #27252b;
  border-radius: 12px;
}

.pin-actions button {
  width: 24px;
  height: 22px;
  min-height: 0;
  padding: 0;
  color: #efdee6;
  border: 0;
  background: transparent;
}

.pin-actions button:last-child {
  color: #ee899a;
}

.annotation-pin {
  cursor: grab;

  &:active {
    cursor: grabbing;
  }
}
</style>
