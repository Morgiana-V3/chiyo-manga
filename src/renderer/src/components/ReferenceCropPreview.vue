<script setup lang="ts">
import type { Asset, PixelRect } from '../../../shared/model'
import { assetUrl } from '../editor'
defineProps<{ asset: Asset; crop: PixelRect; label: string }>()
</script>
<template>
  <svg
    role="img"
    :aria-label="label"
    :viewBox="`0 0 ${crop.width} ${crop.height}`"
  >
    <svg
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
