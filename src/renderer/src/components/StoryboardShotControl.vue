<script setup lang="ts">
import { computed } from 'vue'
import { Camera, Unlink } from 'lucide-vue-next'
import { findCanvasBoard, allBoardItems } from '../../../shared/board'
import { cameraScales, cameraAngle } from '../../../shared/camera-stage'
import type { Layer } from '../../../shared/model'
import { state } from '../editor'
import AppSelect from './AppSelect.vue'

const props = defineProps<{ panel: Layer; boardId?: string; disabled: boolean }>()
const emit = defineEmits<{ patch: [value: Partial<Layer>] }>()
const shot = computed(() => props.panel.storyboardShot)
const cameras = computed(() => {
  const project = state.value?.project
  if (!project) return []
  return (findCanvasBoard(project, props.boardId)?.items ?? []).filter((c) => c.kind === 'camera')
})
const current = computed(() => {
  if (!state.value || !shot.value) return
  const item = allBoardItems(state.value.project).find((c) => c.id === shot.value?.cameraId)
  return item?.kind === 'camera' ? item : undefined
})
const choices = computed(() => {
  const entries = cameras.value.map((c, i) => ({
    value: c.id,
    label:
      (c.title || '镜头 ' + (i + 1)) +
      ' · ' +
      (c.lens.backgroundOnly ? '空镜' : cameraScales[c.lens.scale]) +
      ' · ' +
      cameraAngle(c.lens.pitch),
  }))
  if (current.value && !entries.some((c) => c.value === current.value?.id))
    entries.unshift({ value: current.value.id, label: current.value.title || '其他画布的镜头' })
  if (!shot.value) entries.unshift({ value: '', label: '选择 3D 镜头' })
  return entries
})
function select(id: string) {
  if (id && id !== shot.value?.cameraId)
    emit('patch', { storyboardShot: { cameraId: id, subjectsOnly: shot.value?.subjectsOnly } })
}
function figures() {
  const link = shot.value
  if (link) emit('patch', { storyboardShot: { ...link, subjectsOnly: !link.subjectsOnly } })
}
</script>
<template>
  <fieldset
    class="shot-options"
    :disabled="disabled"
  >
    <strong><Camera :size="14" /> 分镜镜头</strong>
    <small v-if="!current && !cameras.length">在画布新建 3D 镜头，从输出端拖到本格。</small>
    <AppSelect
      v-else
      :model-value="shot?.cameraId ?? ''"
      :options="choices"
      :disabled="disabled"
      @update:model-value="select"
    />
    <template v-if="current">
      <label v-if="!current.lens.backgroundOnly">
        <input
          type="checkbox"
          :checked="!!shot?.subjectsOnly"
          @change="figures"
        />只显示人物，背景透明
      </label>
      <small v-else>建筑空镜保留场景。</small>
      <button
        type="button"
        @click="emit('patch', { storyboardShot: null })"
      >
        <Unlink :size="13" /> 断开镜头
      </button>
    </template>
    <small v-if="!panel.strokeWidth || panel.stroke === 'none'"
      >虚线只在编辑时显示。画面仍沿格形裁切。</small
    >
  </fieldset>
</template>
<style scoped>
.shot-options {
  display: grid;
  gap: 6px;
  padding: 10px;
  border: 1px solid var(--border, #80889055);
  border-radius: 8px;
  min-width: 0;
}

.shot-options strong {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.shot-options small {
  opacity: 0.8;
  line-height: 1.5;
}
</style>
