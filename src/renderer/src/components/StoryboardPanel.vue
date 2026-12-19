<script setup lang="ts">
import { computed, inject, type ComputedRef } from 'vue'
import { allBoardItems, cameraScene } from '../../../shared/board'
import { panelPoints, visibleLocalBounds } from '../../../shared/panel-geometry'
import type { Layer } from '../../../shared/model'
import type { BlockingLayout } from '../../../shared/scene-blocking'
import { renderStoryboardFrame } from '../../../shared/storyboard-frame'
import { state } from '../editor'

const props = defineProps<{ panel: Layer; clipId: string; view: 'edit' | 'preview' | 'print' }>()
const previews = inject<ReadonlyMap<string, BlockingLayout> | undefined>(
  'storyboardPreviews',
  undefined,
)
const bounds = computed(() => visibleLocalBounds(props.panel))
const outline = computed(() => panelPoints(props.panel, true))
const transform = computed(() => {
  const p = props.panel
  return 'rotate(' + p.rotation + ' ' + (p.x + p.width / 2) + ' ' + (p.y + p.height / 2) + ')'
})
const scene = computed(() => {
  const project = state.value?.project
  const shot = props.panel.storyboardShot
  if (!project || !shot) return
  const camera = allBoardItems(project).find((c) => c.id === shot.cameraId)
  if (camera?.kind !== 'camera') return
  const live = props.view === 'print' ? undefined : previews
  const draft = live?.get(camera.id)
  const stage =
    camera.blocking && 'sourceCardId' in camera.blocking
      ? live?.get(camera.blocking.sourceCardId)
      : undefined
  return cameraScene(
    project,
    draft?.lens ? { ...camera, lens: draft.lens } : camera,
    draft ?? stage,
  )
})
const figures = computed(
  () => !!props.panel.storyboardShot?.subjectsOnly && !scene.value?.lens.backgroundOnly,
)
// Revisions also change when a note or another card moves. Reuse the last
// raster if this shot's geometry and lens are unchanged. GLB data lives on a
// symbol; stage.modelId already identifies its immutable mesh.
const moving = inject<ComputedRef<boolean> | undefined>('movingStoryboardEdges', undefined)
let lastEdge = 0
let lastKey = ''
let lastPng = ''
const image = computed(() => {
  const current = scene.value
  if (!current) return ''
  const { width, height } = bounds.value
  if (width <= 0 || height <= 0) return ''
  const aspect = width / height
  // Reproject at interaction resolution while moving the line. Unchanged
  // shots can keep their sharper cached pixels throughout the gesture.
  const edge = Math.min(
    { print: 4096, edit: moving?.value ? 272 : 820, preview: 480 }[props.view],
    Math.ceil(Math.max(width, height)),
  )
  const key = JSON.stringify([current, aspect, figures.value])
  if (lastKey === key && lastEdge >= edge) return lastPng
  const frame = renderStoryboardFrame(current, aspect, edge, figures.value)
  const canvas = document.createElement('canvas')
  canvas.width = frame.width
  canvas.height = frame.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法绘制分镜镜头')
  ctx.putImageData(new ImageData(frame.pixels, frame.width, frame.height), 0, 0)
  lastPng = canvas.toDataURL('image/png')
  lastKey = key
  lastEdge = edge
  return lastPng
})
</script>
<template>
  <g :opacity="panel.opacity">
    <polygon
      :points="outline"
      :transform="transform"
      :fill="figures ? 'transparent' : panel.fill"
      pointer-events="all"
    />
    <g :clip-path="'url(#' + clipId + ')'">
      <image
        v-if="image"
        data-storyboard-shot=""
        :href="image"
        :transform="transform"
        :x="panel.x + bounds.minX"
        :y="panel.y + bounds.minY"
        :width="bounds.width"
        :height="bounds.height"
        preserveAspectRatio="none"
        pointer-events="none"
      />
      <text
        v-else-if="view === 'edit' && bounds.width >= 120 && bounds.height >= 75"
        data-editor-only="true"
        :transform="transform"
        :x="panel.x + bounds.minX + bounds.width / 2"
        :y="panel.y + bounds.minY + bounds.height / 2"
        text-anchor="middle"
        dominant-baseline="central"
        fill="#718392"
        :font-size="Math.min(32, bounds.width / 9, bounds.height / 5)"
        pointer-events="none"
        >连接 3D 镜头</text
      >
    </g>
    <polygon
      v-if="view === 'edit' && (!panel.strokeWidth || panel.stroke === 'none')"
      :points="outline"
      :transform="transform"
      fill="none"
      stroke="#568798"
      stroke-dasharray="5 4"
      stroke-width="1.2"
      vector-effect="non-scaling-stroke"
      data-editor-only="true"
      pointer-events="none"
    />
  </g>
</template>
