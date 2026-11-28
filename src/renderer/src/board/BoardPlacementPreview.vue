<script setup lang="ts">
import { computed } from 'vue'
import { Image as ImageIcon, PanelsTopLeft, Type } from 'lucide-vue-next'
import type { Asset } from '../../../shared/model'
import { assetUrl } from '../editor'
import { textSize, defaultCompositionSize, type Placement } from './board-items'
import { imageSize, compositionSize } from './geometry'
const props = defineProps<{
  ghost?: Placement & { clientX: number; clientY: number }
  asset?: Asset
  zoom: number
}>()
const preview = computed(() => {
  const ghost = props.ghost
  if (!ghost) {
    return undefined
  }
  const asset = props.asset
  const sizes = {
    text: textSize,
    image: asset ? imageSize(asset) : { width: 240, height: 150 },
    composition: compositionSize(defaultCompositionSize.width, defaultCompositionSize.height),
  }
  const titles = { text: '文字', image: asset?.name ?? '图片', composition: '未命名构图' }
  const icons = { text: Type, image: ImageIcon, composition: PanelsTopLeft }
  const { width, height } = sizes[ghost.kind]
  return {
    kind: ghost.kind,
    source: asset ? assetUrl(asset.id) : undefined,
    title: titles[ghost.kind],
    icon: icons[ghost.kind],
    style: {
      left: `${ghost.clientX}px`,
      top: `${ghost.clientY}px`,
      width: `${width}px`,
      height: `${height}px`,
      transform: `scale(${props.zoom})`,
    },
  }
})
</script>
<template>
  <Teleport to="body">
    <article
      v-if="preview"
      class="board-placement-preview"
      :style="preview.style"
      aria-hidden="true"
    >
      <div class="board-item-label">
        <component
          :is="preview.icon"
          :size="14"
        />
        <span class="board-placement-name">{{ preview.title }}</span>
      </div>
      <div class="board-artwork">
        <img
          v-if="preview.source"
          :src="preview.source"
          alt=""
          draggable="false"
        />
        <p
          v-else-if="preview.kind === 'text'"
          class="board-text"
        >
          点击输入文字
        </p>
        <div
          v-else-if="preview.kind === 'composition'"
          class="board-preview-paper"
        />
        <p
          v-else
          class="board-text"
        >
          选择图片…
        </p>
      </div>
    </article>
  </Teleport>
</template>
