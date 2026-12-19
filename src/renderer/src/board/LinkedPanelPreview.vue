<script setup lang="ts">
import { computed, onBeforeUnmount, provide, ref, shallowReactive, useId, watch } from 'vue'
import type { CameraScene } from '../../../shared/camera-stage'
import type { Layer, Page } from '../../../shared/model'
import { panelBounds } from '../../../shared/panel-order'
import AppSelect from '../components/AppSelect.vue'
import PanelClips from '../components/PanelClips.vue'
import LayerVisual from '../components/LayerVisual.vue'
import StoryboardPanel from '../components/StoryboardPanel.vue'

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
// Reuse the page's exact artwork passes and mask, but keep a local lens
// draft. Throttle the second projection while orbiting a large imported set.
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
</script>

<template>
  <section
    class="linked-panel"
    aria-label="分镜画格取景预览"
  >
    <AppSelect
      v-if="choices.length > 1"
      :model-value="choice.value"
      :options="choices"
      :title="choice.label"
      aria-label="选择关联画格"
      @update:model-value="selected = $event"
    />
    <strong
      v-else
      :title="choice.label"
      >{{ choice.label }}</strong
    >
    <svg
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
    <span>
      {{ panel.stroke === 'none' || !panel.strokeWidth ? '无框' : '有框' }}
      ·
      {{
        scene.lens.backgroundOnly
          ? '空镜'
          : panel.storyboardShot?.subjectsOnly
            ? '仅人物'
            : '完整场景'
      }}
    </span>
  </section>
</template>

<style scoped lang="less">
.linked-panel {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 6px;
  min-height: 0;
  min-width: 0;
  padding: 8px;
  background: #1a1b21;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-size: 12px;
}

strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

svg {
  width: 100%;
  height: 100%;
  min-height: 0;
  min-width: 0;
  pointer-events: none;
}

span {
  color: var(--text-muted);
  text-align: center;
}
</style>
