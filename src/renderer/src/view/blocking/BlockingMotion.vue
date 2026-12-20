<template>
  <g
    class="view--blocking-motion blocking-motion"
    pointer-events="none"
  >
    <g
      v-if="motion.cameraChanged"
      class="previous-camera"
      :transform="'rotate(' + cameraEdges[previous.camera].angle + ' 210 210)'"
    >
      <path
        d="M174 374H246"
        stroke="#a7dcca"
        stroke-dasharray="5 5"
        stroke-width="2"
      />
      <path
        d="M203 384L210 375L217 384Z"
        stroke="#a7dcca"
        stroke-width="1.7"
      />
    </g>
    <g
      v-for="track in tracks"
      :key="track.slot"
      :data-motion="track.slot"
      :stroke="track.color"
      :opacity="active && active !== track.slot ? 0.58 : 1"
    >
      <g
        v-if="track.actor.from && (track.actor.moved || !track.actor.to)"
        :transform="'translate(' + track.x + ' ' + track.y + ')'"
        class="motion-origin"
      >
        <circle
          r="15"
          :fill="track.color"
          fill-opacity=".13"
          stroke-dasharray="4 3"
          stroke-width="1.8"
        />
        <text
          class="vector-text"
          :fill="track.color"
          font-size="13"
          font-weight="700"
          stroke="#20232a"
          stroke-width="3"
          paint-order="stroke"
          y="-1"
          >{{ track.slot }}</text
        >
        <g
          v-if="!track.actor.to"
          transform="translate(12 -12)"
        >
          <circle
            r="7"
            fill="#22252e"
          />
          <path
            d="M-3 0H3"
            stroke-width="2"
          />
        </g>
        <g
          v-else-if="track.distance > 48"
          :transform="'rotate(' + track.course + ')'"
        >
          <path
            :d="'M18 0 H' + (track.distance - 28)"
            stroke="#20232a"
            stroke-width="4"
          />
          <path
            :d="'M18 0 H' + (track.distance - 28)"
            stroke-width="2.4"
            stroke-dasharray="6 4"
          />
          <path
            d="M-8 -5L0 0L-8 5"
            :transform="'translate(' + (track.distance - 25) + ' 0)'"
            stroke-width="2.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </g>
      </g>
      <g
        v-if="track.actor.to"
        :transform="'translate(' + track.endX + ' ' + track.endY + ')'"
      >
        <g
          v-if="!track.actor.from"
          transform="translate(17 -17)"
        >
          <circle
            r="8"
            fill="#20232a"
            stroke-width="1.5"
          />
          <path
            d="M-4 0H4M0 -4V4"
            stroke-width="2"
          />
        </g>
        <g
          v-if="Math.abs(track.actor.turn) >= 35"
          class="motion-turn"
          :data-turn="track.actor.turn"
        >
          <circle
            r="3"
            cy="-31"
            fill="#20232a"
            stroke-width="1.8"
            :transform="'rotate(' + track.actor.oldHeading + ')'"
          />
          <path
            :d="track.arc"
            stroke-width="2"
            stroke-linecap="round"
          />
          <path
            d="M-5 -4L1 0L-5 4"
            stroke-width="2"
            stroke-linejoin="round"
            :transform="
              'rotate(' + track.turnEnd + ') translate(0 -31) scale(' + track.sense + ' 1)'
            "
          />
        </g>
      </g>
    </g>
  </g>
</template>

<script lang="ts" setup>
/** 编辑站位序列中的人物移动，展示动作起止位置和方向。 */
import { computed } from 'vue'

import { cameraEdges, type BlockingLayout } from '@/shared/blocking/scene-blocking'
import type { compareBlocking } from '@/shared/blocking/scene-motion'
import { subjectColor } from '@/renderer/src/service/agent'

const props = defineProps<{
  motion: ReturnType<typeof compareBlocking>
  previous: BlockingLayout
  inset: number
  span: number
  active?: number
}>()
const coord = (v: number) => {
  return props.inset + v * props.span
}
const radial = (angle: number, r: number) => {
  const a = (angle * Math.PI) / 180
  return [Math.sin(a) * r, -Math.cos(a) * r]
}

// 参考残影画在操作层下方，避免拦截指针拖动。
const tracks = computed(() =>
  props.motion.changed.map((actor) => {
    const { from, to, slot, turn, oldHeading } = actor
    const x = coord(from?.x ?? 0)
    const y = coord(from?.y ?? 0)
    const endX = coord(to?.x ?? 0)
    const endY = coord(to?.y ?? 0)
    const distance = Math.hypot(endX - x, endY - y)
    const course = (Math.atan2(endY - y, endX - x) * 180) / Math.PI
    const sense = Math.sign(turn)
    const turnEnd = oldHeading + turn - sense * 18
    const arcStart = radial(oldHeading, 31)
    const arcEnd = radial(turnEnd, 31)
    const arc =
      'M' + arcStart.join(' ') + ' A31 31 0 0 ' + (turn > 0 ? 1 : 0) + ' ' + arcEnd.join(' ')
    return {
      actor,
      slot,
      x,
      y,
      endX,
      endY,
      distance,
      course,
      turnEnd,
      sense,
      arc,
      color: subjectColor(slot - 1),
    }
  }),
)
</script>
