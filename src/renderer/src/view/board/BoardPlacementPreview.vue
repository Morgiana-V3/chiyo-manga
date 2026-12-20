<template>
  <Teleport to="body">
    <article
      v-if="preview"
      class="view--board-placement-preview board-placement-preview"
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
        <span class="board-placement-name item-text">{{ preview.title }}</span>
      </div>
      <div class="board-artwork">
        <img
          v-if="preview.source"
          class="media-img"
          :width="asset?.width"
          :height="asset?.height"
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
          <strong class="emphasis-text">待修改</strong>
          <span class="item-text">放到构图上可直接关联</span>
        </div>
        <p
          v-else-if="preview.kind === 'text'"
          class="board-text desc-text"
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
          <span class="board-image-upload item-text"
            ><ImageUp
              :size="26"
              :stroke-width="1.5"
            />点击上传图片</span
          >
          <small class="tip-text">或拖入本地文件 / 素材</small>
        </div>
        <p
          v-else-if="preview.kind === 'portal'"
          class="portal-draft desc-text"
        >
          <SquareArrowOutUpRight :size="17" />松开选择联动目标
        </p>
        <p
          v-else-if="preview.kind !== 'group'"
          class="board-text desc-text"
        >
          编辑提示词
        </p>
      </div>
    </article>
  </Teleport>
</template>

<script lang="ts" setup>
/** 在放置素材或新节点前显示即将占用的画布范围。 */
import { computed } from 'vue'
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

import { reviewSize } from '@/shared/review/page-review'
import { cameraSetup, initialLens } from '@/shared/camera/camera-stage'
import { initialBlocking } from '@/shared/blocking/scene-blocking'
import type { Asset } from '@/shared/model'
import { assetUrl } from '@/renderer/src/service/editor'
import GptBlossom from '@/renderer/src/component/GptBlossom.vue'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'
import { portalDraftSize, imageSize, compositionSize } from '@/renderer/src/service/board'
import {
  defaultGroupSize,
  blockingSize,
  lensSize,
  emptyImageSize,
  noteSize,
  textSize,
  defaultCompositionSize,
  type Placement,
} from '@/renderer/src/hook/board'
import { nodeSize } from '@/renderer/src/service/agent'
import BlockingMap from '@/renderer/src/view/blocking/BlockingMap.vue'
import CameraPreview from '@/renderer/src/view/camera/CameraPreview.vue'
import BoardReviewCard from '@/renderer/src/view/card/BoardReviewCard.vue'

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

<style lang="less" scoped>
:where(.view--board-placement-preview) {
  .note-draft {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
    padding: 14px;
    background: color-mix(in srgb, #f1c27e 6%, var(--surface));
    color: var(--text-muted);

    .emphasis-text {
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
}
</style>
