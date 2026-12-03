<script setup lang="ts">
import { computed } from 'vue'
import type { Layer } from '../../../shared/model'
import { fontFamily, fontWeight } from '../../../shared/manga-fonts'
import { layoutBalloonText } from '../balloon-text'
const props = defineProps<{ layer: Layer; width?: number; height?: number; text?: string }>()
const block = computed(() => layoutBalloonText(props.layer, props.width, props.height, props.text))
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const columns = computed(() =>
  block.value.lines.map((line, i) => {
    const b = block.value
    const x =
      props.layer.kind === 'balloon'
        ? b.width / 2 + ((b.lines.length - 1) / 2 - i) * b.lineHeight
        : b.width - b.left - b.size / 2 - i * b.lineHeight
    let y = b.top
    return line.map((unit) => {
      const extent = b.advance * unit.cells
      const center = y + extent / 2
      y += extent
      const ruby = [...graphemes.segment(unit.reading ?? '')].map(({ segment }) => segment)
      const base =
        unit.kind === 'ruby'
          ? [...graphemes.segment(unit.display)].map(({ segment }) => segment)
          : []
      let textLength: number | undefined
      if (unit.kind === 'combined') {
        textLength = b.size
      } else if (unit.kind === 'pair') {
        textLength = extent
      }
      return { ...unit, x, y: center, textLength, ruby, base }
    })
  }),
)
</script>
<template>
  <g
    :data-text-overflow="block.overflow || undefined"
    :font-family="fontFamily(layer.fontFamily)"
    :font-weight="fontWeight(layer)"
    :font-size="block.size"
    :fill="layer.stroke"
    :stroke="layer.balloonStyle === 'borderless' ? 'white' : undefined"
    :stroke-width="layer.balloonStyle === 'borderless' ? Math.max(2, block.size * 0.14) : undefined"
    stroke-linejoin="round"
    paint-order="stroke fill"
  >
    <template v-if="layer.vertical">
      <g
        v-for="(line, i) in columns"
        :key="i"
      >
        <template
          v-for="(u, j) in line"
          :key="j"
        >
          <g
            v-if="u.kind === 'ruby'"
            text-anchor="middle"
            dominant-baseline="central"
          >
            <text
              v-for="(character, index) in u.base"
              :key="index"
              :x="u.x"
              :y="u.y + (index - (u.base.length - 1) / 2) * block.advance"
              >{{ character }}</text
            >
            <text
              v-for="(character, index) in u.ruby"
              :key="index"
              :x="u.x + block.size * 0.73"
              :y="u.y + (index - (u.ruby.length - 1) / 2) * block.size * 0.44"
              :font-size="block.size * 0.44"
              >{{ character }}</text
            >
          </g>
          <text
            v-else
            :transform="`translate(${u.x} ${u.y})${u.rotate ? ' rotate(90)' : ''}`"
            text-anchor="middle"
            dominant-baseline="central"
            :textLength="u.textLength"
            lengthAdjust="spacingAndGlyphs"
            xml:space="preserve"
            >{{ u.display }}</text
          >
        </template>
      </g>
    </template>
    <text
      v-for="(line, i) in layer.vertical ? [] : block.lines"
      :key="i"
      :x="layer.kind === 'balloon' ? block.width / 2 : block.left"
      :y="
        (layer.kind === 'balloon'
          ? (block.height - block.lines.length * block.lineHeight) / 2
          : block.top) +
        (i + 0.8) * block.lineHeight
      "
      :text-anchor="layer.kind === 'balloon' ? 'middle' : 'start'"
      :letter-spacing="layer.letterSpacing ?? 0"
      xml:space="preserve"
      >{{ line.map((u) => u.text).join('') }}</text
    >
  </g>
</template>
