<template>
  <svg
    class="view--blocking-preview blocking-preview vector-img"
    viewBox="0 0 340 160"
    role="img"
    aria-label="镜头中的人物位置和远近示意"
  >
    <rect
      width="340"
      height="160"
      fill="#1a1c22"
    />
    <rect
      :y="horizon"
      width="340"
      :height="160 - horizon"
      fill="#23272f"
    />
    <g
      stroke="#383d48"
      stroke-width=".8"
    >
      <path
        v-for="i in 11"
        :key="i"
        :d="'M170 ' + horizon + 'L' + (170 + (i - 6) * 92) + ' 160'"
      />
      <path d="M0 65H340M0 81H340M0 106H340M0 143H340" />
    </g>
    <path
      :d="'M0 ' + horizon + 'h340'"
      stroke="#555b69"
    />
    <template
      v-for="figure in layers"
      :key="figure.key"
    >
      <g
        v-if="figure.kind === 'obstacle'"
        :data-obstacle-view="figure.item.id"
        :transform="'translate(' + figure.x + ' ' + figure.y + ')'"
      >
        <title>{{ figure.item.name }} · 高 {{ figure.item.heightCm }} 厘米</title>
        <rect
          :width="figure.width"
          :height="figure.height"
          fill="#775937"
        />
        <rect
          v-if="figure.cap > 0.5"
          :width="figure.width"
          :height="figure.cap"
          fill="#be9666"
        />
        <path
          v-if="figure.cap > 0.5"
          :d="'M0 ' + figure.cap + 'h' + figure.width"
          stroke="#dbb784"
          stroke-width=".8"
        />
        <rect
          :width="figure.width"
          :height="figure.height"
          :stroke="activeObstacle === figure.item.id ? '#ffdaa3' : '#c49b68'"
          :stroke-width="activeObstacle === figure.item.id ? 1.8 : 0.9"
          fill="none"
        />
        <text
          v-if="figure.width >= 13 && figure.height - figure.cap > 12"
          class="vector-text"
          :x="figure.width / 2"
          :y="figure.labelY"
          fill="#ffe2b7"
          font-size="10"
          font-weight="700"
          text-anchor="middle"
          dominant-baseline="central"
        >
          {{ figure.letter }}
        </text>
      </g>
      <g
        v-else
        :data-actor-view="figure.slot"
        :transform="figure.transform"
        :fill="figure.color"
        :opacity="active && active !== figure.slot ? 0.76 : 1"
      >
        <title>{{ figure.name }}</title>
        <ellipse
          cy="100"
          rx="19"
          ry="2.4"
          fill="#12161c"
          opacity=".75"
        />
        <g :transform="'scale(' + figure.shoulder + ' 1)'">
          <path
            d="M-10 43H10L11 59L10 77L11 96L14 99Q14 100 11 100H5L3 78L0 55L-3 78L-5 100H-12Q-15 100 -13 98L-10 96L-11 77L-11 56Z"
          />
          <path
            d="M-3 13H3L4 17L11 19Q14 20 14 24L16 53Q16 58 12 57L9 33L8 40L10 48Q0 50 -10 48L-8 40L-9 33L-12 57Q-16 58 -16 53L-14 24Q-14 20 -11 19L-4 17Z"
          />
        </g>
        <ellipse
          cy="8"
          rx="6.8"
          ry="8.2"
        />
        <path
          v-if="Math.abs(figure.turn) > 0.3"
          :transform="'scale(' + Math.sign(figure.turn) + ' 1)'"
          d="M5 6L9 10L5 11Z"
        />
        <g
          v-if="figure.front > -0.4"
          :transform="'translate(' + figure.turn * 4.6 + ' 0)'"
          fill="#252730"
        >
          <circle
            v-if="figure.turn < 0.45"
            cx="-2.4"
            cy="8.4"
            r="1.1"
          />
          <circle
            v-if="figure.turn > -0.45"
            cx="2.4"
            cy="8.4"
            r="1.1"
          />
        </g>
        <text
          class="vector-text"
          y="34"
          text-anchor="middle"
          font-size="12"
          fill="#171a21"
          font-weight="700"
        >
          {{ figure.slot }}
        </text>
      </g>
    </template>
  </svg>
</template>

<script lang="ts" setup>
/** 按站位与机位展示试拍画面，供移动人物时核对遮挡和取景。 */
import { computed } from 'vue'

import { blockingPositions, type BlockingLayout } from '@/shared/blocking/scene-blocking'
import { defaultPlane } from '@/shared/asset/standing-guide'
import { obstacleLetter, projectObstacles } from '@/shared/blocking/scene-obstacles'
import { subjectColor } from '@/renderer/src/service/agent'

const props = defineProps<{ layout: BlockingLayout; active?: number; activeObstacle?: number }>()
const figures = computed(() =>
  blockingPositions(props.layout)
    .sort((a, b) => a.depth - b.depth)
    .map((position) => {
      const { actor, direction, figure, screenX } = position
      const radians = (direction * Math.PI) / 180
      const front = -Math.cos(radians)
      const turn = Math.sin(radians)
      const scale = figure.height * 1.6
      return {
        kind: 'actor' as const,
        key: 'person-' + actor.slot,
        depth: position.depth,
        slot: actor.slot,
        name: actor.name,
        color: subjectColor(actor.slot - 1),
        transform: 'translate(' + screenX * 340 + ' ' + figure.top * 160 + ') scale(' + scale + ')',
        turn,
        front,
        shoulder: 1 - Math.abs(turn) * 0.32,
      }
    }),
)
const layers = computed(() => {
  const blocks = projectObstacles(props.layout).map((o) => {
    const width = (o.right - o.left) * 340
    const height = (o.bottom - o.top) * 160
    return {
      kind: 'obstacle' as const,
      key: 'obstacle-' + o.item.id,
      depth: o.near,
      item: o.item,
      x: o.left * 340,
      y: o.top * 160,
      width,
      height,
      cap: (o.frontTop - o.top) * 160,
      letter: obstacleLetter(o.item.id),
      labelY: Math.max(8 - 160 * o.top, (o.frontTop - o.top) * 160 + (o.bottom - o.frontTop) * 88),
    }
  })
  return [...blocks, ...figures.value].sort((a, b) => a.depth - b.depth)
})
const horizon = 160 * defaultPlane.horizon
</script>

<style lang="less" scoped>
:where(.view--blocking-preview) {
  &.blocking-preview {
    display: block;
    width: 100%;
    max-width: 357px;
    aspect-ratio: 340 / 160;
    border-radius: 7px;
    background: #1a1c22;
  }
}
</style>
