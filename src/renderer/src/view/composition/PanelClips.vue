<template>
  <defs class="view--panel-clips">
    <clipPath
      v-for="panel in panels"
      :id="`${prefix}${panel.id}`"
      :key="panel.id"
      clipPathUnits="userSpaceOnUse"
      :transform="`rotate(${panel.rotation} ${panel.x + panel.width / 2} ${panel.y + panel.height / 2})`"
    >
      <polygon :points="panelPoints({ layer: panel, hasOffset: true })" />
    </clipPath>
    <template
      v-for="{ layer, polygons, protectedFrames, bounds } in masks"
      :key="layer.id"
    >
      // 多边形覆盖率只量化一次。两次互补叠画若都带小数覆盖率，半透明墨迹上会出现细缝。
      <filter
        :id="prefix + 'coverage-' + layer.id"
        filterUnits="userSpaceOnUse"
        v-bind="bounds"
      >
        <feComponentTransfer
          ><feFuncA
            type="discrete"
            tableValues="0 1"
        /></feComponentTransfer>
      </filter>
      <g
        :id="prefix + 'selection-' + layer.id"
        :filter="`url(#${prefix}coverage-${layer.id})`"
      >
        <polygon
          v-for="(points, i) in polygons"
          :key="i"
          :points="points"
        />
      </g>
      <mask
        :id="prefix + 'base-' + layer.id"
        maskUnits="userSpaceOnUse"
        v-bind="bounds"
      >
        <rect
          v-bind="bounds"
          fill="white"
        />
        <use
          :href="'#' + prefix + 'selection-' + layer.id"
          fill="black"
        />
      </mask>
      <mask
        :id="prefix + 'fore-' + layer.id"
        maskUnits="userSpaceOnUse"
        v-bind="bounds"
      >
        <use
          :href="'#' + prefix + 'selection-' + layer.id"
          fill="white"
        />
        <polygon
          v-for="panel in protectedFrames"
          :key="panel.id"
          :points="
            paperPolygon(panel, panelVertices(panel))
              .map((p) => p.join(','))
              .join(' ')
          "
          fill="black"
          stroke="black"
          :stroke-width="panel.strokeWidth"
        />
      </mask>
    </template>
  </defs>
</template>

<script lang="ts" setup>
/** 按画格轮廓及跨格关系生成 SVG 裁切路径，供图层渲染引用。 */
import { computed } from 'vue'

import { isLayerVisible } from '@/shared/layer/layers'
import { breakoutPolygons, protectedPanels, paperPolygon } from '@/shared/artwork/breakout'
import { panelPoints, panelVertices } from '@/shared/panel/panel-geometry'
import type { Layer } from '@/shared/model'

const props = defineProps<{ panels: Layer[]; layers: Layer[]; prefix: string }>()
const masks = computed(() =>
  props.layers.flatMap((layer) => {
    if (!layer.breakoutMask || layer.kind !== 'image') return []
    const parent = props.panels.find((p) => p.id === layer.parentId)
    if (!parent) return []
    const polygons = breakoutPolygons(layer, parent).map((poly) =>
      poly.map((p) => p.join(',')).join(' '),
    )
    const protectedFrames = protectedPanels(
      layer,
      props.panels.filter(
        (p) =>
          props.layers.some((l) => l.id === p.id) &&
          isLayerVisible(props.layers, p) &&
          p.opacity > 0,
      ),
    )
    const corners = paperPolygon(layer, [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ])
    const xs = corners.map((p) => p[0])
    const ys = corners.map((p) => p[1])
    const bounds = {
      x: Math.floor(Math.min(...xs)) - 1,
      y: Math.floor(Math.min(...ys)) - 1,
      width: Math.ceil(Math.max(...xs) - Math.min(...xs)) + 3,
      height: Math.ceil(Math.max(...ys) - Math.min(...ys)) + 3,
    }
    return [{ layer, polygons, protectedFrames, bounds }]
  }),
)
</script>
