<template>
  <PanelClips
    class="view--artwork-surface"
    :panels="clipPanels ?? panels"
    :layers="layers"
    :prefix="prefix"
  />
  <template
    v-for="pass in artworkPasses"
    :key="pass"
  >
    <LayerArtwork
      :pass="pass"
      :export-panel="exportPanel"
      :layers="layers"
      :clip-prefix="prefix"
      :interactive="interactive"
      :storyboard-guides="storyboardGuides"
      :storyboard-view="storyboardView"
      @down="(event, l) => emit('down', event, l)"
    />
  </template>
</template>

<script lang="ts" setup>
/** 按画页的输出视图组织图层和裁切路径，供预览和渲染复用。 */
import { computed, useId } from 'vue'

import type { Layer } from '@/shared/model'
import { artworkPasses } from '@/shared/layer/layers'
import PanelClips from '@/renderer/src/view/composition/PanelClips.vue'

import LayerArtwork from './LayerArtwork.vue'

const props = defineProps<{
  layers: Layer[]
  clipPanels?: Layer[]
  interactive?: boolean
  storyboardView?: 'edit' | 'preview' | 'print'
  storyboardGuides?: boolean
  exportPanel?: string
}>()
const emit = defineEmits<{ down: [event: PointerEvent, layer: Layer] }>()
const prefix = 'art-' + useId() + '-'
defineExpose({ prefix })
const panels = computed(() => props.layers.filter((l) => l.kind === 'panel'))
</script>
