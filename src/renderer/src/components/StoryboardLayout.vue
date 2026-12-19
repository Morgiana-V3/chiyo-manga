<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import type { Layer, Page } from '../../../shared/model'
import { layerPaperPoint, panelVertices, type Point } from '../../../shared/panel-geometry'
import { readingPanels, type Direction } from '../../../shared/panel-order'
import {
  layoutDividers,
  shiftedDivider,
  type LayoutDivider,
  type LayoutHandle,
} from '../../../shared/storyboard-layout'
import type { LayoutDrag } from '../board/layout-drag'

const props = defineProps<{
  page: Page
  preview?: Layer[]
  selectedId?: string | null
  direction: Direction
  zoom: number
  drag?: LayoutDrag
}>()
const emit = defineEmits<{
  select: [event: PointerEvent, panel: Layer]
  begin: [event: PointerEvent, line: LayoutDivider, handle: LayoutHandle]
}>()
const hover = shallowRef<LayoutDivider>()
const dividers = computed(() => layoutDividers(props.page.layers))
const active = computed(() => props.drag?.divider ?? hover.value)
const highlighted = computed(
  () =>
    new Set(
      active.value?.edges
        .filter((e) => !props.drag?.solo || props.drag.panelId === e.panelId)
        .map((e) => e.panelId),
    ),
)
const order = computed(
  () => new Map(readingPanels(props.page, props.direction).map((p, i) => [p.id, i + 1])),
)
const panels = computed(() =>
  (props.preview ?? props.page.layers)
    .filter((p) => order.value.has(p.id))
    .map((panel) => {
      const pts = panelVertices(panel).map(([x, y]) =>
        layerPaperPoint(panel, [x * panel.width, y * panel.height]),
      )
      const center: Point = [0, 0]
      for (const [x, y] of pts) {
        center[0] += x / pts.length
        center[1] += y / pts.length
      }
      return { panel, points: pts.join(' '), center }
    }),
)
function dividerKey(line: LayoutDivider) {
  return line.edges.map((e) => e.panelId + '/' + e.index).join(',')
}
// Reserve the corners for rotation. At a T-junction or four-way crossing
// a midpoint can land on a different control, so move it just clear.
const gripPositions = computed(() => {
  const occupied = dividers.value.flatMap((d) => [d.start, d.end])
  const positions = new Map<string, number>()
  for (const line of dividers.value) {
    const dx = line.end[0] - line.start[0]
    const dy = line.end[1] - line.start[1]
    const size = Math.hypot(dx, dy) * props.zoom
    const point = (t: number): Point => [line.start[0] + t * dx, line.start[1] + t * dy]
    let fraction = 0.5
    for (const offset of [0, -23, 23, -46, 46, -69, 69]) {
      if (Math.abs(offset) > size * 0.36) break
      const t = 0.5 + offset / size
      const [x, y] = point(t)
      if (occupied.some((p) => Math.hypot(x - p[0], y - p[1]) * props.zoom < 21)) continue
      fraction = t
      break
    }
    positions.set(dividerKey(line), fraction)
    occupied.push(point(fraction))
  }
  return positions
})
function handleGeometry(line: LayoutDivider) {
  const { start, end } = line
  const key = dividerKey(line)
  const fraction = gripPositions.value.get(key) ?? 0.5
  const x = start[0] + fraction * (end[0] - start[0])
  const y = start[1] + fraction * (end[1] - start[1])
  const angle = (Math.atan2(end[1] - start[1], end[0] - start[0]) * 180) / Math.PI
  return {
    line,
    start,
    end,
    key,
    axis: Math.abs(end[1] - start[1]) > Math.abs(end[0] - start[0]) ? 'ew-resize' : 'ns-resize',
    transform: 'translate(' + x + ' ' + y + ') rotate(' + angle + ') scale(' + 1 / props.zoom + ')',
    ids: line.edges
      .map((e) => order.value.get(e.panelId))
      .sort((a, b) => (a ?? 0) - (b ?? 0))
      .join('、'),
  }
}
const handles = computed(() => {
  const g = props.drag
  if (!g) {
    const entries = dividers.value.map(handleGeometry)
    // Keep the hovered endpoints above intersecting or adjoining handles.
    const top = entries.findIndex((entry) => entry.line === hover.value)
    if (top >= 0) entries.push(...entries.splice(top, 1))
    return entries
  }
  const edge = g.divider.edges.find((e) => e.panelId === g.panelId) ?? g.divider.edges[0]
  const line = g.solo ? { start: edge.start, end: edge.end, edges: [edge] } : g.divider
  return [handleGeometry({ ...line, ...shiftedDivider(line, g.handle, g.delta) })]
})
const ends = ['start', 'end'] as const
</script>

