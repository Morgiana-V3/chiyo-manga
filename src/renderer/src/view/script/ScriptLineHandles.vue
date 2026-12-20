<template>
  <svg
    ref="sheet"
    :viewBox="'0 0 ' + page.width + ' ' + page.height"
    class="view--script-line-handles script-handles vector-img"
    aria-hidden="true"
  >
    <rect
      v-for="item in entries"
      :key="item.link.anchor.at"
      class="toggle-option shape-rect"
      :x="item.layer.x"
      :y="item.layer.y"
      :width="item.layer.width"
      :height="item.layer.height"
      :class="{ 'is-active': item.link.anchor.at === active && !move?.moving }"
      rx="4"
      vector-effect="non-scaling-stroke"
      @pointerdown.stop.prevent="down($event, item)"
      @pointermove="track"
      @pointerup.stop="end"
      @lostpointercapture="cancel"
      @pointercancel="cancel"
      @click.stop
    >
      <title>拖动调整「{{ item.layer.text }}」的位置</title>
    </rect>
    <g
      v-if="ghost"
      opacity=".84"
      pointer-events="none"
    >
      <LayerVisual :layer="ghost" />
    </g>
  </svg>
</template>

<script lang="ts" setup>
/** 为剧本行提供可拖入画格的操作入口，保留原文及来源编号。 */
import { computed, ref } from 'vue'

import type { Layer, Page } from '@/shared/model'
import type { PlacedLine } from '@/renderer/src/service/script'
import { frameAt } from '@/shared/book/reader-frames'
import LayerVisual from '@/renderer/src/view/layer/LayerVisual.vue'

const props = defineProps<{
  page: Page
  frames: Layer[]
  entries: PlacedLine[]
  active?: number
  disabled: boolean
}>()
const emit = defineEmits<{
  select: [offset: number]
  dragging: [offset?: number]
  drop: [offset: number, id: string, point: { x: number; y: number }]
}>()
const sheet = ref<SVGSVGElement>()
const move = ref<{
  id: number
  from: number
  dx: number
  dy: number
  x: number
  y: number
  moving: boolean
}>()
const ghost = computed(() => {
  const m = move.value
  if (!m?.moving) return undefined
  const layer = props.entries.find((item) => item.link.anchor.at === m.from)?.layer
  if (layer) return { ...layer, x: m.x - layer.width / 2, y: m.y - layer.height / 2 }
  return undefined
})
const locate = (event: PointerEvent) => {
  const matrix = sheet.value?.getScreenCTM()
  if (matrix) return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
}
const down = (event: PointerEvent, entry: PlacedLine) => {
  if (props.disabled || move.value || event.button || !event.isPrimary) return
  const point = locate(event)
  if (!point) return
  const x = entry.layer.x + entry.layer.width / 2
  const y = entry.layer.y + entry.layer.height / 2
  const from = entry.link.anchor.at
  move.value = { from, id: event.pointerId, x, y, dx: point.x - x, dy: point.y - y, moving: false }
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  emit('select', from)
}
const track = (event: PointerEvent) => {
  const m = move.value
  if (!m || m.id !== event.pointerId) return
  const point = locate(event)
  if (!point) return
  if (!m.moving) {
    if (Math.hypot(point.x - m.dx - m.x, point.y - m.dy - m.y) < 4) return
    emit('dragging', m.from)
    m.moving = true
  }
  m.x = point.x - m.dx
  m.y = point.y - m.dy
}
const cancel = (event?: PointerEvent) => {
  if (!move.value || (event && event.pointerId !== move.value.id)) return
  move.value = undefined
  emit('dragging')
}
const end = (event: PointerEvent) => {
  const m = move.value
  if (!m || m.id !== event.pointerId) return
  track(event)
  if (m.moving) {
    const target = frameAt({ page: props.page, frames: props.frames, x: m.x, y: m.y })
    if (target) {
      emit('drop', m.from, target.id, { x: m.x, y: m.y })
    }
  }
  cancel()
}
defineExpose({ cancel: () => cancel() })
</script>

<style lang="less" scoped>
:where(.view--script-line-handles) {
  &.script-handles {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .shape-rect {
    fill: transparent;
    cursor: grab;
    pointer-events: all;
    touch-action: none;
  }

  .shape-rect.is-active,
  .shape-rect:hover {
    stroke: #404046;
    stroke-width: 1px;
    stroke-dasharray: 4 2;
    filter: drop-shadow(0 0 1px #fff);
  }

  .shape-rect:active {
    stroke: none;
    cursor: grabbing;
  }
}
</style>
