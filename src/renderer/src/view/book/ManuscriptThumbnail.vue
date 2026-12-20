<template>
  <svg
    ref="thumbnail"
    class="view--manuscript-thumbnail vector-img"
    width="100%"
    height="100%"
    :preserveAspectRatio="align"
    :viewBox="`0 0 ${page.width} ${page.height}`"
  >
    <rect
      :width="page.width"
      :height="page.height"
      fill="white"
    />
    <ArtworkSurface
      v-if="eager || isVisible"
      :layers="layers"
      :clip-panels="page.layers.filter((layer) => layer.kind === 'panel')"
      :storyboard-guides="storyboardGuides"
      :storyboard-view="page.storyboard ? 'preview' : undefined"
    />
  </svg>
</template>

<script lang="ts" setup>
/** 将画页图层按比例缩绘成缩略图，保留画格、主要内容与当前版本标识。 */
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'

import type { Asset, Page } from '@/shared/model'
import { resolvedArtwork } from '@/shared/layer/layers'
import ArtworkSurface from '@/renderer/src/view/layer/ArtworkSurface.vue'

const props = defineProps<{
  page: Page
  assets: Asset[]
  align?: string
  storyboardGuides?: boolean
  eager?: boolean
  includeDrafts?: boolean
}>()
const layers = computed(() =>
  resolvedArtwork(props.page, props.assets, props.includeDrafts ? 'visible' : 'final'),
)
const thumbnail = ref<SVGSVGElement>()
const isVisible = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (props.eager || !thumbnail.value || typeof IntersectionObserver === 'undefined') {
    isVisible.value = true
    return
  }
  observer = new IntersectionObserver(
    ([entry]) => {
      isVisible.value = entry.isIntersecting
    },
    {
      root: thumbnail.value.closest('.reader-viewport, .boards-overview'),
      rootMargin: '320px 0px',
    },
  )
  observer.observe(thumbnail.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