<template>
  <g
    data-editor-only="true"
    class="layout-guides"
    aria-label="分镜版式格线"
    @pointerleave="hover = undefined"
  >
    <g
      v-for="item in panels"
      :key="item.panel.id"
    >
      <polygon
        :data-layout-panel="order.get(item.panel.id)"
        :points="item.points"
        :class="{ chosen: selectedId === item.panel.id, linked: highlighted.has(item.panel.id) }"
        :stroke-width="2 / zoom"
        @pointerenter="hover = undefined"
        @pointerdown.stop="emit('select', $event, item.panel)"
      />
      <g
        v-if="!drag"
        :transform="'translate(' + item.center.join(' ') + ') scale(' + 1 / zoom + ')'"
        pointer-events="none"
      >
        <circle
          r="10.5"
          fill="#116bbe"
          :opacity="selectedId === item.panel.id ? 1 : 0.76"
          stroke="white"
          stroke-width="1"
        />
        <text
          text-anchor="middle"
          y="4"
          font-size="12"
          font-weight="600"
          fill="white"
          >{{ order.get(item.panel.id) }}</text
        >
      </g>
    </g>
    <line
      v-for="entry in handles"
      :key="'hit-' + entry.key"
      :x1="entry.start[0]"
      :y1="entry.start[1]"
      :x2="entry.end[0]"
      :y2="entry.end[1]"
      :stroke-width="15 / zoom"
      :style="{ cursor: entry.axis }"
      stroke="transparent"
      pointer-events="stroke"
      @pointerenter="hover = entry.line"
      @pointerdown.stop.prevent="emit('begin', $event, entry.line, 'middle')"
    />
    <g
      v-for="entry in handles"
      :key="entry.key"
      :data-layout-line="entry.ids"
      :aria-label="'第 ' + entry.ids + ' 格的格线'"
      :style="{ cursor: entry.axis }"
      :class="{ active: !!drag || hover === entry.line }"
      @pointerenter="hover = entry.line"
      @pointerdown.stop.prevent="emit('begin', $event, entry.line, 'middle')"
    >
      <line
        class="edge"
        :x1="entry.start[0]"
        :y1="entry.start[1]"
        :x2="entry.end[0]"
        :y2="entry.end[1]"
        :stroke-width="3.5 / zoom"
        pointer-events="none"
      />
      <g
        :transform="entry.transform"
        data-handle="middle"
      >
        <line
          y1="-10"
          y2="10"
          stroke="transparent"
          stroke-width="16"
          pointer-events="stroke"
        />
        <line
          y1="-10"
          y2="10"
          stroke="white"
          stroke-width="6"
          pointer-events="none"
        />
        <line
          y1="-10"
          y2="10"
          class="grip"
          stroke-width="4.5"
          pointer-events="none"
        />
      </g>
      <template v-if="drag || hover === entry.line">
        <g
          v-for="side in ends"
          :key="side"
          :data-handle="side"
          :transform="'translate(' + entry[side].join(' ') + ') scale(' + 1 / zoom + ')'"
          cursor="grab"
          @pointerdown.stop.prevent="emit('begin', $event, entry.line, side)"
        >
          <circle
            r="9"
            fill="transparent"
          />
          <circle
            r="4.5"
            fill="white"
            stroke="#e46220"
            stroke-width="2"
            pointer-events="none"
          />
        </g>
      </template>
    </g>
  </g>
</template>

<style scoped lang="less">
.layout-guides {
  --handle-color: #ed732e;

  stroke-linecap: round;
  touch-action: none;
  user-select: none;
}

polygon {
  fill: transparent;
  cursor: default;
  pointer-events: all;
}

.chosen {
  stroke: #187bca;
  fill: #2288e00b;
}

.linked {
  fill: #2784e01c;
}

.edge {
  stroke: transparent;
}

.grip,
.active .edge {
  stroke: var(--handle-color);
}

.active {
  --handle-color: #ef6218;
}
</style>
