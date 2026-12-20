<template>
  <div class="view--panel-map panel-map">
    <div
      class="sheet"
      :style="{ '--ratio': page.width / page.height }"
    >
      <ManuscriptThumbnail
        :page="page"
        :assets="assets"
        eager
      />
      <svg
        class="outlines vector-img"
        :viewBox="`0 0 ${page.width} ${page.height}`"
        aria-hidden="true"
      >
        <polygon
          v-for="m in markers"
          :key="m.panel.id"
          :points="m.points"
          :fill="m.panel.id === active || preview ? 'transparent' : '#10101466'"
        />
      </svg>
      <button
        v-if="markers.length"
        type="button"
        class="sheet-target control-btn"
        tabindex="-1"
        aria-label="按画格位置选择"
        @click="pick"
      />
      <button
        v-for="m in markers"
        v-show="!numbersHidden"
        :key="m.panel.id"
        class="marker control-btn"
        type="button"
        :style="m.style"
        :aria-label="
          m.number ? '第 ' + m.number + ' 格 · ' + m.panel.name : '标记顺序 · ' + m.panel.name
        "
        :aria-pressed="m.panel.id === active"
        :class="{ 'is-empty': !m.number }"
        @click.stop="emit('choose', m.panel)"
      >
        {{ m.number || '＋' }}
      </button>
      <slot />
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 绘制一页中的画格分布和读序，辅助选择、定位和核对相邻格。 */
import { computed } from 'vue'

import type { Asset, Layer, Page } from '@/shared/model'
import { panelBounds } from '@/shared/panel/panel-order'
import { layerPaperPoint, panelVertices } from '@/shared/panel/panel-geometry'
import { frameAt } from '@/shared/book/reader-frames'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'

const props = defineProps<{
  page: Page
  assets: Asset[]
  panels: Layer[]
  active?: string
  sequence?: string[]
  preview?: boolean
  numbersHidden?: boolean
}>()
const emit = defineEmits<{ choose: [layer: Layer] }>()
const markers = computed(() =>
  props.panels.map((panel, i) => {
    const { left, right, top, bottom } = panelBounds(panel)
    const number = props.sequence ? props.sequence.indexOf(panel.id) + 1 : i + 1
    const x = Math.max(0.04, Math.min(0.96, (left + right) / 2 / props.page.width))
    const y = Math.max(0.04, Math.min(0.96, (top + bottom) / 2 / props.page.height))
    const points = panelVertices(panel)
      .map(([px, py]) => layerPaperPoint(panel, [px * panel.width, py * panel.height]).join(','))
      .join(' ')
    return { panel, number, points, style: { left: x * 100 + '%', top: y * 100 + '%' } }
  }),
)
const pick = (event: MouseEvent) => {
  if (event.button) return
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const hit = frameAt({
    page: props.page,
    frames: props.panels,
    x: ((event.clientX - rect.left) / rect.width) * props.page.width,
    y: ((event.clientY - rect.top) / rect.height) * props.page.height,
  })
  if (hit) {
    emit('choose', hit)
  }
}
</script>

<style lang="less" scoped>
:where(.view--panel-map) {
  &.panel-map {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    place-items: center;
    container-type: size;
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
  }

  .sheet {
    position: relative;
    width: min(100%, calc(100cqh * var(--ratio)));
    aspect-ratio: var(--ratio);
    cursor: pointer;
    user-select: none;
  }

  .outlines {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .sheet-target {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    cursor: pointer;

    &:hover,
    &:active {
      background: transparent;
      transform: none;
    }
  }

  .marker {
    position: absolute;
    min-width: 24px;
    height: 24px;
    min-height: 0;
    padding: 0 5px;
    border: 1px solid #fff9;
    border-radius: 100px;
    background: #24242a;
    box-shadow: 0 2px 5px #0004;
    font-weight: 600;
    color: white;
    font-variant-numeric: tabular-nums;
    transform: translate(-50%, -50%);

    &:hover {
      background: #434349;
    }
  }

  .marker.is-empty {
    opacity: 0.8;
  }

  .marker[aria-pressed='true'] {
    border-color: #212126;
    background: white;
    box-shadow:
      0 0 0 2px #fffd,
      0 4px 10px #0006;
    color: #17171b;
  }
}
</style>
