<script setup lang="ts">
import { fontFamily, fontWeight } from '../../../shared/manga-fonts'
import { computed, useId } from 'vue'
import { soundGlyphs, soundMatrix, type SoundCurve } from '../../../shared/sound-lettering'
import type { Layer } from '../../../shared/model'
const props = defineProps<{ layer: Layer; curve: SoundCurve }>()
const maskPrefix = 'sound-' + useId() + '-'
const glyphs = computed(() =>
  soundGlyphs(props.layer, props.curve).map((g) => ({
    ...g,
    transform: 'matrix(' + soundMatrix(g, props.curve).join(' ') + ')',
    ink: g.size * (props.curve.ink ?? 0),
  })),
)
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
    stroke-linejoin="round"
    paint-order="stroke fill"
  >
    <g
      v-for="(g, i) in glyphs"
      :key="i"
      :transform="g.transform"
      :font-size="g.size"
      :opacity="g.opacity"
    >
      <text
        v-if="g.ink >= 0 || curve.outline > 0"
        :fill="g.ink < 0 ? curve.border : layer.stroke"
        :stroke="curve.border"
        :stroke-width="Math.max(0, curve.outline * 2 + g.ink)"
        >{{ g.char }}</text
      >
      <text
        v-if="g.ink > 0"
        :stroke="layer.stroke"
        :stroke-width="g.ink"
        >{{ g.char }}</text
      >
      <template v-else-if="g.ink < 0">
        <!-- Erode the letter itself. Overpainting white strokes would leave
             a visible halo on screentones, even with outline set to zero. -->
        <mask
          :id="maskPrefix + i"
          maskUnits="userSpaceOnUse"
          :x="-g.size"
          :y="-g.size"
          :width="2 * g.size"
          :height="2 * g.size"
        >
          <text
            fill="white"
            stroke="black"
            :stroke-width="-g.ink"
            paint-order="fill stroke"
            >{{ g.char }}</text
          >
        </mask>
        <rect
          :x="-g.size"
          :y="-g.size"
          :width="2 * g.size"
          :height="2 * g.size"
          :mask="'url(#' + maskPrefix + i + ')'"
        />
      </template>
    </g>
  </g>
</template>
