<template>
  <svg
    v-if="art.compare && variant && crop"
    class="view--technique-plate vector-img"
    :viewBox="[crop.x, crop.y, crop.width, crop.height].join(' ')"
    :width="crop.width"
    :height="crop.height"
    role="img"
    :aria-label="variant.label"
    :style="{ aspectRatio: crop.width + '/' + crop.height }"
  >
    <image
      :href="'./reference/' + art.file"
      :width="art.compare.width"
      :height="art.compare.height"
    />
  </svg>
  <img
    v-else
    class="view--technique-plate media-img"
    :width="referenceSize(art.file)?.width"
    :height="referenceSize(art.file)?.height"
    :src="'./reference/' + art.file"
    :alt="art.caption"
    loading="lazy"
    draggable="false"
  />
</template>

<script lang="ts" setup>
/** 展示完整技法原图或按对照区域裁出的局部，保持原始宽高比。 */
import { computed } from 'vue'

import { referenceSize } from '@/renderer/src/service/library'
import type { TechniqueArt } from '@/shared/library/technique-art'

const props = defineProps<{ art: TechniqueArt; index: number }>()
const variant = computed(() => props.art.compare?.variants[props.index])
const crop = computed(() => {
  const rect = variant.value?.rect
  if (!rect) return
  const [left, top, right, bottom] = rect
  return { x: left, y: top, width: right - left, height: bottom - top }
})
</script>

<style lang="less" scoped>
:where(.view--technique-plate) {
  &:where(.vector-img, .lucide),
  &.media-img {
    display: block;
    width: 100%;
    height: auto;
    max-height: var(--example-height, 440px);
    object-fit: contain;
    overflow: hidden;
    background: #ecebe7;
  }

  &:where(.vector-img, .lucide) {
    width: auto;
    max-width: 100%;
    margin: 0 auto;
  }
}
</style>
