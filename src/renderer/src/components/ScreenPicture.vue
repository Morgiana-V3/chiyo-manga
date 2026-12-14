<script setup lang="ts">
import { computed, ref, watch, useId } from 'vue'
import type { SurfaceText } from '../../../shared/surface-text'
import type { ScreenPhoto } from '../../../shared/screen-photo'
import { screenRaster } from '../screen-print'
const props = defineProps<{ spec: ScreenPhoto | SurfaceText; width: number; height: number }>()
const occlusion = computed(() => ('occlusion' in props.spec ? props.spec.occlusion : undefined))
const maskId = 'screen-occlusion-' + useId().replaceAll(':', '')
const key = computed(() =>
  JSON.stringify([props.width, props.height, { ...props.spec, occlusion: undefined }]),
)

const result = ref<Awaited<ReturnType<typeof screenRaster>>>()
watch(
  key,
  (k, _, onCleanup) => {
    let current = true
    result.value = undefined
    const timer = setTimeout(async () => {
      try {
        const raster = await screenRaster(k)
        if (current) result.value = raster
      } catch {
        if (current) result.value = undefined
      }
    }, 75)
    onCleanup(() => {
      current = false
      clearTimeout(timer)
    })
  },
  { immediate: true },
)
</script>
<template>
  <g
    :data-lettering="'kind' in spec ? 'surface' : undefined"
    :mask="occlusion ? `url(#${maskId})` : undefined"
  >
    <defs v-if="occlusion"
      ><mask
        :id="maskId"
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        :width="width"
        :height="height"
        ><rect
          :width="width"
          :height="height"
          fill="white" /><polygon
          :points="occlusion.map(([x, y]) => [x * width, y * height].join(',')).join(' ')"
          fill="black" /></mask
    ></defs>
    <image
      :data-screen-raster="key"
      :href="result?.url"
      :x="result?.x"
      :y="result?.y"
      :width="result?.width"
      :height="result?.height"
      preserveAspectRatio="none"
    />
  </g>
</template>
