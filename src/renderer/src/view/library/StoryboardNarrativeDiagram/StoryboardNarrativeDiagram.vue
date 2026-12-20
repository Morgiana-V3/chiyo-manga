<template>
  <svg
    v-if="scene"
    class="view--storyboard-narrative-diagram vector-img"
    viewBox="0 0 100 64"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
    focusable="false"
    pointer-events="none"
    overflow="hidden"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <title>{{ scene.description }}</title>
    <g :transform="direction === 'rtl' ? 'translate(100 0) scale(-1 1)' : undefined">
      <g
        v-for="(part, i) in scene.parts"
        :key="i"
        :transform="part.transform"
      >
        <path
          v-for="(path, j) in drawings[part.drawing]"
          :key="j"
          :d="path.d"
          :fill="path.fill"
          :stroke="path.stroke"
          :stroke-width="path.width"
        />
      </g>
    </g>
    <text
      v-for="(letter, i) in scene.letters"
      :key="i"
      class="vector-text"
      text-anchor="middle"
      :transform="letterTransform(letter)"
      :font-size="letter.size"
      font-family="SimHei, Microsoft YaHei, sans-serif"
      font-weight="900"
      :fill="ink"
      :stroke="paper"
      stroke-width="1.3"
      paint-order="stroke fill"
    >
      {{ letter.text }}
    </text>
  </svg>
</template>

<script lang="ts" setup>
/** 按技法与原始步骤绘制叙事示例，随阅读方向调整人物和文字的位置。 */
import { computed } from 'vue'

import { drawings, sceneFor, ink, paper, type Letter } from './scene'

const props = withDefaults(
  defineProps<{ techniqueId: string; step: number; direction?: 'rtl' | 'ltr' }>(),
  { direction: 'rtl' },
)
const scene = computed(() => sceneFor(props.techniqueId, props.step))
const letterTransform = (letter: Letter) => {
  const isRtl = props.direction === 'rtl'
  return `translate(${isRtl ? 100 - letter.x : letter.x} ${letter.y}) rotate(${(letter.angle ?? 0) * (isRtl ? -1 : 1)})`
}
</script>
