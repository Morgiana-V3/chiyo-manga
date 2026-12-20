<template>
  <g class="view--scene-backdrop">
    <polygon
      :points="panelPoints({ layer: panel })"
      :fill="panel.fill"
    />
    <defs
      ><clipPath :id="clip"><polygon :points="panelPoints({ layer: panel })" /></clipPath
    ></defs>
    <g
      v-if="asset && view"
      :clip-path="`url(#${clip})`"
      ><svg
        class="vector-img"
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
  </g>
</template>

<script lang="ts" setup>
/** 在场景预览中绘制背景参照，按取景变化更新画面范围。 */
import { computed, useId } from 'vue'

import type { Layer } from '@/shared/model'
import { panelPoints } from '@/shared/panel/panel-geometry'
import { sceneWindow } from '@/shared/blocking/scene-camera'
import { state, assetUrl } from '@/renderer/src/service/editor'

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
