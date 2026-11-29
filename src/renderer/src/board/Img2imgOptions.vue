<script setup lang="ts">
import { reactive, watch } from 'vue'
import type { NaiV5Recipe } from '../../../shared/board'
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
<template>
  <div class="base-options">
    <label
      v-for="field in fields"
      :key="field.key"
      >{{ field.label }}
      <input
        v-model.number="draft[field.key]"
        type="range"
        :min="field.min"
        max="0.99"
        step="0.01"
        :aria-label="field.label"
        @change="emit('change', { [field.key]: draft[field.key] })"
      />
      <output>{{ draft[field.key].toFixed(2) }}</output>
    </label>
  </div>
</template>
<style scoped lang="less">
.base-options label {
  display: grid;
  grid-template-columns: auto minmax(40px, 1fr) 4ch;
  align-items: center;
  gap: 10px;
}

.base-options output {
  font-variant-numeric: tabular-nums;
}
</style>
