<script setup lang="ts">
import GptBlossom from './GptBlossom.vue'
import NovelAiQuill from './NovelAiQuill.vue'
import { computed } from 'vue'
import { ImageUp, Image as ImageIcon, PanelsTopLeft, Type } from 'lucide-vue-next'
import type { Asset } from '../../../shared/model'
import { assetUrl } from '../editor'
import { emptyImageSize, textSize, defaultCompositionSize, type Placement } from './board-items'
import { nodeSize } from './nai-v5'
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
    'gpt-image': nodeSize,
    'nai-v5': nodeSize,
    text: textSize,
    image: asset ? imageSize(asset) : emptyImageSize,
    composition: compositionSize(defaultCompositionSize.width, defaultCompositionSize.height),
  }
  const titles = {
    'gpt-image': 'GPT 生图',
    'nai-v5': 'V5 生图',
    text: '文字',
    image: asset?.name ?? '图片',
    composition: '未命名构图',
  }
  const icons = {
    'gpt-image': GptBlossom,
    'nai-v5': NovelAiQuill,
    text: Type,
    image: ImageIcon,
    composition: PanelsTopLeft,
  }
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
        <div
          v-else-if="preview.kind === 'image'"
          class="board-empty-image"
        >
          <span class="board-image-upload"
            ><ImageUp
              :size="26"
              :stroke-width="1.5"
            />点击上传图片</span
          >
          <small>或拖入本地文件 / 素材</small>
        </div>
        <p
          v-else
          class="board-text"
        >
          编辑提示词
        </p>
      </div>
    </article>
  </Teleport>
</template>
