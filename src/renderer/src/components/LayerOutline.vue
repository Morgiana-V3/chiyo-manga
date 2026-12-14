<script setup lang="ts">
import { computed } from 'vue'
import type { Layer, Page } from '../../../shared/model'
import { state } from '../editor'
import { layerEdge } from '../board/layer-edge'
const props = defineProps<{ page: Page; layer: Layer; zoom: number; ink?: DOMRect }>()
const outline = computed(() =>
  layerEdge(
    props.page,
    props.layer,
    props.layer.imageMask
      ? state.value?.project.assets.find((a) => a.id === props.layer.assetId)
      : undefined,
    props.ink,
  ),
)
</script>

<template>
  <g
    v-if="outline"
    data-editor-only="true"
    class="selected-layer-edge"
    fill="none"
    stroke-linejoin="round"
    pointer-events="none"
  >
    <path
      :d="outline"
      stroke="var(--layer-selection-edge)"
      stroke-opacity=".88"
      :stroke-width="3.5 / zoom"
    />
    <path
      :d="outline"
      stroke="var(--layer-selection)"
      :stroke-width="1.8 / zoom"
    />
  </g>
</template>
