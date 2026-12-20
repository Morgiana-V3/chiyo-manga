<template>
  <section
    v-if="asset"
    class="view--asset-viewer-tab asset-viewer content-section"
  >
    <div
      ref="stage"
      class="viewer-stage"
      tabindex="0"
      role="group"
      aria-label="参考图大图，方向键平移，加减键缩放，0 或双击复位"
      @keydown="key"
      @lostpointercapture="endPan"
      @dblclick.self="resetView"
      @wheel="handleWheel"
      @pointerdown="startPan"
      @pointermove="movePan"
      @pointerup="endPan"
      @pointercancel="endPan"
    >
      <div
        class="viewer-floating-bar"
        @pointerdown.stop
      >
        <span
          class="item-text"
          :title="asset.name"
          >{{ asset.name }} · {{ asset.width }} × {{ asset.height }} px</span
        >
        <button
          type="button"
          class="icon-button control-btn"
          aria-label="缩小"
          data-tooltip="缩小"
          :disabled="zoom <= 0.1"
          @click="zoomTo(zoom / 1.25)"
        >
          <ZoomOut :size="14" />
        </button>
        <span class="item-text">{{ Math.round(zoom * 100) }}%</span>
        <button
          type="button"
          class="icon-button control-btn"
          aria-label="放大"
          data-tooltip="放大"
          :disabled="zoom >= 5"
          @click="zoomTo(zoom * 1.25)"
        >
          <ZoomIn :size="14" />
        </button>
        <button
          type="button"
          class="icon-button control-btn"
          title="复位视角"
          data-shortcut="0"
          aria-label="复位视角"
          @click="resetView"
        >
          <RotateCcw :size="14" />
        </button>
        <button
          type="button"
          class="primary control-btn"
          title="在画布角落显示这张参考图"
          @click="workspaceService.pinReference(asset.id, viewId || undefined)"
        >
          <Pin :size="13" />钉住对照
        </button>
      </div>

      <img
        ref="picture"
        :width="asset.width"
        :height="asset.height"
        class="viewer-image media-img"
        :src="assetUrl(asset.id)"
        :alt="asset.name"
        draggable="false"
        :style="{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }"
      />
    </div>

    <aside class="viewer-meta">
      <div class="section-heading">
        <h2 class="section-title">素材信息</h2>
        <span class="muted item-text">{{ assetLabels[asset.kind] }} · v{{ asset.version }}</span>
      </div>
      <label class="field-label">
        辨识特征
        <textarea
          class="memo-input"
          :value="asset.notes"
          maxlength="10000"
          rows="4"
          placeholder="记录角色发型、饰品、服装结构等特征…"
          @change="updateNotes"
        />
      </label>
      <ReferenceViewPicker
        :key="asset.id"
        v-model="viewId"
        :asset="asset"
        label="设定图"
      />
    </aside>
  </section>
</template>

<script lang="ts" setup>
/** 在独立标签中查看素材原图，管理缩放、平移和返回画布的操作。 */
import { computed, onUnmounted, ref, watch } from 'vue'
import { Pin, ZoomIn, ZoomOut, RotateCcw } from 'lucide-vue-next'

import { zoomAtPoint } from '@/renderer/src/tool/reference-view'
import { assetLabels } from '@/shared/model'
import { assetUrl, state, commandService } from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'

import ReferenceViewPicker from './ReferenceViewPicker.vue'

const props = defineProps<{ assetId: string }>()
const zoom = ref(1)
const stage = ref<HTMLElement>()
const picture = ref<HTMLImageElement>()
const pan = ref({ x: 0, y: 0 })
const dragging = ref<{ x: number; y: number; ox: number; oy: number }>()
const viewId = ref('')

const asset = computed(() => state.value?.project.assets.find((item) => item.id === props.assetId))

