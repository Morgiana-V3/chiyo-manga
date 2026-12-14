<script setup lang="ts">
import { computed, ref } from 'vue'
import { Pin, ZoomIn, ZoomOut, RotateCcw } from 'lucide-vue-next'
import ReferenceViewPicker from './ReferenceViewPicker.vue'
import { assetLabels } from '../../../shared/model'
import { assetUrl, execute, state } from '../editor'
import { pinReference } from '../session'

const props = defineProps<{ assetId: string }>()
const zoom = ref(1)
const pan = ref({ x: 0, y: 0 })
const dragging = ref<{ x: number; y: number; ox: number; oy: number }>()
const viewId = ref('')

const asset = computed(() => state.value?.project.assets.find((item) => item.id === props.assetId))

function onWheel(event: WheelEvent): void {
  event.preventDefault()
  const factor = Math.exp(-Math.max(-150, Math.min(150, event.deltaY)) * 0.0015)
  zoom.value = Math.max(0.1, Math.min(5, zoom.value * factor))
}

function startPan(event: PointerEvent): void {
  if (event.button !== 0 && event.button !== 1) {
    return
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  dragging.value = { x: event.clientX, y: event.clientY, ox: pan.value.x, oy: pan.value.y }
}

function movePan(event: PointerEvent): void {
  if (!dragging.value) {
    return
  }
  pan.value = {
    x: dragging.value.ox + event.clientX - dragging.value.x,
    y: dragging.value.oy + event.clientY - dragging.value.y,
  }
}

function endPan(): void {
  dragging.value = undefined
}

function resetView(): void {
  zoom.value = 1
  pan.value = { x: 0, y: 0 }
}

function updateNotes(event: Event): void {
  if (!asset.value) {
    return
  }
  void execute({
    type: 'asset.update',
    id: asset.value.id,
    patch: { notes: (event.target as HTMLTextAreaElement).value },
  })
}
</script>

<template>
  <section
    v-if="asset"
    class="asset-viewer"
  >
    <div
      class="viewer-stage"
      @wheel="onWheel"
      @pointerdown="startPan"
      @pointermove="movePan"
      @pointerup="endPan"
      @pointercancel="endPan"
    >
      <div
        class="viewer-floating-bar"
        @pointerdown.stop
      >
        <span :title="asset.name"
          >{{ asset.name }} · {{ asset.width }} × {{ asset.height }} px</span
        >
        <button
          type="button"
          class="icon-button"
          aria-label="缩小"
          data-tooltip="缩小"
          @click="zoom = Math.max(0.1, zoom / 1.25)"
        >
          <ZoomOut :size="14" />
        </button>
        <span>{{ Math.round(zoom * 100) }}%</span>
        <button
          type="button"
          class="icon-button"
          aria-label="放大"
          data-tooltip="放大"
          @click="zoom = Math.min(5, zoom * 1.25)"
        >
          <ZoomIn :size="14" />
        </button>
        <button
          type="button"
          class="icon-button"
          title="复位视角"
          aria-label="复位视角"
          @click="resetView"
        >
          <RotateCcw :size="14" />
        </button>
        <button
          type="button"
          class="primary"
          title="在画布角落显示这张参考图"
          @click="pinReference(asset.id, viewId || undefined)"
        >
          <Pin :size="13" />钉住对照
        </button>
      </div>

      <img
        class="viewer-image"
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
        <h2>素材信息</h2>
        <span class="muted">{{ assetLabels[asset.kind] }} · v{{ asset.version }}</span>
      </div>
      <label>
        辨识特征
        <textarea
          :value="asset.notes"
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

<style scoped lang="less">
.asset-viewer {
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
  cursor: grab;

  &:active {
    cursor: grabbing;
  }
}

.viewer-floating-bar {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 3;
  width: max-content;
  max-width: calc(100% - 32px);
  white-space: nowrap;
  cursor: default;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 11px;
  background: rgb(32 33 38 / 92%);
  border: 1px solid var(--line);
  border-radius: 8px;
  transform: translateX(-50%);

  > span:first-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.viewer-image {
  max-width: 85%;
  max-height: 85%;
  object-fit: contain;
  user-select: none;
  pointer-events: none;
}

.viewer-meta {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  overflow-y: auto;
  background: var(--surface);
  border-left: 1px solid var(--line);
}
</style>
