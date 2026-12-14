<script setup lang="ts">
import { computed, onUnmounted, shallowRef, useId, watch } from 'vue'
import type { Asset, Layer, Page } from '../../../shared/model'
import { adjacentLettering, readerCrop, readerOutlines } from '../reader-frames'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{
  page: Page
  frame: Layer
  assets: Asset[]
  fitWidth: boolean
  artOnly?: boolean
  area?: ReturnType<typeof readerCrop>
  includeDrafts?: boolean
}>()
const focusedPage = computed(() => {
  const { page, frame } = props
  if (props.area || props.includeDrafts || frame.kind !== 'panel') return page
  const layers = page.layers.filter((l) => !adjacentLettering(frame, l))
  return layers.length === page.layers.length ? page : { ...page, layers }
})
const target = computed(() => props.area ?? readerCrop(props.page, props.frame))
const box = shallowRef(target.value)
const maskId = 'reader-window-' + useId()
const windowPaths = computed(() =>
  props.area || props.includeDrafts || props.frame.kind !== 'panel'
    ? []
    : readerOutlines(props.page, props.frame, props.artOnly).map(({ points, stroke }) => ({
        stroke,
        points: points.map((p) => p.join(',')).join(' '),
      })),
)
let motion = 0
watch(target, (next) => {
  cancelAnimationFrame(motion)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || props.fitWidth) {
    box.value = next
    return
  }
  const start = performance.now()
  const before = box.value
  const tick = (now: number) => {
    const progress = Math.min(1, Math.max(0, (now - start) / 190))
    const ease = 1 - (1 - progress) ** 3
    function interpolate(a: number, b: number) {
      return a + ease * (b - a)
    }
    box.value = {
      x: interpolate(before.x, next.x),
      y: interpolate(before.y, next.y),
      width: interpolate(before.width, next.width),
      height: interpolate(before.height, next.height),
    }
    if (progress < 1) motion = requestAnimationFrame(tick)
  }
  motion = requestAnimationFrame(tick)
})
onUnmounted(() => cancelAnimationFrame(motion))
</script>

<template>
  <svg
    class="reader-frame"
    :aria-label="(area ? '取景预览 · ' : '正在试读 · ') + frame.name"
    :viewBox="[box.x, box.y, box.width, box.height].join(' ')"
    :style="{ height: fitWidth ? 'max(100%, ' + (100 * box.height) / box.width + 'cqw)' : '100%' }"
  >
    <svg
      :x="box.x"
      :y="box.y"
      :width="box.width"
      :height="box.height"
      overflow="hidden"
    >
      <svg
        :x="-box.x"
        :y="-box.y"
        :width="page.width"
        :height="page.height"
      >
        <template v-if="windowPaths.length">
          <defs>
            <mask
              :id="maskId"
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              :width="page.width"
              :height="page.height"
            >
              <polygon
                v-for="(item, key) in windowPaths"
                :key="key"
                :points="item.points"
                fill="white"
                stroke="white"
                :stroke-width="item.stroke"
                stroke-linejoin="round"
              />
            </mask>
          </defs>
          <rect
            :width="page.width"
            :height="page.height"
            fill="white"
          />
        </template>
        <g :mask="windowPaths.length ? 'url(#' + maskId + ')' : undefined">
          <ManuscriptThumbnail
            :page="focusedPage"
            :assets="assets"
            :include-drafts="includeDrafts"
            eager
          />
        </g>
      </svg>
    </svg>
  </svg>
</template>

<style scoped lang="less">
.reader-frame {
  display: block;
  width: 100%;
  overflow: hidden;
  user-select: none;
  cursor: zoom-out;
}
</style>