const place = (x: number, y: number) => {
  const container = stage.value
  const image = picture.value
  if (!container || !image) return
  const limit = (space: number, size: number) =>
    Math.max(0, space / 2 + (size * zoom.value) / 2 - Math.min(size * zoom.value, 56))
  const maxX = limit(container.clientWidth, image.offsetWidth)
  const maxY = limit(container.clientHeight, image.offsetHeight)
  pan.value = { x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) }
}
const observer = new ResizeObserver(() => place(pan.value.x, pan.value.y))
watch(
  stage,
  (element) => {
    observer.disconnect()
    if (element) {
      observer.observe(element)
    }
  },
  { flush: 'post' },
)
onUnmounted(() => observer.disconnect())

const resetView = (): void => {
  zoom.value = 1
  pan.value = { x: 0, y: 0 }
}

watch(
  () => props.assetId,
  () => {
    viewId.value = ''
    resetView()
  },
)
const zoomTo = (amount: number, x = 0, y = 0) => {
  const next = Math.max(0.1, Math.min(5, amount))
  const point = zoomAtPoint({ pos: pan.value, oldZoom: zoom.value, newZoom: next, point: { x, y } })
  zoom.value = next
  place(point.x, point.y)
}
const key = (event: KeyboardEvent) => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.currentTarget !== event.target) return
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  const step = event.shiftKey ? 60 : 16
  if (dx || dy) {
    place(pan.value.x + dx * step, pan.value.y + dy * step)
  } else if (event.key === '0' || event.key === 'Home') {
    resetView()
  } else if (['+', '='].includes(event.key)) {
    zoomTo(zoom.value * 1.25)
  } else if (event.key === '-') {
    zoomTo(zoom.value / 1.25)
  } else {
    return
  }
  event.preventDefault()
  event.stopPropagation()
}
const handleWheel = (event: WheelEvent): void => {
  event.preventDefault()
  const factor = Math.exp(-Math.max(-150, Math.min(150, event.deltaY)) * 0.0015)
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  zoomTo(
    zoom.value * factor,
    event.clientX - rect.x - rect.width / 2,
    event.clientY - rect.y - rect.height / 2,
  )
}

const startPan = (event: PointerEvent): void => {
  if (!event.isPrimary || (event.button !== 0 && event.button !== 1)) {
    return
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = { x: event.clientX, y: event.clientY, ox: pan.value.x, oy: pan.value.y }
}

const movePan = (event: PointerEvent): void => {
  if (!dragging.value) {
    return
  }
  place(
    dragging.value.ox + event.clientX - dragging.value.x,
    dragging.value.oy + event.clientY - dragging.value.y,
  )
}

const endPan = (): void => {
  dragging.value = undefined
}

const updateNotes = (event: Event): void => {
  if (!asset.value) {
    return
  }
  void commandService.execute({
    type: 'asset.update',
    id: asset.value.id,
    patch: { notes: (event.target as HTMLTextAreaElement).value },
  })
}
</script>

<style lang="less" scoped>
:where(.view--asset-viewer-tab) {
  &.asset-viewer {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 290px;
    flex: 1;
    min-height: 0;
  }

  .viewer-stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: #17181c;
    outline-offset: -3px;
    cursor: grab;
    touch-action: none;

    &:active {
      cursor: grabbing;
    }
  }

  .viewer-floating-bar {
    position: absolute;
    z-index: 3;
    top: 12px;
    left: 50%;
    display: flex;
    align-items: center;
    gap: 8px;
    width: max-content;
    max-width: calc(100% - 32px);
    padding: 5px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: rgb(32 33 38 / 92%);
    font-size: 11px;
    white-space: nowrap;
    transform: translateX(-50%);
    cursor: default;

    > .control-btn {
      flex: none;
    }

    > .item-text:first-child {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  }

  .viewer-image {
    max-width: 85%;
    max-height: 85%;
    object-fit: contain;
    pointer-events: none;
    user-select: none;
  }

  .viewer-meta {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    overflow-y: auto;
    border-left: 1px solid var(--line);
    background: var(--surface);
  }
}
</style>
