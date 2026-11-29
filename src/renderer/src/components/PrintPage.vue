<script setup lang="ts">
import type { Page } from '../../../shared/model'
import { state } from '../editor'
import { computed } from 'vue'
import { resolvedArtwork, type ArtworkView } from '../../../shared/layers'
import ArtworkSurface from './ArtworkSurface.vue'
const props = defineProps<{ page: Page; view: ArtworkView; exportPanel?: string }>()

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
    <ArtworkSurface
      :clip-panels="page.layers.filter((l) => l.kind === 'panel')"
      :layers="layers"
      :export-panel="exportPanel"
    />
  </svg>
</template>
