<script setup lang="ts">
import { computed, useId } from 'vue'
import type { Layer } from '../../../shared/model'
import { balloonPath } from '../../../shared/balloon-geometry'
import TextBlock from './TextBlock.vue'
const props = defineProps<{ layer: Layer }>()
const id = useId().replaceAll(':', '')
const path = computed(() => balloonPath(props.layer))
const body = computed(() => balloonPath(props.layer, false))
</script>
<template>
  <g>
    <path
      :d="path"
      :fill="layer.fill"
      :stroke="layer.stroke"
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
