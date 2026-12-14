<script setup lang="ts">
import { computed } from 'vue'
import { regionShape } from '../board/art-region'
import { imageViewport } from '../../../shared/regions'
import type { Layer } from '../../../shared/model'
import type { Point } from '../../../shared/panel-geometry'
import { state } from '../editor'
const props = defineProps<{
  layer: Layer
  points: Point[]
  holes?: Point[][]
  inverted?: boolean
  zoom: number
}>()
const asset = computed(() =>
  state.value?.project.assets.find((entry) => entry.id === props.layer.assetId),
)
const view = computed(() =>
  asset.value ? imageViewport(props.layer, asset.value) : { x: 0, y: 0, width: 1, height: 1 },
)
const scale = computed(() =>
  asset.value
    ? Math.max(props.layer.width / view.value.width, props.layer.height / view.value.height)
    : 1,
)
const path = computed(() => {
  const w = asset.value?.width ?? 1
  const h = asset.value?.height ?? 1
  return regionShape(props.points, props.holes, props.inverted)
    .flatMap((poly) =>
      poly.map((ring) => 'M' + ring.map(([x, y]) => [x * w, y * h]).join('L') + 'Z'),
    )
    .join(' ')
})
</script>
<template>
  <g
    v-if="asset"
    data-editor-only="true"
    pointer-events="none"
    :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
  >
    <svg
      :width="layer.width"
      :height="layer.height"
      :viewBox="`${view.x} ${view.y} ${view.width} ${view.height}`"
      preserveAspectRatio="xMidYMid slice"
      overflow="hidden"
    >
      <g
        :stroke-width="1.3 / (zoom * scale)"
        stroke-linejoin="round"
      >
        <path
          :d="path"
          stroke="#111114"
          fill-rule="evenodd"
          fill="#1d1d20"
          fill-opacity=".17"
        />
        <path
          :d="path"
          stroke="#ffffff"
          fill="none"
          :stroke-dasharray="`${5 / (zoom * scale)} ${4 / (zoom * scale)}`"
        />
      </g>
    </svg>
  </g>
</template>
