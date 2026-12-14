<script setup lang="ts">
import { computed } from 'vue'
import type { Asset, Layer, Page } from '../../../shared/model'
import { panelBounds } from '../../../shared/panel-order'
import { layerPaperPoint, panelVertices } from '../../../shared/panel-geometry'
import { frameAt } from '../reader-frames'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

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
function pick(event: MouseEvent) {
  if (event.button) return
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const hit = frameAt(
    props.page,
    props.panels,
    ((event.clientX - rect.left) / rect.width) * props.page.width,
    ((event.clientY - rect.top) / rect.height) * props.page.height,
  )
  if (hit) emit('choose', hit)
}
</script>
<template>
  <div class="panel-map">
    <div
      class="sheet"
      :style="{ '--ratio': page.width / page.height }"
      @click="pick"
    >
      <ManuscriptThumbnail
        :page="page"
        :assets="assets"
        eager
      />
      <svg
        class="outlines"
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
        v-for="m in markers"
        v-show="!numbersHidden"
        :key="m.panel.id"
        :style="m.style"
        :aria-label="
          m.number ? '第 ' + m.number + ' 格 · ' + m.panel.name : '标记顺序 · ' + m.panel.name
        "
        :aria-pressed="m.panel.id === active"
        :class="{ empty: !m.number }"
        @click.stop="emit('choose', m.panel)"
      >
        {{ m.number || '＋' }}
      </button>
      <slot />
    </div>
  </div>
</template>
<style scoped lang="less">
.panel-map {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  place-items: center;
  width: 100%;
  height: 100%;
  container-type: size;
  min-height: 0;
  min-width: 0;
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

button {
  position: absolute;
  transform: translate(-50%, -50%);
  min-width: 24px;
  height: 24px;
  padding: 0 5px;
  min-height: 0;
  border-radius: 100px;
  color: white;
  background: #24242a;
  border: 1px solid #fff9;
  box-shadow: 0 2px 5px #0004;
  font-weight: 600;
  font-variant-numeric: tabular-nums;

  &:hover {
    background: #434349;
  }
}

button.empty {
  opacity: 0.8;
}

button[aria-pressed='true'] {
  color: #17171b;
  background: white;
  border-color: #212126;
  box-shadow:
    0 0 0 2px #fffd,
    0 4px 10px #0006;
}
</style>
