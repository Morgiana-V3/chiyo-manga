<template>
  <div class="view--stage-fields stage-fields">
    <div class="picker">
      <Dropdown
        :model-value="stage?.modelId ?? ''"
        :options="choices"
        aria-label="场景模型"
        @update:model-value="choose"
      />
      <button
        v-if="stage"
        class="icon-button control-btn"
        aria-label="重置场景变换"
        title="重置场景变换"
        @click="choose(stage.modelId)"
      >
        <RotateCcw :size="14" />
      </button>
    </div>
    <div
      v-if="stage"
      class="coordinates"
    >
      <label
        v-for="entry in fields"
        :key="entry.key"
        class="field-label"
        >{{ entry.label }}
        <input
          class="field-input"
          type="number"
          :aria-label="entry.label"
          :value="stage[entry.key]"
          :step="entry.step"
          :min="stagePlacementSchema.shape[entry.key].minValue ?? undefined"
          :max="stagePlacementSchema.shape[entry.key].maxValue ?? undefined"
          @change="set(entry.key, $event)"
        />
      </label>
    </div>
    <p
      v-if="stage"
      class="desc-text"
    >
      绿色是离地 0.6 米处的取景范围，虚线圆表示相机在场外。改变场地边长会改变人物间距。
    </p>
    <p
      v-else
      class="desc-text"
    >
      在「素材 · 3D 场景」导入 GLB，当前工程的所有画布都能使用。
    </p>
  </div>
</template>

<script lang="ts" setup>
/** 编辑场景对象的空间位置、旋转和尺寸，按对象类型显示字段。 */
import { computed } from 'vue'
import { RotateCcw } from 'lucide-vue-next'

import { placeStage, stagePlacementSchema, type StagePlacement } from '@/shared/stage/stage-model'
import { state } from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{ stage?: StagePlacement }>()
const emit = defineEmits<{ change: [stage?: StagePlacement] }>()
const models = computed(() => state.value?.project.stageModels ?? [])
const choices = computed(() => [
  { value: '', label: '无场景' },
  ...models.value.map((m) => ({ value: m.id, label: m.name })),
])
const fields = [
  { key: 'x', label: '左右 (m)', step: 0.1 },
  { key: 'z', label: '前后 (m)', step: 0.1 },
  { key: 'y', label: '升降 (m)', step: 0.1 },
  { key: 'yaw', label: '旋转 (°)', step: 5 },
  { key: 'scale', label: '模型倍率', step: 0.1 },
  { key: 'span', label: '场地边长 (m)', step: 1 },
] as const
const choose = (id: string) => {
  const model = models.value.find((m) => m.id === id)
  emit('change', model ? placeStage(model) : undefined)
}
const set = (key: (typeof fields)[number]['key'], event: Event) => {
  if (!props.stage) return
  const input = event.target as HTMLInputElement
  const field = stagePlacementSchema.shape[key]
  const value = input.valueAsNumber
  const n = Number.isFinite(value)
    ? Math.max(field.minValue!, Math.min(field.maxValue!, value))
    : props.stage[key]
  input.value = String(n)
  emit('change', { ...props.stage, [key]: n })
}
</script>

<style lang="less" scoped>
:where(.view--stage-fields) {
  &.stage-fields {
    display: grid;
    gap: 9px;
  }

  .picker {
    display: grid;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .coordinates {
    display: grid;
    gap: 7px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .field-label,
  .desc-text {
    margin: 0;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.6;
  }

  .field-input {
    width: 100%;
    min-width: 0;
    height: 28px;
    padding: 3px 7px;
    font-variant-numeric: tabular-nums;
  }
}
</style>
