<template>
  <g
    class="view--screen-picture"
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

<script lang="ts" setup>
/** 将网点栅格显示在画面指定区域，跟随原图和输出比例更新。 */
import { computed, ref, watch, useId } from 'vue'

import type { SurfaceText } from '@/shared/artwork/surface-text'
import type { ScreenPhoto } from '@/shared/artwork/screen-photo'
import { screenRaster } from '@/renderer/src/service/export'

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
    let isCurrent = true
    result.value = undefined
    const timer = setTimeout(async () => {
      try {
        const raster = await screenRaster(k)
        if (isCurrent) {
          result.value = raster
        }
      } catch {
        if (isCurrent) {
          result.value = undefined
        }
      }
    }, 75)
    onCleanup(() => {
      isCurrent = false
      clearTimeout(timer)
    })
  },
  { immediate: true },
)
</script>
