<script setup lang="ts">
import type { Layer } from '../../../shared/model'

const props = defineProps<{ layer: Layer }>()
const emit = defineEmits<{ patch: [value: Partial<Layer>] }>()
const inks = [
  { label: '黑字', edge: '白边', stroke: '#171717', border: '#ffffff' },
  { label: '白字', edge: '黑边', stroke: '#ffffff', border: '#171717' },
]
function current({ stroke, border }: (typeof inks)[number]) {
  const { layer } = props
  return (
    layer.stroke.toLowerCase() === stroke &&
    (!layer.soundCurve || layer.soundCurve.border.toLowerCase() === border)
  )
}
function choose(ink: (typeof inks)[number]) {
  if (current(ink)) return
  const { soundCurve } = props.layer
  emit(
    'patch',
    soundCurve
      ? { stroke: ink.stroke, soundCurve: { ...soundCurve, border: ink.border } }
      : { stroke: ink.stroke },
  )
}
</script>
<template>
  <div
    class="segmented ink-options"
    role="group"
    :aria-label="layer.soundCurve ? '拟声字墨色' : '文字墨色'"
  >
    <button
      v-for="ink in inks"
      :key="ink.stroke"
      type="button"
      :aria-pressed="current(ink)"
      @click="choose(ink)"
    >
      {{ ink.label
      }}{{
        (layer.soundCurve ? layer.soundCurve.outline : layer.balloonStyle === 'borderless')
          ? ink.edge
          : ''
      }}
    </button>
  </div>
</template>
<style scoped lang="less">
.ink-options {
  grid-column: 1 / -1;
}
</style>
