<template>
  <g
    class="view--blocking-obstacles"
    :class="{ 'is-movable': interactive }"
    :pointer-events="interactive ? undefined : 'none'"
  >
    <defs>
      <pattern
        :id="hatch"
        width="9"
        height="9"
        patternUnits="userSpaceOnUse"
      >
        <path
          d="M-2 2L2 -2M0 9L9 0M7 11L11 7"
          stroke="#ebbc76"
          stroke-opacity=".25"
          stroke-width="1.3"
        />
      </pattern>
    </defs>
    <g
      v-for="shape in shapes"
      :key="shape.item.id"
      class="floor-obstacle"
      :data-obstacle="shape.item.id"
      :transform="'translate(' + shape.x + ' ' + shape.y + ')'"
    >
      <title>{{ shape.item.name }} · 高 {{ shape.item.heightCm }} 厘米</title>
      <rect
        class="shape-rect"
        :width="shape.width"
        :height="shape.height"
        rx="2"
        :fill="shape.item.id === active ? '#83623f' : '#5b4936'"
        fill-opacity=".94"
      />
      <rect
        class="shape-rect"
        :width="shape.width"
        :height="shape.height"
        rx="2"
        :fill="'url(#' + hatch + ')'"
        :stroke="active === shape.item.id ? '#ffdda4' : '#ebb96f'"
        :stroke-width="active === shape.item.id ? 2.2 : 1.4"
      />
      <text
        v-if="shape.point"
        class="vector-text"
        :x="shape.point[0]"
        :y="shape.point[1]"
        font-size="13"
        font-weight="600"
        stroke="#55402c"
        paint-order="stroke"
        stroke-linejoin="round"
        stroke-width="4"
        fill="#ffe2af"
        pointer-events="none"
        >{{ shape.caption }}</text
      >
      <template v-if="shape.item.id === active">
        <g
          v-for="grip in shape.grips"
          :key="grip.handle"
          :data-corner="grip.handle"
          :transform="'translate(' + grip.x + ' ' + grip.y + ')'"
          :style="{ cursor: grip.cursor }"
        >
          <circle
            r="9"
            fill="transparent"
          />
          <rect
            class="shape-rect"
            x="-4"
            y="-4"
            width="8"
            height="8"
            rx="1.5"
            stroke="#553c21"
            fill="#ffdda4"
          />
        </g>
      </template>
    </g>
  </g>
</template>

<script lang="ts" setup>
/** 管理站位场景中的障碍物列表，协调选中、添加和参数编辑。 */
import { computed, useId } from 'vue'

import { handles, obstacleLetter, type BlockingObstacle } from '@/shared/blocking/scene-obstacles'

const props = defineProps<{
  items: BlockingObstacle[]
  occupied: { x: number; y: number; w: number; h: number }[]
  interactive?: boolean
  active?: number
  inset: number
  span: number
}>()
const hatch = 'obstacle-lines-' + useId()
const shapes = computed(() =>
  props.items
    .map((item) => {
      const width = item.width * props.span
      const height = item.height * props.span
      const x = props.inset + props.span * item.x
      const y = props.inset + props.span * item.y
      // 即使墙体很薄，两个调整柄之间也要保留可拖动的命中区。
      const padX = Math.max(0, (20 - width) / 2)
      const padY = Math.max(0, (20 - height) / 2)
      const label = obstacleLetter(item.id)
      const maxLetters = Math.floor((width - 30) / 14)
      let caption = label
      if (maxLetters >= 2 && height >= 18) {
        const letters = Array.from(item.name)
        const name =
          letters.length > maxLetters
            ? letters.slice(0, Math.max(1, maxLetters - 1)).join('') + '…'
            : item.name
        caption += ' · ' + name
      }
      // 边框上方要为视线断点、人物标记或名称留出空间。
      const labelPosition = (half: number) => {
        const points = [[width / 2, height / 2]]
        if (height >= 80) {
          points.push([width / 2, height / 4], [width / 2, (3 * height) / 4])
        }
        if (height >= 38) {
          points.push([width / 2, 11], [width / 2, height - 11])
        }
        if (width > 2 * half + 28) {
          points.push([half + 7, height / 2], [width - half - 7, height / 2])
        }
        return points.find(([u, v]) =>
          props.occupied.every(
            (box) => Math.abs(box.x - x - u) > half + box.w || Math.abs(box.y - y - v) > 9 + box.h,
          ),
        )
      }
      let point = labelPosition(caption === label ? 6 : caption.length * 6)
      if (!point && caption !== label) {
        caption = label
        point = labelPosition(6)
      }
      return {
        item,
        width,
        height,
        caption,
        point,
        x,
        y,
        grips: handles.map((handle) => ({
          handle,
          x: handle.endsWith('e') ? width + padX : -padX,
          y: handle.startsWith('s') ? height + padY : -padY,
          cursor: handle === 'se' || handle === 'nw' ? 'nwse-resize' : 'nesw-resize',
        })),
      }
    })
    .sort((a, b) => Number(a.item.id === props.active) - Number(b.item.id === props.active)),
)
</script>

<style lang="less" scoped>
:where(.view--blocking-obstacles) {
  &.is-movable .floor-obstacle {
    cursor: move;
  }

  &.is-movable .floor-obstacle:hover > .shape-rect:nth-of-type(2) {
    stroke: #ffdda4;
  }
}
</style>
