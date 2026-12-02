<script setup lang="ts">
import type { Asset, Page } from '../../../shared/model'
import { resolvedArtwork } from '../../../shared/layers'
import ArtworkSurface from './ArtworkSurface.vue'

defineProps<{ page: Page; assets: Asset[]; align?: string; storyboardGuides?: boolean }>()
</script>
<template>
  <svg
    width="100%"
    height="100%"
    :preserveAspectRatio="align"
    :viewBox="`0 0 ${page.width} ${page.height}`"
  >
    <rect
      :width="page.width"
      :height="page.height"
      fill="white"
    />
    <ArtworkSurface
      :layers="resolvedArtwork(page, assets, 'final')"
      :storyboard-guides="storyboardGuides"
    />
  </svg>
</template>
