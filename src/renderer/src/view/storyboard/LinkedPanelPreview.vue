<template>
  <section
    class="view--linked-panel-preview linked-panel content-section"
    aria-label="分镜画格取景预览"
  >
    <Dropdown
      v-if="choices.length > 1"
      :model-value="choice.value"
      :options="choices"
      :title="choice.label"
      aria-label="选择关联画格"
      @update:model-value="selected = $event"
    />
    <strong
      v-else
      class="emphasis-text"
      :title="choice.label"
      >{{ choice.label }}</strong
    >
    <svg
      class="vector-img"
      :viewBox="viewBox"
      role="img"
      :aria-label="choice.label + ' 画格裁切'"
    >
      <PanelClips
        :panels="[panel]"
        :layers="[panel]"
        :prefix="prefix"
      />
      <defs>
        <clipPath :id="paperClip">
          <rect
            :width="choice.page.width"
            :height="choice.page.height"
          />
        </clipPath>
      </defs>
      <g :clip-path="'url(#' + paperClip + ')'">
        <rect
          :width="choice.page.width"
          :height="choice.page.height"
          :clip-path="'url(#' + prefix + panel.id + ')'"
          fill="white"
        />
        <StoryboardPanel
          :panel="panel"
          :clip-id="prefix + panel.id"
          view="preview"
        />
        <LayerVisual
          :layer="panel"
          pass="frame"
        />
      </g>
    </svg>
    <span class="item-text">
      {{ panel.stroke === 'none' || !panel.strokeWidth ? '无框' : '有框' }}
      ·
      {{ previewScope }}
    </span>
  </section>
</template>

<script lang="ts" setup>
/** 在关联画格中预览来源图层，按目标格的取景范围和形状裁切。 */
import { computed, onBeforeUnmount, provide, ref, shallowReactive, useId, watch } from 'vue'

import type { CameraScene } from '@/shared/camera/camera-stage'
import type { Layer, Page } from '@/shared/model'
import { panelBounds } from '@/shared/panel/panel-order'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import PanelClips from '@/renderer/src/view/composition/PanelClips.vue'
import LayerVisual from '@/renderer/src/view/layer/LayerVisual.vue'

import StoryboardPanel from './StoryboardPanel.vue'

const props = defineProps<{
  cameraId: string
  scene: CameraScene
  choices: { value: string; label: string; page: Page; panel: Layer }[]
}>()
const prefix = useId() + '-linked-'
const selected = ref('')
const choice = computed(
  () => props.choices.find((c) => c.value === selected.value) ?? props.choices[0],
)
const panel = computed(() => choice.value.panel)
const paperClip = prefix + 'paper'
const viewBox = computed(() => {
  const { left, top, right, bottom } = panelBounds(panel.value)
  const margin = Math.max(right - left, bottom - top) * 0.035 + panel.value.strokeWidth / 2
  return [left - margin, top - margin, right - left + margin * 2, bottom - top + margin * 2].join(
    ' ',
  )
})
// 沿用页面的绘制阶段和蒙版，机位改动留在本地草稿。旋转大型导入场景时限制第二次投影的频率。
const previews = shallowReactive(new Map([[props.cameraId, props.scene]]))
provide('storyboardPreviews', previews)
let timer: number | undefined
watch(
  () => props.scene,
  () => {
    if (timer !== undefined) return
    timer = window.setTimeout(() => {
      timer = undefined
      previews.set(props.cameraId, props.scene)
    }, 90)
  },
)
onBeforeUnmount(() => window.clearTimeout(timer))

const previewScope = computed(() => {
  if (props.scene?.lens.backgroundOnly) return '空镜'
  return panel.value.storyboardShot?.subjectsOnly ? '仅人物' : '完整场景'
})
</script>

<style lang="less" scoped>
:where(.view--linked-panel-preview) {
  &.linked-panel {
    display: grid;
    gap: 6px;
    grid-template-rows: auto minmax(0, 1fr) auto;
    min-width: 0;
    min-height: 0;
    padding: 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #1a1b21;
    font-size: 12px;
  }

  .emphasis-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  :where(.vector-img, .lucide) {
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
    pointer-events: none;
  }

  .item-text {
    color: var(--text-muted);
    text-align: center;
  }
}
</style>
