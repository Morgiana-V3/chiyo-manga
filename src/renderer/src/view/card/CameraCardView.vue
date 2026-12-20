<template>
  <div
    v-if="scene"
    class="view--camera-card-view camera-card"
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
          class="control-btn"
          type="button"
          :aria-pressed="cameraAngle(lens.pitch) === option.label"
          @pointerdown.stop
          @dblclick.stop
          @click.stop="commit({ ...lens, pitch: option.pitch })"
        >
          {{ option.label }}
        </button>
      </template>
      <span
        v-else
        class="item-text"
        >{{ cameraAngle(lens.pitch) }} · {{ Math.round(Math.abs(lens.pitch)) }}°<template
          v-if="card.width > 236"
          >　{{ lens.backgroundOnly ? '空镜' : scene.actors.length + ' 人'
          }}{{ lens.fixed ? ' · 锁定' : '' }}</template
        ></span
      >
      <button
        v-if="interactive && card.width > 220"
        type="button"
        class="open-camera control-btn"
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

<script lang="ts" setup>
/** 在画布节点中显示当前镜头预览及关联场景的取景信息。 */
import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { Scan, Link2, Pin } from 'lucide-vue-next'

import { cameraScene, type CameraCard } from '@/shared/board/element'
import type { BlockingLayout } from '@/shared/blocking/scene-blocking'
import { cameraAngle, cameraAngles, type Lens } from '@/shared/camera/camera-stage'
import { state, commandService } from '@/renderer/src/service/editor'
import CameraPreview from '@/renderer/src/view/camera/CameraPreview.vue'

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
const adjust = (value: Lens) => {
  draft.value = value
  emit('preview', scene.value)
}
const cancel = () => {
  draft.value = undefined
  emit('preview')
}
const commit = async (value: Lens) => {
  if (!props.interactive || !state.value) {
    cancel()
    return
  }
  adjust(value)
  try {
    await commandService.execute(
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
  if (draft.value) {
    emit('preview')
  }
})
</script>

<style lang="less" scoped>
:where(.view--camera-card-view) {
  &.camera-card {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    width: 100%;
    height: 100%;
    background: #16171c;
    color: var(--text-muted);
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

  .lens-strip .item-text {
    padding-left: 5px;
  }

  .lens-strip .control-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 9px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
  }

  .lens-strip .control-btn:hover,
  .lens-strip .control-btn[aria-pressed='true'] {
    background: #40424d;
    color: var(--text);
  }

  .lens-strip .open-camera {
    margin-left: auto;
    color: var(--text);
  }
}
</style>
