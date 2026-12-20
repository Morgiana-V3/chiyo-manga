<template>
  <g
    ref="guides"
    data-editor-only="true"
    tabindex="0"
    role="group"
    aria-description="方括号切换格线，方向键微调，按住 Shift 每次调整 10 像素，Alt 仅调一格。"
    class="view--storyboard-layout layout-guides"
    aria-label="分镜版式格线"
    @keydown="key"
    @focus="focusLine"
    @pointermove="isUsingKeys = false"
    @blur="blurLine"
    @pointerleave="hover = undefined"
  >
    <g
      v-for="item in panels"
      :key="item.panel.id"
    >
      <polygon
        class="shape-polygon"
        :data-layout-panel="order.get(item.panel.id)"
        :points="item.points"
        :class="{
          'is-chosen': selectedId === item.panel.id,
          'is-linked': highlighted.has(item.panel.id),
        }"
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
          class="shape-circle"
          r="10.5"
          fill="#116bbe"
          :opacity="selectedId === item.panel.id ? 1 : 0.76"
          stroke="white"
          stroke-width="1"
        />
        <text
          class="vector-text"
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
      @pointerdown.stop.prevent="begin($event, entry.line, 'middle')"
    />
    <g
      v-for="entry in handles"
      :key="entry.key"
      class="toggle-option"
      :data-layout-line="entry.ids"
      :aria-label="'第 ' + entry.ids + ' 格的格线'"
      :style="{ cursor: entry.axis }"
      :class="{ 'is-active': !!drag || active === entry.line }"
      @pointerenter="hover = entry.line"
      @pointerdown.stop.prevent="begin($event, entry.line, 'middle')"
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
      <template v-if="drag || active === entry.line">
        <g
          v-for="side in ends"
          :key="side"
          class="pivot-handle"
          :data-handle="side"
          :class="{ 'is-pivot': focusedLine === entry.line && pinned?.handle === side }"
          :transform="'translate(' + entry[side].join(' ') + ') scale(' + 1 / zoom + ')'"
          cursor="grab"
          @pointerdown.stop.prevent="begin($event, entry.line, side)"
        >
          <circle
            class="shape-circle"
            r="9"
            fill="transparent"
          />
          <circle
            class="shape-circle"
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

<script lang="ts" setup>
/** 绘制整页分格、格序和拖动手柄，预览格边及共享格缝的调整。 */
import { computed, ref, shallowRef } from 'vue'

