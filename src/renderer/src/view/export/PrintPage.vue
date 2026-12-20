<template>
  <svg
    class="view--print-page vector-img"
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
      :storyboard-view="page.storyboard ? 'print' : undefined"
    />
    <g
      v-if="guide"
      pointer-events="none"
      aria-label="跨页中缝安全带"
      data-editor-only="true"
    >
      <rect
        :x="guide.x"
        :width="guide.width"
        :height="page.height"
        fill="#bd996d"
        fill-opacity="0.08"
      />
      <line
        :x1="guide.line"
        :x2="guide.line"
        y1="0"
        :y2="page.height"
        stroke="#a98962"
        stroke-dasharray="5 6"
        vector-effect="non-scaling-stroke"
      />
    </g>
  </svg>
</template>

<script lang="ts" setup>
/** 在独立输出环境渲染指定画页或画格，按请求选择可见内容并返回图像。 */
import { computed } from 'vue'

import { spineGuide } from '@/shared/book/book-spreads'
import type { Page } from '@/shared/model'
import { state } from '@/renderer/src/service/editor'
import { resolvedArtwork, type ArtworkView } from '@/shared/layer/layers'
import ArtworkSurface from '@/renderer/src/view/layer/ArtworkSurface.vue'

const props = defineProps<{
  page: Page
  view: ArtworkView
  exportPanel?: string
  showSpine?: boolean
}>()

const guide = computed(
  () => props.showSpine && props.page.spread && spineGuide(props.page, 'center'),
)
const layers = computed(() =>
  resolvedArtwork(props.page, state.value?.project.assets ?? [], props.view),
)
</script>
