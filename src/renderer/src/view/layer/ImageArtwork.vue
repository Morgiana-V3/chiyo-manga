<template>
  <svg
    v-if="asset"
    class="view--image-artwork vector-img"
    :width="layer.width"
    :height="layer.height"
    :viewBox="`${view.x} ${view.y} ${view.width} ${view.height}`"
    preserveAspectRatio="xMidYMid slice"
    overflow="hidden"
  >
    <defs>
      <filter
        v-if="layer.inkDensity || layer.grayscale || layer.sample || detail"
        :id="maskId + '-ink'"
        color-interpolation-filters="sRGB"
      >
        <feComponentTransfer v-if="layer.sample">
          <feFuncR
            type="linear"
            :intercept="layer.sample.tone[0] / 255"
          />
          <feFuncG
            type="linear"
            :intercept="layer.sample.tone[1] / 255"
          />
          <feFuncB
            type="linear"
            :intercept="layer.sample.tone[2] / 255"
          />
        </feComponentTransfer>
        <feColorMatrix
          v-if="layer.grayscale"
          type="saturate"
          values="0"
        />
        <feComponentTransfer v-if="blackLevels">
          <feFuncR
            type="linear"
            v-bind="blackLevels"
          />
          <feFuncG
            type="linear"
            v-bind="blackLevels"
          />
          <feFuncB
            type="linear"
            v-bind="blackLevels"
          />
        </feComponentTransfer>
        <feComponentTransfer v-if="layer.inkDensity">
          <feFuncR
            type="linear"
            :slope="1 - layer.inkDensity"
          />
          <feFuncG
            type="linear"
            :slope="1 - layer.inkDensity"
          />
          <feFuncB
            type="linear"
            :slope="1 - layer.inkDensity"
          />
        </feComponentTransfer>
        <template v-if="detail">
          <feColorMatrix
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="original"
          />
          <feComponentTransfer result="adjusted">
            <feFuncR
              type="linear"
              :slope="detail.slope"
              :intercept="detail.intercept"
            />
            <feFuncG
              type="linear"
              :slope="detail.slope"
              :intercept="detail.intercept"
            />
            <feFuncB
              type="linear"
              :slope="detail.slope"
              :intercept="detail.intercept"
            />
          </feComponentTransfer>
          <feImage
            x="0"
            y="0"
            :width="asset.width"
            :height="asset.height"
            :href="detail.mask"
            result="area"
          />
          <feComposite
            in="adjusted"
            in2="area"
            operator="in"
            result="inside"
          />
          <feComposite
            in="original"
            in2="area"
            operator="out"
            result="outside"
          />
          <feComposite
            in="inside"
            in2="outside"
            operator="arithmetic"
            k2="1"
            k3="1"
          />
        </template>
      </filter>
      <clipPath
        v-if="layer.imageMask"
        :id="maskId"
        clipPathUnits="userSpaceOnUse"
      >
        <path
          :d="regionPath"
          clip-rule="evenodd"
        />
      </clipPath>
    </defs>
    <g
      v-if="layer.screenPhoto || lettering"
      :clip-path="layer.imageMask ? `url(#${maskId})` : undefined"
      :filter="
        layer.inkDensity || layer.grayscale || layer.sample || detail
          ? `url(#${maskId}-ink)`
          : undefined
      "
    >
      <g
        :transform="layer.sample ? `translate(${-layer.sample.dx} ${-layer.sample.dy})` : undefined"
      >
        <image
          :href="assetUrl(asset.id)"
          :width="asset.width"
          :height="asset.height"
        />
        <ScreenPicture
          v-if="layer.screenPhoto"
          :spec="layer.screenPhoto"
          :width="asset.width"
          :height="asset.height"
        />
        <ScreenPicture
          v-if="lettering"
          :spec="lettering"
          :width="asset.width"
          :height="asset.height"
        />
      </g>
    </g>
    <image
      v-else
      :x="layer.sample ? -layer.sample.dx : undefined"
      :y="layer.sample ? -layer.sample.dy : undefined"
      :href="assetUrl(asset.id)"
      :width="asset.width"
      :height="asset.height"
      :filter="
        layer.inkDensity || layer.grayscale || layer.sample || detail
          ? `url(#${maskId}-ink)`
          : undefined
      "
      :clip-path="layer.imageMask ? `url(#${maskId})` : undefined"
    />
  </svg>
</template>

<script lang="ts" setup>
/** 按素材取景、蒙版和图层变换绘制画稿图片。 */
import { computed, useId } from 'vue'

import { imageViewport } from '@/shared/artwork/regions'
import type { Layer } from '@/shared/model'
import { state, assetUrl } from '@/renderer/src/service/editor'
import { regionShape } from '@/renderer/src/service/artwork'

import ScreenPicture from './ScreenPicture.vue'

const props = defineProps<{ layer: Layer }>()
const asset = computed(() =>
  state.value?.project.assets.find((entry) => entry.id === props.layer.assetId),
)
const lettering = computed(() =>
  props.layer.surfaceText && props.layer.surfaceText.sourceHash === asset.value?.sha256
    ? props.layer.surfaceText
    : undefined,
)
const view = computed(() =>
  asset.value ? imageViewport(props.layer, asset.value) : { x: 0, y: 0, width: 1, height: 1 },
)
const blackLevels = computed(() => {
  const point = props.layer.grayscale && props.layer.inkBlackPoint
  return point ? { slope: 255 / (255 - point), intercept: -point / (255 - point) } : undefined
})
const maskId = `image-mask-${useId().replaceAll(':', '')}`
const points = (polygon: [number, number][]): string => {
  return polygon
    .map(([x, y]) => `${x * (asset.value?.width ?? 1)},${y * (asset.value?.height ?? 1)}`)
    .join(' ')
}
// SVG 蒙版只隐藏像素，整张图仍能收到点击。使用裁切路径让补丁外和孔洞内的指针事件回到原图。
const regionPath = computed(() => {
  const mask = props.layer.imageMask
  if (!mask) return ''
  return regionShape({ points: mask.points, holes: mask.holes, isInverted: mask.inverted })
    .flatMap((polygon) => polygon.map((ring) => 'M' + points(ring) + 'Z'))
    .join(' ')
})
const detail = computed(() => {
  const tone = props.layer.detailTone
  const a = asset.value
  if (!tone?.amount || !a) return
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${a.width}" height="${a.height}"><polygon points="${points(tone.points)}" fill="white"/></svg>`
  return {
    mask: 'data:image/svg+xml;base64,' + btoa(svg),
    slope: 1 - Math.abs(tone.amount) / 100,
    intercept: Math.max(0, tone.amount) / 100,
  }
})
</script>
