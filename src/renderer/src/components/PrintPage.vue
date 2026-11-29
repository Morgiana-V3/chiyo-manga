<script setup lang="ts">
import type { Page } from '../../../shared/model'
import { state } from '../editor'
import { computed, useId } from 'vue'
import { resolvedArtwork, type ArtworkView } from '../../../shared/layers'
import LayerArtwork from './LayerArtwork.vue'
import PanelClips from './PanelClips.vue'
const props = defineProps<{ page: Page; view: ArtworkView }>()
const prefix = 'print-' + useId() + '-'
const layers = computed(() =>
  resolvedArtwork(props.page, state.value?.project.assets ?? [], props.view),
)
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
      :prefix="prefix"
    />
    <LayerArtwork
      :layers="layers"
      :clip-prefix="prefix"
    />
  </svg>
</template>
