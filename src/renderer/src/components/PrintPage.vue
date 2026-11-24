<script setup lang="ts">
import type { Page } from '../../../shared/model'
import { computed } from 'vue'
import { artworkLayers, type ArtworkView } from '../../../shared/layers'
import LayerArtwork from './LayerArtwork.vue'
import PanelClips from './PanelClips.vue'
const props = defineProps<{ page: Page; view: ArtworkView }>()
const layers = computed(() => artworkLayers(props.page.layers, props.view))
</script>
<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    :width="page.width"
    :height="page.height"
    :viewBox="`0 0 ${page.width} ${page.height}`"
  >
    <rect
      :width="page.width"
      :height="page.height"
      fill="#ffffff"
    />
    <PanelClips
      :panels="page.layers.filter((layer) => layer.kind === 'panel')"
      prefix="clip-"
    />
    <LayerArtwork
      :layers="layers"
      clip-prefix="clip-"
    />
  </svg>
</template>
