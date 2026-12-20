<template>
  <g
    class="view--layer-visual"
    :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
    :opacity="layer.opacity"
  >
    <SceneBackdrop
      v-if="layer.kind === 'panel' && layer.sceneCamera && pass !== 'frame'"
      :panel="layer"
    />
    <polygon
      v-else-if="layer.kind === 'panel'"
      :points="panelPoints({ layer })"
      :fill="pass === 'frame' ? 'none' : layer.fill"
      :stroke="pass === 'base' ? 'none' : layer.stroke"
      :stroke-width="layer.strokeWidth"
    />
    <template v-else-if="layer.kind === 'image' && layer.assetId">
      <g
        v-if="shadow"
        fill="#111"
        pointer-events="none"
      >
        <ellipse
          v-bind="shadow"
          opacity="0.24"
        />
        <ellipse
          :cx="shadow.cx"
          :cy="shadow.cy"
          :rx="shadow.rx * 0.81"
          :ry="shadow.ry * 0.55"
          opacity="0.31"
        />
      </g>
      <ImageArtwork
        :layer="
          pass === 'foreground' && layer.breakoutMask?.matteAssetId
            ? { ...layer, assetId: layer.breakoutMask.matteAssetId, screenPhoto: null }
            : layer
        "
      />
    </template>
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
    <path
      v-else-if="layer.kind === 'stroke' && layer.inkPressure"
      :d="inkPath"
      :fill="layer.stroke"
      fill-rule="nonzero"
    />
    <circle
      v-else-if="layer.kind === 'stroke' && layer.points.length === 1"
      :cx="layer.points[0][0]"
      :cy="layer.points[0][1]"
      :r="layer.strokeWidth / 2"
      :fill="layer.stroke"
    />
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
          :width="tone.size"
          :height="tone.size"
          patternUnits="userSpaceOnUse"
          :patternTransform="layer.toneAngle ? 'rotate(' + layer.toneAngle + ')' : undefined"
        >
          <rect
            v-if="layer.pattern === 'lines'"
            :width="tone.size"
            :height="tone.lineWidth"
            :fill="layer.fill"
          />
          <g
            v-else-if="layer.pattern === 'sand'"
            :fill="layer.fill"
          >
            <circle
              v-for="(grain, index) in tone.grains"
              :key="index"
              :cx="grain.x"
              :cy="grain.y"
              :r="grain.r"
            />
          </g>
          <circle
            v-else
            :cx="tone.center"
            :cy="tone.center"
            :r="tone.radius"
            :fill="layer.fill"
          />
        </pattern>
        <template v-if="layer.gradient">
          <linearGradient
            :id="toneId + '-fade'"
            gradientUnits="userSpaceOnUse"
            :x1="fade.x1"
            :y1="fade.y1"
            :x2="fade.x2"
            :y2="fade.y2"
          >
            <stop
              offset="0"
              stop-color="white"
              :stop-opacity="fade.start"
            />
            <stop
              offset="1"
              stop-color="white"
              :stop-opacity="fade.end"
            />
          </linearGradient>
          <mask
            :id="toneId + '-gradient'"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            :width="layer.width"
            :height="layer.height"
          >
            <rect
              :width="layer.width"
              :height="layer.height"
              :fill="'url(#' + toneId + '-fade)'"
            />
          </mask>
        </template>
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
        :mask="layer.gradient ? 'url(#' + toneId + '-gradient)' : undefined"
        :clip-path="toneMaskPath ? 'url(#' + toneMaskId + ')' : undefined"
      />
      <svg
        v-else-if="layer.effect === 'action'"
        class="vector-img"
        :width="layer.width"
        :height="layer.height"
        overflow="hidden"
      >
        <path
          :d="
            motionPath({
              settings: layer.motion ?? defaultMotion(),
              width: layer.width,
              height: layer.height,
              weight: layer.strokeWidth,
            })
          "
          :fill="layer.fill"
        />
      </svg>
      <svg
        v-else
        class="vector-img"
        :width="layer.width"
        :height="layer.height"
        overflow="hidden"
      >
        <path
          :d="lines"
          :fill="layer.fill"
        />
      </svg>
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

<script lang="ts" setup>
/** 根据图层种类选择绘制方式，统一应用纸面坐标、旋转和显示参数。 */
import { computed, useId } from 'vue'

import {
  defaultMotion,
  motionPath,
  effectLinePath,
  toneTile,
  toneGradient,
} from '@/shared/layer/motion-lines'
import { pressurePath } from '@/shared/artwork/ink-path'
import { standingShadow } from '@/shared/asset/standing-figure'
import { state } from '@/renderer/src/service/editor'
import type { Layer } from '@/shared/model'
import { panelPoints } from '@/shared/panel/panel-geometry'
import TextBlock from '@/renderer/src/view/lettering/TextBlock.vue'
import SoundVisual from '@/renderer/src/view/lettering/SoundVisual.vue'
import SceneBackdrop from '@/renderer/src/view/camera/SceneBackdrop.vue'
import BalloonVisual from '@/renderer/src/view/lettering/BalloonVisual.vue'

import ImageArtwork from './ImageArtwork.vue'

const props = defineProps<{ layer: Layer; pass?: import('@/shared/layer/layers').ArtworkPass }>()
const shadow = computed(() =>
  props.layer.standing?.shadow
    ? standingShadow(
        props.layer,
        state.value?.project.assets.find((a) => a.id === props.layer.assetId),
      )
    : undefined,
)
const toneId = 'tone-' + useId()
const toneMaskId = toneId + '-mask'
const tone = computed(() => toneTile(props.layer))
const fade = computed(() => toneGradient(props.layer))
const lines = computed(() => effectLinePath(props.layer))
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
const strokePoints = computed(() => props.layer.points.map((point) => point.join(',')).join(' '))
const inkPath = computed(() => {
  const { points, strokeWidth, inkPressure } = props.layer
  return inkPressure ? pressurePath(points, strokeWidth, inkPressure) : undefined
})
</script>
