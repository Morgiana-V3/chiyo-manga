<template>
  <svg
    v-if="parts"
    class="view--storyboard-shot-diagram vector-img"
    viewBox="0 0 100 64"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
    focusable="false"
    pointer-events="none"
    overflow="hidden"
    fill="none"
    :stroke="ink"
    stroke-width="1.25"
    stroke-linejoin="round"
    stroke-linecap="round"
  >
    <g
      :transform="
        direction !== 'ltr' && followingPageFlow.has(techniqueId)
          ? 'translate(100 0) scale(-1 1)'
          : undefined
      "
    >
      <g
        v-for="(part, index) in parts"
        :key="index"
        :transform="part.transform"
        :opacity="part.opacity"
      >
        <path
          v-for="(line, lineIndex) in lines(part.shape)"
          :key="lineIndex"
          :d="line.d"
          :fill="line.fill"
          :stroke="line.stroke"
          :stroke-width="line.weight"
          :stroke-dasharray="line.dash"
        />
      </g>
    </g>
  </svg>
  <StoryboardNarrativeDiagram
    v-else-if="hasStoryboardNarrativeDiagram(techniqueId, step)"
    class="view--storyboard-shot-diagram"
    :technique-id="techniqueId"
    :step="step"
    :direction="direction"
  />
</template>

<script lang="ts" setup>
/** 绘制逐格镜头示意图，沿读向镜像跨格动作并在需要时使用叙事示例。 */
import { computed } from 'vue'

import {
  StoryboardNarrativeDiagram,
  hasStoryboardNarrativeDiagram,
} from '@/renderer/src/view/library/StoryboardNarrativeDiagram'

import { getShotParts, getShotLines as lines, ink, followingPageFlow } from './scene'

const props = defineProps<{ techniqueId: string; step: number; direction?: 'ltr' | 'rtl' }>()
const parts = computed(() => getShotParts(props.techniqueId, props.step))
</script>
