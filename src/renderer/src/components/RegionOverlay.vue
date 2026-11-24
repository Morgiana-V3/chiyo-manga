<script setup lang="ts">
import { computed, useId } from 'vue'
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
const maskId = `region-preview-${useId().replaceAll(':', '')}`
function polygon(points: Point[]): string {
  return points
    .map(([x, y]) => `${x * (asset.value?.width ?? 1)},${y * (asset.value?.height ?? 1)}`)
    .join(' ')
}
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
const path = computed(() =>
  [
    ...(props.inverted
      ? [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        ]
      : []),
    props.points,
    ...(props.holes ?? []),
  ]
    .map(
      (polygon) =>
        `M ${polygon.map(([x, y]) => `${x * (asset.value?.width ?? 1)},${y * (asset.value?.height ?? 1)}`).join(' L ')} Z`,
    )
    .join(' '),
)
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
      <defs>
        <mask
          :id="maskId"
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          :width="asset.width"
          :height="asset.height"
          style="mask-type: luminance"
        >
          <rect
            :width="asset.width"
            :height="asset.height"
            :fill="inverted ? '#ffffff' : '#000000'"
          />
          <polygon
            :points="polygon(points)"
            :fill="inverted ? '#000000' : '#ffffff'"
          />
          <polygon
            v-for="(hole, index) in holes ?? []"
            :key="index"
            :points="polygon(hole)"
            :fill="inverted ? '#ffffff' : '#000000'"
          />
        </mask>
      </defs>
      <rect
        :width="asset.width"
        :height="asset.height"
        fill="#e59db5"
        fill-opacity="0.25"
        :mask="`url(#${maskId})`"
      />
      <path
        :d="path"
        fill="none"
        fill-rule="evenodd"
        stroke="#f274a1"
        :stroke-width="2 / (zoom * scale)"
        :stroke-dasharray="`${6 / (zoom * scale)} ${4 / (zoom * scale)}`"
      />
    </svg>
  </g>
</template>
