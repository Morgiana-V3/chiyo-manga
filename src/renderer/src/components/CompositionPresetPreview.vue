<script setup lang="ts">
import { computed } from 'vue'
import LayerVisual from './LayerVisual.vue'
import { presetPreview, type Preset } from '../board/composition-create'
const props = defineProps<{ preset: Preset }>()
const layers = computed(() => presetPreview(props.preset))
</script>
<template>
  <svg
    :viewBox="
      preset.kind === 'template'
        ? '0 0 120 160'
        : preset.kind === 'sound'
          ? '-4 -4 244 123'
          : '-12 -8 144 104'
    "
    :class="preset.kind"
    aria-hidden="true"
  >
    <LayerVisual
      v-for="layer in layers"
      :key="layer.id"
      :layer="layer"
    />
  </svg>
</template>
<style scoped lang="less">
svg {
  display: block;
  width: 100%;
  height: 50px;
}

.effect {
  background: #d9d5d6;
  border-radius: 3px;
}

.sound {
  background: #faf9f6;
  border-radius: 4px;
  height: 39px;
}
</style>
