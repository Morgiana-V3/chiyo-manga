<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { Scan, Link2, Pin } from 'lucide-vue-next'
import { cameraScene, type CameraCard } from '../../../shared/board'
import type { BlockingLayout } from '../../../shared/scene-blocking'
import { cameraAngle, cameraAngles, type Lens } from '../../../shared/camera-stage'
import { execute, state } from '../editor'
import CameraPreview from './CameraPreview.vue'

const props = defineProps<{
  card: CameraCard
  boardId?: string
  preview?: BlockingLayout
  interactive: boolean
  selected: boolean
  zoom: number
}>()
const emit = defineEmits<{ preview: [scene?: BlockingLayout]; open: [] }>()
const draft = shallowRef<Lens>()
const lens = computed(() => draft.value ?? props.card.lens)
const scene = computed(
  () =>
    state.value &&
    cameraScene(state.value.project, { ...props.card, lens: lens.value }, props.preview),
)
const following = computed(() => props.card.blocking && 'sourceCardId' in props.card.blocking)
function adjust(value: Lens) {
  draft.value = value
  emit('preview', scene.value)
}
function cancel() {
  draft.value = undefined
  emit('preview')
}
async function commit(value: Lens) {
  if (!props.interactive || !state.value) {
    cancel()
    return
  }
  adjust(value)
  try {
    await execute(
      {
        type: 'board.item.update',
        boardId: props.boardId,
        id: props.card.id,
        patch: { lens: value },
      },
      state.value.project.revision,
    )
  } finally {
    cancel()
  }
}
onBeforeUnmount(() => {
  if (draft.value) emit('preview')
})
</script>

<template>
  <div
    v-if="scene"
    class="camera-card"
  >
    <CameraPreview
      :scene="scene"
      :interactive="selected && interactive"
      @adjust="adjust"
      @commit="commit"
      @cancel="cancel"
    />
    <div
      v-if="card.height >= 145"
      class="lens-strip"
    >
      <component
        :is="following ? Link2 : Pin"
        v-if="card.blocking"
        :size="13"
        :aria-label="following ? '跟随站位图' : '已固定站位'"
      />
      <template v-if="selected && interactive && card.width >= 300 && zoom >= 0.49">
        <button
          v-for="option in cameraAngles"
          :key="option.label"
          type="button"
          :aria-pressed="cameraAngle(lens.pitch) === option.label"
          @pointerdown.stop
          @dblclick.stop
          @click.stop="commit({ ...lens, pitch: option.pitch })"
        >
          {{ option.label }}
        </button>
      </template>
      <span v-else
        >{{ cameraAngle(lens.pitch) }} · {{ Math.round(Math.abs(lens.pitch)) }}°<template
          v-if="card.width > 236"
          >　{{ lens.backgroundOnly ? '空镜' : scene.actors.length + ' 人'
          }}{{ lens.fixed ? ' · 锁定' : '' }}</template
        ></span
      >
      <button
        v-if="interactive && card.width > 220"
        type="button"
        class="open-camera"
        aria-label="放大取景"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="emit('open')"
      >
        <Scan :size="15" />取景
      </button>
    </div>
  </div>
</template>

<style scoped lang="less">
.camera-card {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  width: 100%;
  height: 100%;
  color: var(--text-muted);
  background: #16171c;
}

.lens-strip {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 40px;
  padding: 0 10px;
  background: var(--surface);
  font-size: 12px;
  white-space: nowrap;
}

.lens-strip span {
  padding-left: 5px;
}

.lens-strip button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  border-radius: 6px;
  font-size: 12px;
}

.lens-strip button:hover,
.lens-strip button[aria-pressed='true'] {
  color: var(--text);
  background: #40424d;
}

.lens-strip .open-camera {
  margin-left: auto;
  color: var(--text);
}
</style>
