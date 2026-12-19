<script setup lang="ts">
import { computed } from 'vue'
import { state } from '../editor'
import { stageSection } from '../../../shared/stage-section'
import { resolvedModel, type StagePlacement } from '../../../shared/stage-model'
const props = defineProps<{ stage: StagePlacement }>()
const path = computed(() => {
  const stage = props.stage
  const model = state.value?.project.stageModels?.find((m) => m.id === stage.modelId)
  const lines = stageSection({ stage, [resolvedModel]: model })
  const point = ({ x, y }: { x: number; y: number }) =>
    Math.round(x * 328) + ' ' + Math.round(y * 328)
  return lines.map(([a, b]) => 'M' + point(a) + 'L' + point(b)).join('')
})
</script>
<template>
  <svg
    x="46"
    y="46"
    width="328"
    height="328"
    viewBox="0 0 328 328"
    overflow="hidden"
    pointer-events="none"
    aria-hidden="true"
  >
    <path
      :d="path"
      stroke="#b6c1d2"
      stroke-opacity=".7"
      stroke-width="2"
      stroke-linecap="round"
    />
  </svg>
</template>
