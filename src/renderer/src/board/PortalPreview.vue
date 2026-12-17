<script setup lang="ts">
import { computed } from 'vue'
import { Image as ImageIcon, Link2Off, LayoutGrid } from 'lucide-vue-next'
import { resolvePortal, type PortalTarget } from '../../../shared/board-portals'
import { state, assetUrl } from '../editor'
import ManuscriptThumbnail from '../components/ManuscriptThumbnail.vue'
import ReferenceCropPreview from '../components/ReferenceCropPreview.vue'
import BlockingMap from './BlockingMap.vue'
import CameraPreview from './CameraPreview.vue'
import { cameraScene } from '../../../shared/board'
import { reviewSummary, reviewRows } from '../../../shared/page-review'
const props = defineProps<{ target: PortalTarget; compact?: boolean }>()
const source = computed(() => state.value && resolvePortal(state.value.project, props.target))
const view = computed(() =>
  source.value?.asset?.referenceViews?.find((v) => v.id === source.value?.viewId),
)
</script>
<template>
  <div
    class="portal-preview"
    :class="{ compact }"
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
      <p v-else-if="source.item?.kind === 'review'">
        {{ reviewSummary(source.item.review) }}<br />{{
          reviewRows(source.item.review)
            .filter((c) => c.reason)
            .map((c) => c.label + ' · ' + c.reason)
            .join(' / ')
        }}
      </p>
      <p v-else-if="source.item?.kind === 'text'">{{ source.item.text || '空文字节点' }}</p>
      <p v-else-if="source.item && 'recipe' in source.item">
        {{ source.item.recipe.prompt || '尚未出图' }}
      </p>
      <div
        v-else
        class="empty"
      >
        <template v-if="source.item?.kind === 'image'">
          <ImageIcon :size="20" /><span>尚未添加图片</span>
        </template>
        <template v-else><LayoutGrid :size="20" /><span>空画布</span></template>
      </div>
    </template>
    <div
      v-else
      class="empty"
    >
      <Link2Off :size="20" /><span>双击重新选择</span>
    </div>
  </div>
</template>
<style scoped lang="less">
.portal-preview {
  width: 100%;
  height: 100%;
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  place-items: center;
  background: var(--surface-sunken);
  color: var(--text-muted);
  pointer-events: none;
  overflow: hidden;
}

.portal-preview > img,
.portal-preview > svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.portal-preview p {
  place-self: stretch;
  overflow: hidden;
  margin: 0;
  padding: 8px 10px;
  color: var(--text);
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.compact p {
  padding: 6px;
  font-size: 12px;
}

.empty {
  display: grid;
  justify-items: center;
  gap: 6px;
  font-size: 12px;
}
</style>
