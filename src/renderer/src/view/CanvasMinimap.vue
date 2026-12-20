<template>
  <svg
    class="view--canvas-minimap canvas-minimap vector-img"
    aria-label="画布小地图"
    data-canvas-control
    :class="{ 'is-dragging': drag }"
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
      class="mini-edge shape-path"
    />
    <rect
      v-for="el in elements"
      :key="el.id"
      class="mini-node shape-rect"
      :x="el.x"
      :y="el.y"
      :width="el.width"
      :height="el.height"
      :class="{
        'is-selected': selected.has(el.id),
        'mini-node--group': el.kind === 'group',
        'mini-node--page': el.kind === 'page',
        'mini-node--image': el.kind === 'image',
      }"
    />
    <rect
      class="mini-view shape-rect"
      v-bind="view"
    />
  </svg>
</template>

<script lang="ts" setup>
/** 将画布边界、节点和当前视口缩绘到导航图，支持点击与拖动定位。 */
import { computed, shallowRef } from 'vue'

import { enclosingBox, type BoardBox } from '@/renderer/src/service/board-geometry'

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

// 拖动中场景范围会改变，每次位移都按当前视图框换算。
const drag = shallowRef<{ pointer: number; last: Point }>()
const local = (event: PointerEvent, svg: SVGSVGElement) => {
  const matrix = svg.getScreenCTM()?.inverse()
  return matrix && new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
}
const begin = (event: PointerEvent) => {
  if (event.button !== 0 || !event.isPrimary) return
  const svg = event.currentTarget as SVGSVGElement
  const p = local(event, svg)
  if (!p) return
  svg.setPointerCapture(event.pointerId)
  drag.value = { pointer: event.pointerId, last: { x: event.clientX, y: event.clientY } }
  const box = props.view
  if (p.x < box.x || p.x > box.x + box.width || p.y < box.y || p.y > box.y + box.height) {
    emit('navigate', { x: p.x, y: p.y })
  }
}
const move = (event: PointerEvent) => {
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
const end = (event: PointerEvent) => {
  if (drag.value?.pointer === event.pointerId) {
    drag.value = undefined
  }
}
</script>

<style lang="less" scoped>
:where(.view--canvas-minimap) {
  &.canvas-minimap {
    position: absolute;
    z-index: 100002;
    bottom: calc(var(--workspace-edge, 12px) + 40px);
    left: var(--workspace-edge, 12px);
    width: min(192px, calc((100% - var(--board-right-inset, 0px)) * 0.36));
    height: min(112px, 18%);
    border: 1px solid var(--workspace-line, var(--line));
    border-radius: 8px;
    background: var(--surface);
    box-shadow: var(--popover-shadow);
    cursor: grab;
    touch-action: none;
  }

  @media (height <= 870px) {
    &.canvas-minimap {
      left: calc(var(--rail-width) + var(--workspace-edge) + 6px);
    }
  }

  &.canvas-minimap.is-dragging {
    cursor: grabbing;
  }

  &.canvas-minimap :is(.shape-rect, .shape-path) {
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

  .mini-node.mini-node--group,
  .mini-node.mini-node--page {
    fill: #515862;
    fill-opacity: 0.55;
  }

  .mini-node.mini-node--image {
    fill: #8a839e;
  }

  .mini-node.is-selected {
    stroke: var(--text);
    stroke-width: 1.5;
  }

  .mini-view {
    fill: var(--text);
    fill-opacity: 0.07;
    stroke: var(--text);
    stroke-width: 1.2;
  }

  &.canvas-minimap.is-dragging .mini-view {
    fill-opacity: 0.14;
  }
}
</style>
