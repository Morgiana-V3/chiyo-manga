<template>
  <g
    v-for="layer in children"
    v-show="layer.visible"
    :key="layer.id"
    class="view--layer-artwork"
    :data-layer="layer.id"
    :data-lettering="layer.kind === 'text' || layer.kind === 'balloon' ? '' : undefined"
    :data-pass="pass"
    :class="{ 'is-lettering': pass === 'lettering' }"
    :mask="
      pass === 'foreground' && layer.breakoutMask && layer.parentId
        ? `url(#${clipPrefix}fore-${layer.id})`
        : undefined
    "
    :clip-path="
      layer.parentId && pass !== 'foreground' && (!layer.breakout || layer.breakoutMask)
        ? `url(#${clipPrefix}${layer.parentId})`
        : undefined
    "
  >
    <g
      v-if="layer.kind === 'group'"
      :opacity="layer.opacity"
    >
      <LayerArtwork
        :layers="layers"
        :pass="pass"
        :export-panel="exportPanel"
        :folder-id="layer.id"
        :clip-prefix="clipPrefix"
        :interactive="interactive"
        :storyboard-guides="storyboardGuides"
        :storyboard-view="storyboardView"
        @down="(event, child) => emit('down', event, child)"
      />
    </g>
    <g
      v-else
      :clip-path="
        exportPanel &&
        !(layer.parentId === exportPanel && (pass === 'foreground' || layer.breakout))
          ? `url(#${clipPrefix}${exportPanel})`
          : undefined
      "
      :mask="
        pass === 'base' && layer.breakoutMask && layer.parentId
          ? `url(#${clipPrefix}base-${layer.id})`
          : undefined
      "
      @pointerdown="emit('down', $event, layer)"
    >
      <StoryboardPanel
        v-if="storyboardView && pass === 'base' && layer.kind === 'panel'"
        :panel="layer"
        :clip-id="clipPrefix + layer.id"
        :view="storyboardView"
      />
      <LayerVisual
        v-else
        :layer="layer"
        :pass="pass"
      />
      <StoryboardPanelGuide
        v-if="
          storyboardGuides &&
          !storyboardView &&
          pass === 'base' &&
          layer.kind === 'panel' &&
          layer.storyboardTechniques?.length &&
          !layer.sceneCamera
        "
        :layer="layer"
        :clip-path="`url(#${clipPrefix}${layer.id})`"
      />
      <rect
        v-if="interactive && (layer.kind === 'text' || layer.kind === 'effect')"
        data-editor-only="true"
        :x="layer.x"
        :y="layer.y"
        :width="layer.width"
        :height="layer.height"
        :transform="`rotate(${layer.rotation} ${layer.x + layer.width / 2} ${layer.y + layer.height / 2})`"
        fill="transparent"
      />
    </g>
  </g>
  <g
    v-if="interactive && pass === 'base'"
    :id="clipPrefix + 'ink-' + (folderId ?? 'root')"
    class="view--layer-artwork"
    data-editor-only="true"
    pointer-events="none"
  />
</template>

<script lang="ts" setup>
/** 依照可见性、裁切和输出阶段组合图层画稿，控制编辑专用指引的显示。 */
import { computed } from 'vue'

import type { Layer } from '@/shared/model'
import { childrenOf, paintsInPass, type ArtworkPass } from '@/shared/layer/layers'
import StoryboardPanel from '@/renderer/src/view/storyboard/StoryboardPanel.vue'
import StoryboardPanelGuide from '@/renderer/src/view/storyboard/StoryboardPanelGuide.vue'

import LayerVisual from './LayerVisual.vue'

const props = withDefaults(
  defineProps<{
    layers: Layer[]
    exportPanel?: string
    pass: ArtworkPass
    folderId?: string | null
    clipPrefix: string
    interactive?: boolean
    storyboardView?: 'edit' | 'preview' | 'print'
    storyboardGuides?: boolean
  }>(),
  { folderId: null, interactive: false, exportPanel: undefined, storyboardView: undefined },
)
const emit = defineEmits<{ down: [event: PointerEvent, layer: Layer] }>()
const children = computed(() =>
  childrenOf(props.layers, props.folderId).filter((l) => paintsInPass(l, props.pass)),
)
</script>

<style lang="less" scoped>
:where(.view--layer-artwork) {
  &.is-lettering {
    cursor: var(--lettering-cursor, inherit);
  }
}
</style>
