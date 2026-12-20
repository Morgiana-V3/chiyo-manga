<template>
  <g
    v-if="tag"
    class="view--storyboard-panel-guide"
    data-editor-only="true"
    pointer-events="none"
    aria-label="分镜指引"
  >
    <g
      :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
    >
      <image
        v-if="stepImage"
        :href="'./reference/' + stepImage"
        preserveAspectRatio="xMidYMid meet"
        :x="layer.width * 0.12"
        :y="layer.height * 0.13"
        :width="layer.width * 0.76"
        :height="layer.height * 0.62"
        opacity="0.68"
      />
      <text
        class="vector-text"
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

<script lang="ts" setup>
/** 在编辑视图中标注分镜步骤、示例图和读序，导出时移除这些辅助信息。 */
import { computed } from 'vue'

import type { Layer } from '@/shared/model'
import { techniqueArt } from '@/shared/library/technique-art'

const props = defineProps<{ layer: Layer }>()
const tag = computed(() => props.layer.storyboardTechniques?.at(-1))
const stepImage = computed(
  () => tag.value && techniqueArt[tag.value.id]?.steps?.[tag.value.step - 1],
)
const labelSize = computed(() => Math.min(props.layer.height * 0.1, props.layer.width * 0.07, 34))
</script>
