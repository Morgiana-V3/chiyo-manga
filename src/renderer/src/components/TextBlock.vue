<script setup lang="ts">
import { computed } from 'vue'
import type { Layer } from '../../../shared/model'
import { fontFamily, fontWeight } from '../../../shared/manga-fonts'
import { layoutBalloonText } from '../balloon-text'
const props = defineProps<{ layer: Layer; width?: number; height?: number; text?: string }>()
const block = computed(() => layoutBalloonText(props.layer, props.width, props.height, props.text))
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
      return { ...unit, x, y: center, extent }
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
  >
    <template v-if="layer.vertical">
      <g
        v-for="(line, i) in columns"
        :key="i"
      >
        <text
          v-for="(u, j) in line"
          :key="j"
          :transform="`translate(${u.x} ${u.y})${u.kind === 'pair' ? ' rotate(90)' : ''}`"
          text-anchor="middle"
          dominant-baseline="central"
          :textLength="
            u.kind === 'combined' ? block.size : u.kind === 'pair' ? u.extent : undefined
          "
          lengthAdjust="spacingAndGlyphs"
          xml:space="preserve"
          >{{ u.display }}</text
        >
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
