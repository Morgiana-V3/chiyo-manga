<script setup lang="ts">
import { computed, ref } from 'vue'
import { X, Maximize2, ZoomIn, ZoomOut } from 'lucide-vue-next'
import ReferenceCropPreview from './ReferenceCropPreview.vue'
import { assetUrl, state } from '../editor'
import { openAssetTab, pinnedReference, unpinReference } from '../session'

const pos = ref({ x: 24, y: 68 })
const width = ref(280)
const dragging = ref<{ x: number; y: number; ox: number; oy: number }>()

const asset = computed(() =>
  pinnedReference.value
    ? state.value?.project.assets.find((item) => item.id === pinnedReference.value?.assetId)
    : undefined,
)

const view = computed(() =>
  pinnedReference.value?.viewId
    ? asset.value?.referenceViews?.find((v) => v.id === pinnedReference.value?.viewId)
    : undefined,
)

function startDrag(event: PointerEvent): void {
  if (event.button !== 0) {
    return
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = { x: event.clientX, y: event.clientY, ox: pos.value.x, oy: pos.value.y }
}

function moveDrag(event: PointerEvent): void {
  if (!dragging.value) {
    return
  }
  pos.value = {
    x: Math.max(8, dragging.value.ox + event.clientX - dragging.value.x),
    y: Math.max(40, dragging.value.oy + event.clientY - dragging.value.y),
  }
}

function endDrag(): void {
  dragging.value = undefined
}
</script>

<template>
  <Transition name="dialog-popup">
    <aside
      v-if="asset"
      class="pinned-ref"
      :style="{ left: `${pos.x}px`, top: `${pos.y}px`, width: `${width}px` }"
      aria-label="钉住的参考大图"
    >
      <header
        class="pinned-header"
        @pointerdown="startDrag"
        @pointermove="moveDrag"
        @pointerup="endDrag"
        @pointercancel="endDrag"
      >
        <span class="pinned-title">
          参考 · {{ asset.name }}<small v-if="view"> ({{ view.name }})</small>
        </span>
        <div class="pinned-tools">
          <button
            type="button"
            class="icon-button"
            title="缩小浮窗"
            @click.stop="width = Math.max(200, width - 48)"
          >
            <ZoomOut :size="12" />
          </button>
          <button
            type="button"
            class="icon-button"
            title="放大浮窗"
            @click.stop="width = Math.min(540, width + 48)"
          >
            <ZoomIn :size="12" />
          </button>
          <button
            type="button"
            class="icon-button"
            title="在独立标签页大图打开"
            @click.stop="openAssetTab(asset.id)"
          >
            <Maximize2 :size="12" />
          </button>
          <button
            type="button"
            class="icon-button"
            title="关闭浮窗"
            @click.stop="unpinReference"
          >
            <X :size="12" />
          </button>
        </div>
      </header>
      <div class="pinned-body">
        <ReferenceCropPreview
          v-if="view"
          :asset="asset"
          :crop="view"
          :label="view.name"
        />
        <img
          v-else
          :src="assetUrl(asset.id)"
          :alt="asset.name"
        />
      </div>
      <p
        v-if="asset.notes"
        class="pinned-notes"
      >
        {{ asset.notes }}
      </p>
    </aside>
  </Transition>
</template>

<style scoped lang="less">
.pinned-ref {
  position: fixed;
  z-index: 30;
  display: flex;
  flex-direction: column;
  background: rgb(32 33 38 / 95%);
  border: 1px solid #59444f;
  border-radius: 8px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 55%);
  overflow: hidden;
}

.pinned-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 8px;
  background: #2b262c;
  border-bottom: 1px solid var(--line);
  cursor: move;
  user-select: none;
}

.pinned-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pinned-tools {
  display: flex;
  gap: 2px;
}

.pinned-body {
  display: flex;
  align-items: center;
  justify-content: center;
  max-height: 360px;
  padding: 6px;
  background: #17181c;

  img {
    max-width: 100%;
    max-height: 340px;
    object-fit: contain;
  }
}

.pinned-notes {
  padding: 6px 8px;
  font-size: 10px;
  color: var(--text-muted);
  border-top: 1px solid var(--line);
  max-height: 60px;
  overflow-y: auto;
}
</style>
