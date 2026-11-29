<script setup lang="ts">
import { defaultMotion, motionPath } from '../../../shared/motion-lines'
import { computed, useId } from 'vue'
import type { Layer } from '../../../shared/model'
import { panelPoints } from '../../../shared/panel-geometry'
import SoundVisual from './SoundVisual.vue'
import SceneBackdrop from './SceneBackdrop.vue'
import BalloonVisual from './BalloonVisual.vue'
import ImageArtwork from './ImageArtwork.vue'
const props = defineProps<{ layer: Layer }>()
const toneId = 'tone-' + useId()
const rays = computed(() => {
  const l = props.layer
  if (l.kind !== 'effect' || l.effect !== 'focus') return []
  const [cx, cy] = l.focusCenter ?? [0.5, 0.5]
  return Array.from({ length: 50 }, (_, i) => {
    const angle = ((i + 1) * Math.PI) / 25
    const x = 0.5 + Math.cos(angle) / 2
    const y = 0.5 + Math.sin(angle) / 2
    const dx = x - cx
    const dy = y - cy
    const t = Math.min(1, (l.focusRadius ?? 0.22) / Math.max(1e-9, Math.hypot(dx, dy)))
    return {
      x1: (cx + t * dx) * l.width,
      y1: (cy + t * dy) * l.height,
      x2: x * l.width,
      y2: y * l.height,
    }
  })
})
const padding = computed(() =>
  props.layer.kind === 'balloon' ? 14 : Math.min(12, props.layer.fontSize * 0.25),
)
const lines = computed(() => {
  const count = Math.max(
    1,
    Math.floor((props.layer.width - padding.value * 2) / props.layer.fontSize),
  )
  return props.layer.text.split('\n').flatMap((paragraph) => {
    const characters = Array.from(paragraph)
    const result: string[] = []
    for (let index = 0; index < characters.length; index += count) {
      result.push(characters.slice(index, index + count).join(''))
    }
    return result.length ? result : ['']
  })
})
const strokePoints = computed(() => props.layer.points.map((point) => point.join(',')).join(' '))
</script>

<template>
  <g
    :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
    :opacity="layer.opacity"
  >
    <SceneBackdrop
      v-if="layer.kind === 'panel' && layer.sceneCamera"
      :panel="layer"
    />
    <polygon
      v-else-if="layer.kind === 'panel'"
      :points="panelPoints(layer)"
      :fill="layer.fill"
      :stroke="layer.stroke"
      :stroke-width="layer.strokeWidth"
    />
    <ImageArtwork
      v-else-if="layer.kind === 'image' && layer.assetId"
      :layer="layer"
    />
    <BalloonVisual
      v-else-if="layer.kind === 'balloon' && layer.balloonStyle"
      :layer="layer"
    />
    <template v-else-if="layer.kind === 'balloon'">
      <path
        :d="`M ${layer.width * 0.5} ${layer.height * 0.82} L ${layer.width * 0.64 + layer.tail} ${layer.height + Math.abs(layer.tail)} L ${layer.width * 0.7} ${layer.height * 0.8}`"
        :fill="layer.fill"
        :stroke="layer.stroke"
        :stroke-width="layer.strokeWidth"
      />
      <ellipse
        :cx="layer.width / 2"
        :cy="layer.height / 2"
        :rx="layer.width / 2"
        :ry="layer.height / 2"
        :fill="layer.fill"
        :stroke="layer.stroke"
        :stroke-width="layer.strokeWidth"
      />
    </template>
    <polyline
      v-else-if="layer.kind === 'stroke'"
      :points="strokePoints"
      fill="none"
      :stroke="layer.stroke"
      :stroke-width="layer.strokeWidth"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <template v-else-if="layer.kind === 'effect'">
      <defs
        ><pattern
          :id="toneId"
          :width="layer.toneSpacing ?? 10"
          :height="layer.toneSpacing ?? 10"
          patternUnits="userSpaceOnUse"
          ><circle
            :cx="(layer.toneSpacing ?? 10) * 0.3"
            :cy="(layer.toneSpacing ?? 10) * 0.3"
            :r="layer.toneRadius ?? 2"
            :fill="layer.fill" /></pattern
      ></defs>
      <rect
        v-if="layer.effect === 'tone'"
        :width="layer.width"
        :height="layer.height"
        :fill="`url(#${toneId})`"
      />
      <svg
        v-else-if="layer.effect === 'action'"
        :width="layer.width"
        :height="layer.height"
        overflow="hidden"
      >
        <path
          :d="
            motionPath(
              layer.motion ?? defaultMotion(),
              layer.width,
              layer.height,
              layer.strokeWidth,
            )
          "
          :fill="layer.fill"
        />
      </svg>
      <g
        v-else-if="layer.effect === 'speed'"
        :stroke="layer.fill"
        :stroke-width="layer.strokeWidth"
      >
        <line
          v-for="index in 25"
          :key="index"
          :x1="(index % 4) * 15"
          :y1="(index * layer.height) / 26"
          :x2="layer.width"
          :y2="(index * layer.height) / 26"
        />
      </g>
      <g
        v-else
        :stroke="layer.fill"
        :stroke-width="layer.strokeWidth"
      >
        <line
          v-for="(ray, i) in rays"
          :key="i"
          v-bind="ray"
        />
      </g>
    </template>
    <SoundVisual
      v-if="layer.kind === 'text' && layer.soundCurve"
      :layer="layer"
      :curve="layer.soundCurve"
    />
    <template
      v-else-if="layer.kind === 'text' || (layer.kind === 'balloon' && !layer.balloonStyle)"
    >
      <text
        v-if="layer.vertical"
        :x="layer.width - layer.fontSize"
        y="20"
        :font-size="layer.fontSize"
        :fill="layer.stroke"
        writing-mode="vertical-rl"
        font-family="Microsoft YaHei, sans-serif"
        >{{ layer.text }}</text
      >
      <text
        v-else
        :font-size="layer.fontSize"
        :fill="layer.stroke"
        font-family="Microsoft YaHei, sans-serif"
        :text-anchor="layer.kind === 'balloon' ? 'middle' : 'start'"
      >
        <tspan
          v-for="(line, index) in lines"
          :key="index"
          :x="layer.kind === 'balloon' ? layer.width / 2 : padding"
          :y="
            layer.kind === 'balloon'
              ? (layer.height - lines.length * layer.fontSize * 1.4) / 2 +
                (index + 1) * layer.fontSize * 1.4
              : (index + 1) * layer.fontSize * 1.4
          "
          >{{ line }}</tspan
        >
      </text>
    </template>
  </g>
</template>