import type { Layer, Page } from '@/shared/model'
import { layerPaperPoint, panelVertices, type Point } from '@/shared/panel/panel-geometry'
import { readingPanels, type Direction } from '@/shared/panel/panel-order'
import {
  layoutDividers,
  shiftedDivider,
  type LayoutDivider,
  type LayoutHandle,
} from '@/shared/storyboard'
import { layoutDrag, layoutStep, type LayoutDrag } from '@/renderer/src/service/storyboard'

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
  nudge: [drag: LayoutDrag]
  begin: [event: PointerEvent, line: LayoutDivider, handle: LayoutHandle]
}>()
const hover = shallowRef<LayoutDivider>()
const dividers = computed(() => layoutDividers(props.page.layers))
const guides = ref<SVGGElement>()
const isUsingKeys = ref(false)
const pinned = shallowRef<{ panelId: string; index: number; handle: LayoutHandle }>()
const focusedLine = computed(() => {
  const focus = pinned.value
  if (!focus) return
  return dividers.value.find((line) =>
    line.edges.some((edge) => edge.panelId === focus.panelId && edge.index === focus.index),
  )
})
const active = computed(
  () =>
    props.drag?.divider ??
    (!isUsingKeys.value && hover.value && dividers.value.includes(hover.value)
      ? hover.value
      : focusedLine.value),
)
const pin = (line: LayoutDivider, handle: LayoutHandle = 'middle') => {
  const edge = line.edges.find((e) => e.panelId === props.selectedId) ?? line.edges[0]
  pinned.value = { panelId: edge.panelId, index: edge.index, handle }
}
const focusLine = () => {
  if (!focusedLine.value && dividers.value.length) {
    pin(
      dividers.value.find((item) => item.edges.some((e) => e.panelId === props.selectedId)) ??
        dividers.value[0],
    )
  }
}
const begin = (event: PointerEvent, line: LayoutDivider, handle: LayoutHandle) => {
  if (!event.isPrimary || event.button !== 0) return
  isUsingKeys.value = false
  pin(line, handle)
  emit('begin', event, line, handle)
  guides.value?.focus({ preventScroll: true })
}
const key = (event: KeyboardEvent) => {
  if (props.drag || event.ctrlKey || event.metaKey || event.isComposing || !dividers.value.length)
    return
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '[', ']'].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  isUsingKeys.value = true
  hover.value = undefined
  const lines = dividers.value
  const line = focusedLine.value ?? lines[0]
  if (event.key === '[' || event.key === ']') {
    pin(lines[(lines.indexOf(line) + (event.key === '[' ? -1 : 1) + lines.length) % lines.length])
    return
  }
  const point: Point = [(line.start[0] + line.end[0]) / 2, (line.start[1] + line.end[1]) / 2]
  const drag = layoutDrag({
    divider: line,
    handle: pinned.value?.handle ?? 'middle',
    point,
    isSolo: event.altKey,
    selectedId: props.selectedId ?? pinned.value?.panelId,
  })
  drag.delta = layoutStep(line, event.key, event.shiftKey ? 10 : 1)
  emit('nudge', drag)
}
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
const dividerKey = (line: LayoutDivider) => {
  return line.edges.map((e) => e.panelId + '/' + e.index).join(',')
}
// 角点用于旋转。中点在丁字或十字交会处可能与其他手柄重叠，需要稍作避让。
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
      if (Math.abs(offset) > size * 0.36) {
        break
      }
      const t = 0.5 + offset / size
      const [x, y] = point(t)
      if (occupied.some((p) => Math.hypot(x - p[0], y - p[1]) * props.zoom < 21)) {
        continue
      }
      fraction = t
      break
    }
    positions.set(dividerKey(line), fraction)
    occupied.push(point(fraction))
  }
  return positions
})
const blurLine = () => {
  pinned.value = undefined
  isUsingKeys.value = false
}
const handleGeometry = (line: LayoutDivider) => {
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
    // 悬停端点要高于相交或相邻的调整柄，避免无法拖动。
    const top = entries.findIndex((entry) => entry.line === active.value)
    if (top >= 0) {
      entries.push(...entries.splice(top, 1))
    }
    return entries
  }
  const edge = g.divider.edges.find((e) => e.panelId === g.panelId) ?? g.divider.edges[0]
  const line = g.solo ? { start: edge.start, end: edge.end, edges: [edge] } : g.divider
  return [handleGeometry({ ...line, ...shiftedDivider(line, g.handle, g.delta) })]
})
const ends = ['start', 'end'] as const
</script>

<style lang="less" scoped>
:where(.view--storyboard-layout) {
  &.layout-guides {
    --handle-color: #ed732e;

    stroke-linecap: round;
    user-select: none;
    touch-action: none;
  }

  .shape-polygon {
    fill: transparent;
    cursor: default;
    pointer-events: all;
    transition:
      stroke var(--motion-instant),
      fill var(--motion-instant);
  }

  :where(.shape-polygon).is-chosen {
    fill: #2288e00b;
    stroke: #187bca;
  }

  :where(.shape-polygon).is-linked {
    fill: #2784e01c;
  }

  &.layout-guides:focus-visible {
    outline: none;
  }

  .edge {
    stroke: transparent;
    transition: stroke var(--motion-instant);
  }

  .grip,
  :where(.toggle-option).is-active .edge {
    stroke: var(--handle-color);
  }

  :where(.toggle-option).is-active {
    --handle-color: #ef6218;
  }

  &.layout-guides:focus-visible :where(.toggle-option).is-active .grip,
  &.layout-guides :where(.pivot-handle).is-pivot .shape-circle:last-child {
    fill: #ffc79c;
    stroke: #b53c00;
  }
}
</style>
