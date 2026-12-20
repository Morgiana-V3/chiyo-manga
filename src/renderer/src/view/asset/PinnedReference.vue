<template>
  <Transition name="dialog-popup">
    <aside
      v-if="asset"
      ref="panel"
      class="view--pinned-reference pinned-ref"
      :style="{ left: `${pos.x}px`, top: `${pos.y}px`, width: `${width}px` }"
      aria-label="钉住的参考大图"
      @contextmenu.stop
    >
      <header
        class="pinned-header section-heading-row"
        tabindex="0"
        aria-label="移动参考图浮窗，方向键移动，Home 复位"
        @keydown="key"
        @lostpointercapture="endDrag"
        @pointerdown="startDrag"
        @pointermove="moveDrag"
        @pointerup="endDrag"
        @pointercancel="endDrag"
      >
        <span
          class="pinned-title item-text"
          :title="asset.name"
        >
          参考 · {{ asset.name
          }}<small
            v-if="view"
            class="tip-text"
          >
            ({{ view.name }})</small
          >
        </span>
        <div
          class="pinned-tools"
          @pointerdown.stop
        >
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="缩小浮窗"
            :disabled="width <= 200"
            data-tooltip="缩小浮窗"
            @click.stop="width = Math.max(200, width - 48)"
          >
            <ZoomOut :size="12" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="放大浮窗"
            :disabled="width >= 540"
            data-tooltip="放大浮窗"
            @click.stop="width = Math.min(540, width + 48)"
          >
            <ZoomIn :size="12" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="在独立标签页大图打开"
            data-tooltip="在独立标签页大图打开"
            @click.stop="workspaceService.openAssetTab(asset.id)"
          >
            <Maximize2 :size="12" />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            aria-label="关闭浮窗"
            data-tooltip="关闭浮窗"
            @click.stop="workspaceService.unpinReference"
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
          class="media-img"
          :width="asset.width"
          :height="asset.height"
          :src="assetUrl(asset.id)"
          :alt="asset.name"
        />
      </div>
      <p
        v-if="asset.notes"
        class="pinned-notes desc-text"
      >
        {{ asset.notes }}
      </p>
    </aside>
  </Transition>
</template>

<script lang="ts" setup>
/** 将选定参考图固定在工作区，支持移动、缩放及关闭对照。 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { X, Maximize2, ZoomIn, ZoomOut } from 'lucide-vue-next'

import { containReference } from '@/renderer/src/tool/reference-view'
import { assetUrl, state } from '@/renderer/src/service/editor'
import { pinnedReference, workspaceService } from '@/renderer/src/store/workspace'

import ReferenceCropPreview from './ReferenceCropPreview.vue'

const pos = ref({ x: 24, y: 88 })
const panel = ref<HTMLElement>()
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

const place = (point = pos.value) => {
  const box = panel.value
  if (!box) return
  const next = containReference({
    pos: point,
    width: box.offsetWidth,
    height: box.offsetHeight,
    area: {
      width: innerWidth,
      height: innerHeight,
    },
  })
  if (next.x !== pos.value.x || next.y !== pos.value.y) {
    pos.value = next
  }
}
const observer = new ResizeObserver(() => place())
watch(
  panel,
  (next) => {
    observer.disconnect()
    if (next) {
      observer.observe(next)
      place()
    }
  },
  { flush: 'post' },
)
const handleResize = () => {
  place()
}
onMounted(() => window.addEventListener('resize', handleResize))
onUnmounted(() => {
  observer.disconnect()
  window.removeEventListener('resize', handleResize)
})
const key = (event: KeyboardEvent) => {
  if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  if (!dx && !dy && event.key !== 'Home') return
  event.preventDefault()
  event.stopPropagation()
  const step = event.shiftKey ? 1 : 12
  place(
    event.key === 'Home'
      ? { x: 24, y: 88 }
      : { x: pos.value.x + dx * step, y: pos.value.y + dy * step },
  )
}
const startDrag = (event: PointerEvent): void => {
  if (
    !event.isPrimary ||
    event.button !== 0 ||
    (event.target instanceof Element && event.target.closest('button'))
  ) {
    return
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = { x: event.clientX, y: event.clientY, ox: pos.value.x, oy: pos.value.y }
}

const moveDrag = (event: PointerEvent): void => {
  if (!dragging.value) {
    return
  }
  place({
    x: dragging.value.ox + event.clientX - dragging.value.x,
    y: dragging.value.oy + event.clientY - dragging.value.y,
  })
}

const endDrag = (): void => {
  dragging.value = undefined
}
</script>

<style lang="less" scoped>
:where(.view--pinned-reference) {
  &.pinned-ref {
    position: fixed;
    z-index: 30;
    display: flex;
    flex-direction: column;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 50px);
    overflow: hidden;
    border: 1px solid #59444f;
    border-radius: 8px;
    background: rgb(32 33 38 / 95%);
    box-shadow: 0 10px 28px rgb(0 0 0 / 55%);
  }

  .pinned-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex: none;
    padding: 5px 8px;
    border-bottom: 1px solid var(--line);
    background: #2b262c;
    cursor: grab;
    user-select: none;
    touch-action: none;

    &:active {
      cursor: grabbing;
    }

    &:focus-visible {
      outline-offset: -2px;
    }
  }

  .pinned-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 11px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .pinned-tools {
    display: flex;
    gap: 2px;
  }

  .pinned-body {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    max-height: min(360px, calc(100vh - 159px));
    padding: 6px;
    overflow: hidden;
    background: #17181c;

    .media-img {
      max-width: 100%;
      max-height: min(340px, calc(100vh - 172px));
      object-fit: contain;
      user-select: none;
    }
  }

  .pinned-notes {
    max-height: 60px;
    padding: 6px 8px;
    overflow-y: auto;
    border-top: 1px solid var(--line);
    font-size: 12px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
    user-select: text;
  }
}
</style>
