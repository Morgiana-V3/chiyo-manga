<script setup lang="ts">
import { computed } from 'vue'
import type { TechniqueArt } from '../../../shared/technique-art'

const props = defineProps<{ art: TechniqueArt; index: number }>()
const variant = computed(() => props.art.compare?.variants[props.index])
const crop = computed(() => {
  const rect = variant.value?.rect
  if (!rect) return
  const [left, top, right, bottom] = rect
  return { x: left, y: top, width: right - left, height: bottom - top }
})
</script>
<template>
  <svg
    v-if="art.compare && variant && crop"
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
    :src="'./reference/' + art.file"
    :alt="art.caption"
    loading="lazy"
    draggable="false"
  />
</template>
<style scoped>
svg,
img {
  display: block;
  width: 100%;
  max-height: var(--example-height, 440px);
  height: auto;
  object-fit: contain;
  overflow: hidden;
  background: #ecebe7;
}

svg {
  width: auto;
  margin: 0 auto;
  max-width: 100%;
}
</style>
