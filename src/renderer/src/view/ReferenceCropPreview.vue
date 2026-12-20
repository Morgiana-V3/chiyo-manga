<template>
  <svg
    class="view--reference-crop-preview vector-img"
    role="img"
    :aria-label="label"
    :viewBox="`0 0 ${crop.width} ${crop.height}`"
  >
    <svg
      class="vector-img"
      :width="crop.width"
      :height="crop.height"
      :viewBox="`${crop.left} ${crop.top} ${crop.width} ${crop.height}`"
      overflow="hidden"
    >
      <image
        :href="assetUrl(asset.id)"
        :width="asset.width"
        :height="asset.height"
      />
    </svg>
  </svg>
</template>

<script lang="ts" setup>
/** 把参考素材按选中的区域、比例和取景参数缩绘为预览。 */
import type { Asset, PixelRect } from '@/shared/model'
import { assetUrl } from '@/renderer/src/service/editor'

defineProps<{ asset: Asset; crop: PixelRect; label: string }>()
</script>
