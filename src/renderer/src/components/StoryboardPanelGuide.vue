<script setup lang="ts">
import { computed } from 'vue'
import type { Layer } from '../../../shared/model'
import { defaultBinding } from '../../../shared/book-spreads'
import { state } from '../editor'
import StoryboardShotDiagram from './StoryboardShotDiagram.vue'

const props = defineProps<{ layer: Layer }>()
const tag = computed(() => props.layer.storyboardTechniques?.at(-1))
const labelSize = computed(() => Math.min(props.layer.height * 0.1, props.layer.width * 0.07, 34))
</script>

<template>
  <g
    v-if="tag"
    data-editor-only="true"
    pointer-events="none"
    aria-label="分镜指引"
  >
    <g
      :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
    >
      <StoryboardShotDiagram
        :technique-id="tag.id"
        :step="tag.step"
        :direction="(state?.project.binding ?? defaultBinding).direction"
        :x="layer.width * 0.12"
        :y="layer.height * 0.13"
        :width="layer.width * 0.76"
        :height="layer.height * 0.62"
        opacity="0.48"
      />
      <text
        :x="layer.width / 2"
        :y="layer.height * 0.86"
        text-anchor="middle"
        :font-size="labelSize"
        fill="#675a62"
        >{{ layer.readingOrder ? layer.readingOrder + ' · ' : '' }}{{ tag.title }}</text
      >
    </g>
  </g>
</template>
