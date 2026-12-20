<template>
  <div class="view--board-reference-options reference-options">
    <div
      class="segmented"
      role="group"
      aria-label="参考用途"
    >
      <button
        v-for="(label, role) in roleLabels"
        :key="role"
        class="control-btn"
        :aria-pressed="reference.role === role"
        @click="emit('change', { role })"
      >
        {{ label }}
      </button>
    </div>
    <label class="slider-field field-label"
      >强度<input
        v-model.number="strength"
        class="field-input"
        type="range"
        min="0.01"
        max="5"
        step="0.01"
        @change="emit('change', { strength })"
      /><output class="result-text">{{ strength.toFixed(2) }}</output></label
    >
    <label
      v-if="reference.role === 'character'"
      class="outfit-switch field-label"
      ><input
        class="field-input"
        type="checkbox"
        role="switch"
        :checked="reference.preferSameOutfit"
        @change="emit('change', { preferSameOutfit: ($event.target as HTMLInputElement).checked })"
      />保持同服装</label
    >
  </div>
</template>

<script lang="ts" setup>
/** 配置画布连线引用的方式和取景，展示来源图与实际送出的范围。 */
import { ref, watch } from 'vue'

import type { NaiV5Reference } from '@/shared/board/element'
import { roleLabels } from '@/renderer/src/service/agent'

const props = defineProps<{ reference: NaiV5Reference }>()
const emit = defineEmits<{ change: [patch: Partial<NaiV5Reference>] }>()
const strength = ref(props.reference.strength)
watch(
  () => props.reference.strength,
  (value) => {
    strength.value = value
  },
)
</script>

<style lang="less" scoped>
:where(.view--board-reference-options) {
  &.reference-options {
    display: grid;
    gap: 12px;
  }

  .segmented {
    justify-self: start;
  }

  .outfit-switch {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 7px;
    margin: 0;
  }
}
</style>
