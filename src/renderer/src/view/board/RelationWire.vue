<template>
  <g class="view--relation-wire wire-group">
    <path
      ref="line"
      class="wire-line"
      :d="path"
    />
    <defs v-if="flow && flowVector">
      <linearGradient
        :id="gradientId"
        gradientUnits="userSpaceOnUse"
        spreadMethod="repeat"
        :x1="flowVector.start.x"
        :y1="flowVector.start.y"
        :x2="flowVector.end.x"
        :y2="flowVector.end.y"
      >
        <stop
          offset="0"
          class="wire-flow-stop-head"
          stop-opacity="0"
        />
        <stop
          offset=".3"
          class="wire-flow-stop-head"
          stop-opacity="0"
        />
        <stop
          offset=".42"
          class="wire-flow-stop-head"
          stop-opacity=".35"
        />
        <stop
          offset=".5"
          class="wire-flow-stop-head"
          stop-opacity=".95"
        />
        <stop
          offset=".58"
          class="wire-flow-stop-tail"
          stop-opacity=".8"
        />
        <stop
          offset=".7"
          class="wire-flow-stop-tail"
          stop-opacity="0"
        />
        <stop
          offset="1"
          class="wire-flow-stop-tail"
          stop-opacity="0"
        />
        <animateTransform
          attributeName="gradientTransform"
          type="translate"
          from="0 0"
          :to="flowVector.shift"
          :dur="flowVector.duration"
          repeatCount="indefinite"
        />
      </linearGradient>
    </defs>
    <path
      v-if="flow && flowVector"
      class="wire-flow"
      :d="path"
      :stroke="'url(#' + gradientId + ')'"
      aria-hidden="true"
    />
    <slot />
  </g>
</template>

<script lang="ts" setup>
/** 在画布上绘制一条关系连线，根据两端节点与交互状态显示方向和选中反馈。 */
import { computed, ref, useId, watchPostEffect } from 'vue'

const props = defineProps<{ path: string; flow: boolean }>()
const line = ref<SVGPathElement>()
const ends = ref<{ start: DOMPoint; end: DOMPoint; length: number }>()
watchPostEffect(() => {
  if (!props.flow || !props.path || !line.value) return
  const length = line.value.getTotalLength()
  const start = line.value.getPointAtLength(0)
  const end = line.value.getPointAtLength(length)
  ends.value = { start, end, length }
})

// 关联线使用循环渐变，每次平移一个完整周期以保持首尾连续。
const gradientId = 'wire-flow-' + useId()
const flowVector = computed(() => {
  const value = ends.value
  if (!value) return
  const dx = value.end.x - value.start.x
  const dy = value.end.y - value.start.y
  if (Math.hypot(dx, dy) < 1) return
  return {
    ...value,
    shift: dx + ' ' + dy,
    duration: Math.min(3.6, Math.max(1.6, value.length / 260)) + 's',
  }
})
</script>

<style lang="less" scoped>
:where(.view--relation-wire) {
  &.wire-group.is-active {
    --canvas-edge-width: 1.25px;
  }

  &.wire-group.is-editing {
    --canvas-edge-width: 1.75px;
  }

  .wire-line {
    stroke: var(--color-wire-idle);
    stroke-width: calc(var(--canvas-edge-width, 1px) * var(--board-tool-scale));
    stroke-opacity: var(--wire-idle-opacity);
    transition: stroke var(--motion-fast) var(--ease-out);
  }

  &.is-active > .wire-line {
    stroke: var(--color-wire-active);
    stroke-opacity: 0.62;
  }

  &.is-editing > .wire-line {
    stroke-opacity: 0.95;
  }

  &.is-inspecting > .wire-line {
    stroke: var(--color-wire-hover);
    stroke-width: calc(1.5px * var(--board-tool-scale));
    stroke-opacity: 1;
  }

  .wire-flow {
    stroke-width: calc((var(--canvas-edge-width, 1px) + 0.75px) * var(--board-tool-scale));
    stroke-linecap: round;
    pointer-events: none;
  }

  .wire-flow-stop-head {
    stop-color: var(--color-wire-flow);
  }

  .wire-flow-stop-tail {
    stop-color: var(--color-wire-flow-tail);
  }

  &.is-inspecting > .wire-flow {
    visibility: hidden;
  }

  @media (prefers-reduced-motion: reduce) {
    .wire-flow {
      display: none;
    }
  }
}
</style>
