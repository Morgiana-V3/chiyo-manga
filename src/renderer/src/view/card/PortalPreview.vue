<template>
  <div
    class="view--portal-preview portal-preview"
    :class="{ 'is-compact': compact }"
  >
    <template v-if="source && state">
      <ManuscriptThumbnail
        v-if="source.page"
        :page="source.page"
        :assets="state.project.assets"
        eager
      />
      <ReferenceCropPreview
        v-else-if="source.asset && view"
        :asset="source.asset"
        :crop="view"
        :label="source.name"
      />
      <img
        v-else-if="source.asset"
        class="media-img"
        :width="source.asset.width"
        :height="source.asset.height"
        :src="assetUrl(source.asset.id)"
        :alt="source.name"
        draggable="false"
      />
      <CameraPreview
        v-else-if="source.item?.kind === 'camera'"
        :scene="cameraScene(state.project, source.item)"
      />
      <BlockingMap
        v-else-if="source.item?.kind === 'blocking'"
        :layout="source.item.layout"
      />
      <p
        v-else-if="source.item?.kind === 'review'"
        class="desc-text"
      >
        {{ reviewSummary(source.item.review) }}<br />{{
          reviewRows(source.item.review)
            .filter((c) => c.reason)
            .map((c) => c.label + ' · ' + c.reason)
            .join(' / ')
        }}
      </p>
      <p
        v-else-if="source.item?.kind === 'text'"
        class="desc-text"
      >
        {{ source.item.text || '空文字节点' }}
      </p>
      <p
        v-else-if="source.item && 'recipe' in source.item"
        class="desc-text"
      >
        {{ source.item.recipe.prompt || '尚未出图' }}
      </p>
      <div
        v-else
        class="empty"
      >
        <template v-if="source.item?.kind === 'image'">
          <ImageIcon :size="20" /><span class="item-text">尚未添加图片</span>
        </template>
        <template v-else><LayoutGrid :size="20" /><span class="item-text">空画布</span></template>
      </div>
    </template>
    <div
      v-else
      class="empty"
    >
      <Link2Off :size="20" /><span class="item-text">双击重新选择</span>
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 展示联动指向的画布内容，在目标不可用时保留可辨认的说明。 */
import { computed } from 'vue'
import { Image as ImageIcon, Link2Off, LayoutGrid } from 'lucide-vue-next'

import { resolvePortal, type PortalTarget } from '@/shared/board/board-portals'
import { state, assetUrl } from '@/renderer/src/service/editor'
import { cameraScene } from '@/shared/board/element'
import { reviewSummary, reviewRows } from '@/shared/review/page-review'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'
import ReferenceCropPreview from '@/renderer/src/view/asset/ReferenceCropPreview.vue'
import BlockingMap from '@/renderer/src/view/blocking/BlockingMap.vue'
import CameraPreview from '@/renderer/src/view/camera/CameraPreview.vue'

const props = defineProps<{ target: PortalTarget; compact?: boolean }>()
const source = computed(() => state.value && resolvePortal(state.value.project, props.target))
const view = computed(() =>
  source.value?.asset?.referenceViews?.find((v) => v.id === source.value?.viewId),
)
</script>

<style lang="less" scoped>
:where(.view--portal-preview) {
  &.portal-preview {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--surface-sunken);
    color: var(--text-muted);
    pointer-events: none;
  }

  &.portal-preview > .media-img,
  &.portal-preview > :where(.vector-img, .lucide) {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  &.portal-preview .desc-text {
    place-self: stretch;
    padding: 8px 10px;
    margin: 0;
    overflow: hidden;
    font-size: 14px;
    color: var(--text);
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &.is-compact .desc-text {
    padding: 6px;
    font-size: 12px;
  }

  .empty {
    display: grid;
    gap: 6px;
    justify-items: center;
    font-size: 12px;
  }
}
</style>
