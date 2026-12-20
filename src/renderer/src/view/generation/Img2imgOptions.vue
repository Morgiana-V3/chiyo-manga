<template>
  <div class="view--img2img-options base-options">
    <label
      v-for="field in fields"
      :key="field.key"
      class="field-label"
      >{{ field.label }}
      <input
        v-model.number="draft[field.key]"
        class="field-input"
        type="range"
        :min="field.min"
        max="0.99"
        step="0.01"
        :aria-label="field.label"
        @change="emit('change', { [field.key]: draft[field.key] })"
      />
      <output class="result-text">{{ draft[field.key].toFixed(2) }}</output>
    </label>
  </div>
</template>

<script lang="ts" setup>
/** 选择图生图底图及处理参数，显示实际参与生成的参考范围。 */
import { reactive, watch } from 'vue'

import type { NaiV5Recipe } from '@/shared/board/element'

type Base = NonNullable<NaiV5Recipe['img2img']>
const props = defineProps<{ base: Base }>()
const draft = reactive({ strength: props.base.strength, noise: props.base.noise })
watch(
  () => [props.base.strength, props.base.noise],
  () => {
    draft.strength = props.base.strength
    draft.noise = props.base.noise
  },
)

const emit = defineEmits<{ change: [patch: Partial<Base>] }>()
const fields = [
  { key: 'strength', label: '修改强度', min: 0.01 },
  { key: 'noise', label: '额外噪声', min: 0 },
] as const
</script>

<style lang="less" scoped>
:where(.view--img2img-options) {
  &.base-options .field-label {
    display: grid;
    align-items: center;
    gap: 10px;
    grid-template-columns: auto minmax(40px, 1fr) 4ch;
  }

  &.base-options .result-text {
    font-variant-numeric: tabular-nums;
  }
}
</style>
