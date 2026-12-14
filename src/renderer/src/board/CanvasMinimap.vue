<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { enclosingBox, type BoardBox } from './geometry'

type Point = { x: number; y: number }
const props = defineProps<{
  elements: (BoardBox & { id: string; kind: string })[]
  edges: string
  view: BoardBox
  selected: ReadonlySet<string>
}>()
const emit = defineEmits<{ navigate: [point: Point]; zoom: [factor: number] }>()
const center = (box: BoardBox) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const scene = computed(() => {
  const bounds = enclosingBox([...props.elements, props.view])!
  const padding = Math.max(1, Math.max(bounds.width, bounds.height) * 0.06)
  return [
    bounds.x - padding,
    bounds.y - padding,
    bounds.width + padding * 2,
    bounds.height + padding * 2,
  ].join(' ')
})

// Measure each delta in the current viewBox as the scene grows and shrinks during a drag.
const drag = shallowRef<{ pointer: number; last: Point }>()
function local(event: PointerEvent, svg: SVGSVGElement) {
  const matrix = svg.getScreenCTM()?.inverse()
  return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
}
function begin(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  const svg = event.currentTarget as SVGSVGElement
  const p = local(event, svg)
  if (!p) return
  svg.setPointerCapture(event.pointerId)
  drag.value = { pointer: event.pointerId, last: { x: event.clientX, y: event.clientY } }
  const box = props.view
  if (p.x < box.x || p.x > box.x + box.width || p.y < box.y || p.y > box.y + box.height)
    emit('navigate', { x: p.x, y: p.y })
}
function move(event: PointerEvent) {
  const current = drag.value
  if (current?.pointer !== event.pointerId) return
  const svg = event.currentTarget as SVGSVGElement
  const scale = svg.getScreenCTM()?.a
  const dx = event.clientX - current.last.x
  const dy = event.clientY - current.last.y
  current.last = { x: event.clientX, y: event.clientY }
  if (!scale || (!dx && !dy)) return
  const mid = center(props.view)
  emit('navigate', { x: mid.x + dx / scale, y: mid.y + dy / scale })
}
function end(event: PointerEvent) {
  if (drag.value?.pointer === event.pointerId) drag.value = undefined
}
</script>

<template>
  <svg
    class="canvas-minimap"
    aria-label="画布小地图"
    data-canvas-control
    :class="{ dragging: drag }"
    :viewBox="scene"
    @pointerdown.stop.prevent="begin"
    @pointermove.stop="move"
    @pointerup.stop="end"
    @pointercancel.stop="end"
    @lostpointercapture="end"
    @contextmenu.stop.prevent
    @wheel.stop.prevent="emit('zoom', Math.exp(-$event.deltaY * 0.0015))"
  >
    <path
      :d="edges"
      fill="none"
      class="mini-edge"
    />
    <rect
      v-for="el in elements"
      :key="el.id"
      :x="el.x"
      :y="el.y"
      :width="el.width"
      :height="el.height"
      :class="['mini-node', el.kind, { selected: selected.has(el.id) }]"
    />
    <rect
      class="mini-view"
      v-bind="view"
    />
  </svg>
</template>

<style scoped>
.canvas-minimap {
  position: absolute;
  z-index: 100002;
  bottom: calc(var(--workspace-edge, 12px) + 40px);
  left: var(--workspace-edge, 12px);
  width: min(192px, (100% - var(--board-right-inset, 0px)) * 0.36);
  height: min(112px, 18%);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: 8px;
  background: var(--surface);
  box-shadow: var(--popover-shadow);
  cursor: grab;
  touch-action: none;
}

@media (height <= 870px) {
  .canvas-minimap {
    left: calc(var(--rail-width) + var(--workspace-edge) + 6px);
  }
}

.canvas-minimap.dragging {
  cursor: grabbing;
}

.canvas-minimap :is(rect, path) {
  vector-effect: non-scaling-stroke;
}

.mini-edge {
  stroke: var(--text-muted);
  stroke-width: 0.7;
}

.mini-node {
  fill: #787c87;
  stroke: #aaaeba;
  stroke-width: 0.6;
}

.mini-node.group,
.mini-node.page {
  fill: #515862;
  fill-opacity: 0.55;
}

.mini-node.image {
  fill: #8a839e;
}

.mini-node.selected {
  stroke: var(--text);
  stroke-width: 1.5;
}

.mini-view {
  fill: var(--text);
  fill-opacity: 0.07;
  stroke: var(--text);
  stroke-width: 1.2;
}

.canvas-minimap.dragging .mini-view {
  fill-opacity: 0.14;
}
</style>
