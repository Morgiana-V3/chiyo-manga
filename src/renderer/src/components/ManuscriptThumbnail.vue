<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import type { Asset, Page } from '../../../shared/model'
import { resolvedArtwork } from '../../../shared/layers'
import ArtworkSurface from './ArtworkSurface.vue'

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
const visible = ref(false)
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (props.eager || !thumbnail.value || typeof IntersectionObserver === 'undefined') {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(
    ([entry]) => {
      visible.value = entry.isIntersecting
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
<template>
  <svg
    ref="thumbnail"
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
      v-if="eager || visible"
      :layers="layers"
      :clip-panels="page.layers.filter((layer) => layer.kind === 'panel')"
      :storyboard-guides="storyboardGuides"
      :storyboard-view="page.storyboard ? 'preview' : undefined"
    />
  </svg>
</template>
