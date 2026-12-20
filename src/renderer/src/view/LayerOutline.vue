<template>
  <g
    v-if="outline"
    data-editor-only="true"
    class="view--layer-outline selected-layer-edge"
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

<script lang="ts" setup>
/** 绘制当前图层的选中轮廓和可操作边界，适配旋转与非矩形画格。 */
import { computed } from 'vue'

import type { Layer, Page } from '@/shared/model'
import { state } from '@/renderer/src/service/editor'
import { layerEdge } from '@/renderer/src/service/layer-edge'

const props = defineProps<{ page: Page; layer: Layer; zoom: number; ink?: DOMRect }>()
const outline = computed(() =>
  layerEdge({
    page: props.page,
    layer: props.layer,
    asset: props.layer.imageMask
      ? state.value?.project.assets.find((a) => a.id === props.layer.assetId)
      : undefined,
    ink: props.ink,
  }),
)
</script>
