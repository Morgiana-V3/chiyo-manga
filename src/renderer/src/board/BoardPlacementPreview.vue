<script setup lang="ts">
import GptBlossom from './GptBlossom.vue'
import NovelAiQuill from './NovelAiQuill.vue'
import { computed } from 'vue'
import BlockingMap from './BlockingMap.vue'
import CameraPreview from './CameraPreview.vue'
import BoardReviewCard from './BoardReviewCard.vue'
import { reviewSize } from '../../../shared/page-review'
import { cameraSetup, initialLens } from '../../../shared/camera-stage'
import { initialBlocking } from '../../../shared/scene-blocking'
import { portalDraftSize } from './portal-options'
import {
  Group,
  MapPin,
  Camera,
  ClipboardCheck,
  SquareArrowOutUpRight,
  ImageUp,
  Image as ImageIcon,
  Film,
  PanelsTopLeft,
  StickyNote,
  Type,
} from 'lucide-vue-next'
import type { Asset } from '../../../shared/model'
import { assetUrl } from '../editor'
import {
  defaultGroupSize,
  blockingSize,
  lensSize,
  emptyImageSize,
  noteSize,
  textSize,
  defaultCompositionSize,
  type Placement,
} from './board-items'
import { nodeSize } from './nai-v5'
import { imageSize, compositionSize } from './geometry'
const blockingPreview = initialBlocking()
const lensPreview = { ...cameraSetup('dialogue'), lens: initialLens() }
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
    blocking: blockingSize,
    camera: lensSize,
    review: reviewSize,
    group: defaultGroupSize,
    portal: portalDraftSize,
    'gpt-image': nodeSize,
    'nai-v5': nodeSize,
    text: textSize,
    note: noteSize,
    image: asset ? imageSize(asset) : emptyImageSize,
    storyboard: compositionSize(defaultCompositionSize.width, defaultCompositionSize.height),
    composition: compositionSize(defaultCompositionSize.width, defaultCompositionSize.height),
  }
  const titles = {
    blocking: '站位图',
    camera: '3D 镜头',
    review: '验收单',
    group: '分组',
    portal: '联动',
    'gpt-image': 'GPT 生图',
    'nai-v5': 'V5 生图',
    text: '文字',
    note: '备注',
    image: asset?.name ?? '图片',
    storyboard: '分镜稿',
    composition: '未命名构图',
  }
  const icons = {
    blocking: MapPin,
    camera: Camera,
    review: ClipboardCheck,
    group: Group,
    portal: SquareArrowOutUpRight,
    'gpt-image': GptBlossom,
    'nai-v5': NovelAiQuill,
    text: Type,
    note: StickyNote,
    image: ImageIcon,
    storyboard: Film,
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
      :class="{
        'is-page': preview.kind === 'composition' || preview.kind === 'storyboard',
        'is-group': preview.kind === 'group',
      }"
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
        <BoardReviewCard v-else-if="preview.kind === 'review'" />
        <CameraPreview
          v-else-if="preview.kind === 'camera'"
          :scene="lensPreview"
        />
        <BlockingMap
          v-else-if="preview.kind === 'blocking'"
          :layout="blockingPreview"
        />
        <div
          v-else-if="preview.kind === 'note'"
          class="note-draft"
        >
          <strong>待修改</strong>
          <span>放到构图上可直接关联</span>
        </div>
        <p
          v-else-if="preview.kind === 'text'"
          class="board-text"
        >
          点击输入文字
        </p>
        <div
          v-else-if="preview.kind === 'composition' || preview.kind === 'storyboard'"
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
          v-else-if="preview.kind === 'portal'"
          class="portal-draft"
        >
          <SquareArrowOutUpRight :size="17" />松开选择联动目标
        </p>
        <p
          v-else-if="preview.kind !== 'group'"
          class="board-text"
        >
          编辑提示词
        </p>
      </div>
    </article>
  </Teleport>
</template>

<style scoped lang="less">
.note-draft {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  color: var(--text-muted);
  background: color-mix(in srgb, #f1c27e 6%, var(--surface));

  strong {
    color: #f1c27e;
  }
}

.portal-draft {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: auto;
  color: var(--text-muted);
}
</style>
