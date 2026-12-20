<template>
  <g class="view--balloon-visual">
    <path
      :d="path"
      :fill="layer.balloonStyle === 'borderless' ? 'transparent' : layer.fill"
      :stroke="layer.balloonStyle === 'borderless' ? 'none' : layer.stroke"
      :stroke-width="layer.strokeWidth"
      :stroke-dasharray="layer.balloonStyle === 'whisper' ? '7 5' : undefined"
      stroke-linejoin="round"
      fill-rule="evenodd"
    />
    <defs
      ><clipPath :id="`balloon-${id}`"><path :d="body" /></clipPath
    ></defs>
    <g :clip-path="`url(#balloon-${id})`">
      <TextBlock :layer="layer" />
      <g
        v-for="(lobe, index) in layer.lobes"
        :key="index"
        :data-dialogue-lobe="index"
        :transform="`translate(${lobe.x * layer.width} ${lobe.y * layer.height})`"
      >
        <TextBlock
          :layer="layer"
          :width="lobe.width * layer.width"
          :height="lobe.height * layer.height"
          :text="lobe.text"
        />
      </g>
    </g>
  </g>
</template>

<script lang="ts" setup>
/** 按气泡几何与描边参数绘制 SVG 外形和尾巴，供画稿与预览共用。 */
import { computed, useId } from 'vue'

import type { Layer } from '@/shared/model'
import { dialoguePath } from '@/shared/lettering/dialogue'

import TextBlock from './TextBlock.vue'

const props = defineProps<{ layer: Layer }>()
const id = useId().replaceAll(':', '')
const body = computed(() => dialoguePath({ layer: props.layer, hasTails: false }))
const path = computed(() =>
  props.layer.tails?.length && props.layer.balloonStyle !== 'borderless'
    ? dialoguePath({ layer: props.layer })
    : body.value,
)
</script>
