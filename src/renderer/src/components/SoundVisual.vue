<script setup lang="ts">
import { fontFamily, fontWeight } from '../../../shared/manga-fonts'
import { computed } from 'vue'
import { soundGlyphs, type SoundCurve } from '../../../shared/sound-lettering'
import type { Layer } from '../../../shared/model'
const props = defineProps<{ layer: Layer; curve: SoundCurve }>()
const glyphs = computed(() => soundGlyphs(props.layer, props.curve))
</script>
<template>
  <g
    :font-family="
      layer.fontFamily
        ? fontFamily(layer.fontFamily)
        : curve.face === 'song'
          ? 'SimSun, serif'
          : 'Microsoft YaHei, sans-serif'
    "
    :font-weight="layer.fontWeight || layer.fontFamily ? fontWeight(layer) : 700"
    text-anchor="middle"
    dominant-baseline="central"
    :fill="layer.stroke"
    :stroke="curve.border"
    :stroke-width="curve.outline * 2"
    stroke-linejoin="round"
    paint-order="stroke fill"
  >
    <text
      v-for="(g, i) in glyphs"
      :key="i"
      :transform="`translate(${g.x} ${g.y}) rotate(${g.angle})`"
      :font-size="g.size"
      :opacity="g.opacity"
      >{{ g.char }}</text
    >
  </g>
</template>
