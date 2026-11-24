<script setup lang="ts">
import { computed, useId } from 'vue'
import type { Layer } from '../../../shared/model'
import { panelPoints } from '../../../shared/panel-geometry'
import { sceneWindow } from '../../../shared/scene-camera'
import { state, assetUrl } from '../editor'
const props = defineProps<{ panel: Layer }>()
const clip = 'scene-' + useId().replaceAll(':', '')
const asset = computed(() =>
  state.value?.project.assets.find((a) => a.id === props.panel.sceneCamera?.assetId),
)
const view = computed(() =>
  asset.value && props.panel.sceneCamera
    ? sceneWindow(asset.value, props.panel, props.panel.sceneCamera)
    : undefined,
)
</script>
<template>
  <g>
    <polygon
      :points="panelPoints(panel)"
      :fill="panel.fill"
    />
    <defs
      ><clipPath :id="clip"><polygon :points="panelPoints(panel)" /></clipPath
    ></defs>
    <g
      v-if="asset && view"
      :clip-path="`url(#${clip})`"
      ><svg
        :width="panel.width"
        :height="panel.height"
        :viewBox="`${view.left} ${view.top} ${view.width} ${view.height}`"
        preserveAspectRatio="none"
        overflow="hidden"
      >
        <image
          :href="assetUrl(asset.id)"
          :width="asset.width"
          :height="asset.height"
        /></svg
    ></g>
    <polygon
      :points="panelPoints(panel)"
      fill="none"
      :stroke="panel.stroke"
      :stroke-width="panel.strokeWidth"
    />
  </g>
</template>
