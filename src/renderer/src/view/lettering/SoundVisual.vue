<template>
  <g
    class="view--sound-visual"
    :font-family="soundFont"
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
        class="vector-text"
        :fill="g.ink < 0 ? curve.border : layer.stroke"
        :stroke="curve.border"
        :stroke-width="Math.max(0, curve.outline * 2 + g.ink)"
        >{{ g.char }}</text
      >
      <text
        v-if="g.ink > 0"
        class="vector-text"
        :stroke="layer.stroke"
        :stroke-width="g.ink"
        >{{ g.char }}</text
      >
      <template v-else-if="g.ink < 0">
        // 直接收缩字形。用白色笔画覆盖边缘会在网点上留下光晕，即使描边已设为零。
        <mask
          :id="maskPrefix + i"
          maskUnits="userSpaceOnUse"
          :x="-g.size"
          :y="-g.size"
          :width="2 * g.size"
          :height="2 * g.size"
        >
          <text
            class="vector-text"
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

<script lang="ts" setup>
/** 沿指定路径绘制拟声文字与装饰效果，应用逐字变形和描边。 */
import { computed, useId } from 'vue'

import { fontFamily, fontWeight } from '@/shared/lettering/manga-fonts'
import { soundGlyphs, soundMatrix, type SoundCurve } from '@/shared/lettering/sound-lettering'
import type { Layer } from '@/shared/model'

const props = defineProps<{ layer: Layer; curve: SoundCurve }>()
const maskPrefix = 'sound-' + useId() + '-'
const glyphs = computed(() =>
  soundGlyphs(props.layer, props.curve).map((g) => ({
    ...g,
    transform: 'matrix(' + soundMatrix(g, props.curve).join(' ') + ')',
    ink: g.size * (props.curve.ink ?? 0),
  })),
)

const soundFont = computed(() => {
  if (props.layer.fontFamily) return fontFamily(props.layer.fontFamily)
  return props.curve.face === 'song' ? 'SimSun, serif' : 'Microsoft YaHei, sans-serif'
})
</script>
