<template>
  <svg
    class="view--composition-preset-preview preview vector-img"
    :viewBox="previewViewBox"
    :class="{
      'preview--effect': preset.kind === 'effect',
      'preview--sound': preset.kind === 'sound',
    }"
    aria-hidden="true"
  >
    <LayerVisual
      v-for="layer in layers"
      :key="layer.id"
      :layer="layer"
    />
  </svg>
</template>

<script lang="ts" setup>
/** 按预设尺寸与格框关系绘制构图缩略图，供创建前选择。 */
import { computed } from 'vue'

import { presetPreview, type Preset } from '@/renderer/src/service/storyboard'
import LayerVisual from '@/renderer/src/view/layer/LayerVisual.vue'

const props = defineProps<{ preset: Preset }>()
const layers = computed(() => presetPreview(props.preset))

const previewViewBox = computed(() => {
  if (props.preset.kind === 'template') return '0 0 120 160'
  if (props.preset.kind === 'sound') return '-4 -4 244 123'
  return '-12 -8 144 104'
})
</script>

<style lang="less" scoped>
:where(.view--composition-preset-preview) {
  &:where(.vector-img, .lucide) {
    display: block;
    width: 100%;
    height: 50px;
  }

  &.preview--effect {
    border-radius: 3px;
    background: #d9d5d6;
  }

  &.preview--sound {
    height: 39px;
    border-radius: 4px;
    background: #faf9f6;
  }
}
</style>
