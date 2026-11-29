<script setup lang="ts">
import type { Asset, Page } from '../../../shared/model'
import { resolvedArtwork } from '../../../shared/layers'
import LayerArtwork from './LayerArtwork.vue'
import PanelClips from './PanelClips.vue'

defineProps<{ page: Page; assets: Asset[]; align?: string }>()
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
    <PanelClips
      :panels="page.layers.filter((l) => l.kind === 'panel')"
      :prefix="'book-' + page.id + '-'"
    />
    <LayerArtwork
      :layers="resolvedArtwork(page, assets, 'final')"
      :clip-prefix="'book-' + page.id + '-'"
    />
  </svg>
</template>
