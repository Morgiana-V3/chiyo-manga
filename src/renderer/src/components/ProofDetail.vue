<script setup lang="ts">
import { computed } from 'vue'
import type { Point } from '../../../shared/panel-geometry'
const props = defineProps<{
  title: string
  source: string
  width: number
  height: number
  focus: Point
  span: number
}>()
const emit = defineEmits<{ 'update:focus': [Point]; 'update:span': [number]; detail: [Point] }>()
const center = computed(() => [props.focus[0] * props.width, props.focus[1] * props.height])
function pick(event: PointerEvent, detail = false) {
  const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM()
  if (!matrix) return
  const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const x = position.x / props.width
  const y = position.y / props.height
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
    if (detail) emit('detail', [x, y])
    else emit('update:focus', [x, y])
  }
}
function nudge(event: KeyboardEvent) {
  const deltas: Record<string, Point> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const delta = deltas[event.key]
  if (!delta) return
  event.preventDefault()
  const step = event.shiftKey ? 10 : 1
  emit('update:focus', [
    Math.min(1, Math.max(0, props.focus[0] + (delta[0] * step) / props.width)),
    Math.min(1, Math.max(0, props.focus[1] + (delta[1] * step) / props.height)),
  ])
}
</script>
<template>
  <section class="proof-detail">
    <h3>{{ title }}</h3>
    <svg
      class="proof-map"
      :aria-label="title + '取景'"
      tabindex="0"
      :viewBox="`0 0 ${width} ${height}`"
      @pointerdown="pick"
      @keydown="nudge"
    >
      <image
        :href="source"
        :width="width"
        :height="height"
      />
      <slot name="overview" />
      <rect
        :x="center[0] - span / 2"
        :y="center[1] - span / 2"
        :width="span"
        :height="span"
        fill="none"
        stroke="#e46387"
        vector-effect="non-scaling-stroke"
        stroke-width="2"
      />
    </svg>
    <svg
      class="proof-closeup"
      :aria-label="title + '局部'"
      :viewBox="`${center[0] - span / 2} ${center[1] - span / 2} ${span} ${span}`"
      @pointerdown="pick($event, true)"
    >
      <image
        :href="source"
        :width="width"
        :height="height"
      />
      <slot />
    </svg>
    <label
      >取景宽度 {{ span }} px<input
        type="range"
        :aria-label="title + '取景宽度'"
        :value="span"
        min="32"
        max="1024"
        step="1"
        @input="emit('update:span', Number(($event.target as HTMLInputElement).value))"
    /></label>
  </section>
</template>
<style scoped lang="less">
.proof-detail {
  min-width: 0;
}

.proof-detail h3 {
  margin: 0 0 8px;
}

.proof-detail svg {
  display: block;
  width: 100%;
  background: #18191e;
}

.proof-map {
  height: clamp(84px, 17vh, 165px);
  cursor: crosshair;
}

.proof-detail .proof-closeup {
  width: min(100%, 26vh);
  aspect-ratio: 1;
  margin: 6px auto;
}

.proof-detail input {
  width: 100%;
}
</style>
