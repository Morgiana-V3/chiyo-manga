<script setup lang="ts">
import { defaultMotion, motionPath } from '../../../shared/motion-lines'
import { computed, useId } from 'vue'
import type { Layer } from '../../../shared/model'
import { panelPoints } from '../../../shared/panel-geometry'
import TextBlock from './TextBlock.vue'
import SoundVisual from './SoundVisual.vue'
import SceneBackdrop from './SceneBackdrop.vue'
import BalloonVisual from './BalloonVisual.vue'
import ImageArtwork from './ImageArtwork.vue'
const props = defineProps<{ layer: Layer; pass?: import('../../../shared/layers').ArtworkPass }>()
const toneId = 'tone-' + useId()
const toneMaskId = toneId + '-mask'
const tone = computed(() => {
  const layer = props.layer
  const spacing = layer.toneSpacing ?? 10
  if (layer.toneDensity != null) {
    return {
      spacing,
      radius: spacing * Math.sqrt(layer.toneDensity / Math.PI),
      center: spacing / 2,
    }
  }
  return { spacing, radius: layer.toneRadius ?? 2, center: spacing * 0.3 }
})
const toneMaskPath = computed(() => {
  const { toneMask, width, height } = props.layer
  if (!toneMask) {
    return ''
  }
  const outside = toneMask.inverted ? 'M0 0H' + width + 'V' + height + 'H0Z ' : ''
  return (
    outside + 'M' + toneMask.points.map(([x, y]) => x * width + ' ' + y * height).join('L') + 'Z'
  )
})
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
const strokePoints = computed(() => props.layer.points.map((point) => point.join(',')).join(' '))
</script>

<template>
  <g
    :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
    :opacity="layer.opacity"
  >
    <SceneBackdrop
      v-if="layer.kind === 'panel' && layer.sceneCamera && pass !== 'frame'"
      :panel="layer"
    />
    <polygon
      v-else-if="layer.kind === 'panel'"
      :points="panelPoints(layer)"
      :fill="pass === 'frame' ? 'none' : layer.fill"
      :stroke="pass === 'base' ? 'none' : layer.stroke"
      :stroke-width="layer.strokeWidth"
    />
    <ImageArtwork
      v-else-if="layer.kind === 'image' && layer.assetId"
      :layer="
        pass === 'foreground' && layer.breakoutMask?.matteAssetId
          ? { ...layer, assetId: layer.breakoutMask.matteAssetId, screenPhoto: null }
          : layer
      "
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
      <defs v-if="layer.effect === 'tone'">
        <pattern
          :id="toneId"
          :width="tone.spacing"
          :height="tone.spacing"
          patternUnits="userSpaceOnUse"
          :patternTransform="layer.toneAngle ? 'rotate(' + layer.toneAngle + ')' : undefined"
        >
          <circle
            :cx="tone.center"
            :cy="tone.center"
            :r="tone.radius"
            :fill="layer.fill"
          />
        </pattern>
        <clipPath
          v-if="toneMaskPath"
          :id="toneMaskId"
        >
          <path
            :d="toneMaskPath"
            clip-rule="evenodd"
          />
        </clipPath>
      </defs>
      <rect
        v-if="layer.effect === 'tone'"
        :width="layer.width"
        :height="layer.height"
        :fill="'url(#' + toneId + ')'"
        :clip-path="toneMaskPath ? 'url(#' + toneMaskId + ')' : undefined"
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
    <TextBlock
      v-else-if="layer.kind === 'text' || (layer.kind === 'balloon' && !layer.balloonStyle)"
      :layer="layer"
    />
  </g>
</template>
