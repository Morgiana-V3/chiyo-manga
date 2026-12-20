<template>
  <div
    class="view--lettering-ink segmented ink-options"
    role="group"
    :aria-label="layer.soundCurve ? '拟声字墨色' : '文字墨色'"
  >
    <button
      v-for="ink in inks"
      :key="ink.stroke"
      class="control-btn"
      type="button"
      :aria-pressed="current(ink)"
      @click="choose(ink)"
    >
      {{ ink.label }}{{ hasOutline ? ink.edge : '' }}
    </button>
  </div>
</template>

<script lang="ts" setup>
/** 把排好的文字、字形与描边绘入画稿，保持与排字预览一致的定位。 */
import { computed } from 'vue'

import type { Layer } from '@/shared/model'

const props = defineProps<{ layer: Layer }>()
const emit = defineEmits<{ patch: [value: Partial<Layer>] }>()
const inks = [
  { label: '黑字', edge: '白边', stroke: '#171717', border: '#ffffff' },
  { label: '白字', edge: '黑边', stroke: '#ffffff', border: '#171717' },
]
const current = ({ stroke, border }: (typeof inks)[number]) => {
  const { layer } = props
  return (
    layer.stroke.toLowerCase() === stroke &&
    (!layer.soundCurve || layer.soundCurve.border.toLowerCase() === border)
  )
}
const choose = (ink: (typeof inks)[number]) => {
  if (current(ink)) return
  const { soundCurve } = props.layer
  emit(
    'patch',
    soundCurve
      ? { stroke: ink.stroke, soundCurve: { ...soundCurve, border: ink.border } }
      : { stroke: ink.stroke },
  )
}

const hasOutline = computed(() => {
  const { layer } = props
  return layer.soundCurve ? layer.soundCurve.outline : layer.balloonStyle === 'borderless'
})
</script>

<style lang="less" scoped>
:where(.view--lettering-ink) {
  &.ink-options {
    grid-column: 1 / -1;
  }
}
</style>
