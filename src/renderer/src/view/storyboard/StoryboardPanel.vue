<template>
  <g
    class="view--storyboard-panel"
    :opacity="panel.opacity"
  >
    <polygon
      :points="outline"
      :transform="transform"
      :fill="isFigures ? 'transparent' : panel.fill"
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
        v-else-if="view === 'edit' && hint"
        class="vector-text"
        data-editor-only="true"
        :transform="transform"
        :x="hint.x"
        :y="hint.y"
        text-anchor="middle"
        dominant-baseline="central"
        fill="#718392"
        :font-size="hint.size"
        pointer-events="none"
        >{{ hint.label }}</text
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

<script lang="ts" setup>
/** 将关联镜头或画面绘入分镜格，按实际格框裁切并区分编辑提示与出稿内容。 */
import { computed, inject, type ComputedRef } from 'vue'

import { UserIssue } from '@/shared/outcome'
import { allBoardItems, cameraScene } from '@/shared/board/element'
import {
  panelInterior,
  panelPoints,
  panelVertices,
  visibleLocalBounds,
} from '@/shared/panel/panel-geometry'
import type { Layer } from '@/shared/model'
import type { BlockingLayout } from '@/shared/blocking/scene-blocking'
import { renderStoryboardFrame } from '@/shared/storyboard'
import { state } from '@/renderer/src/service/editor'

const props = defineProps<{ panel: Layer; clipId: string; view: 'edit' | 'preview' | 'print' }>()
const previews = inject<ReadonlyMap<string, BlockingLayout> | undefined>(
  'storyboardPreviews',
  undefined,
)
const bounds = computed(() => visibleLocalBounds(props.panel))
const outline = computed(() => panelPoints({ layer: props.panel, hasOffset: true }))
const hint = computed(() => {
  const panel = props.panel
  const vertices = panelVertices(panel)
  const [x, y] = panelInterior(panel, vertices)
  // 斜格的每条边都限制文字行的范围，整行需要留在所有边的内侧。
  const points = vertices.map(([u, v]) => [u * panel.width, v * panel.height])
  for (const label of ['连接 3D 镜头', '接镜头']) {
    let size = Math.min(32, bounds.value.width / 9, bounds.value.height / 5)
    const half = label.length / 2 + 0.4
    for (const [i, [ax, ay]] of points.entries()) {
      const [bx, by] = points[(i + 1) % points.length]
      const dx = bx - ax
      const dy = by - ay
      const distance = Math.abs(dx * (y - ay) - dy * (x - ax))
      size = Math.min(size, distance / (half * Math.abs(dy) + Math.abs(dx)))
    }
    if (size >= 13) return { x: panel.x + x, y: panel.y + y, size, label }
  }
  return undefined
})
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
const isFigures = computed(
  () => !!props.panel.storyboardShot?.subjectsOnly && !scene.value?.lens.backgroundOnly,
)
// 移动备注等无关操作也会推进工程版本。镜头几何和机位未变时可复用栅格，模型编号已唯一指向不可变的网格。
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
  // 拖动格边时降低重新投影的分辨率，未变的镜头仍沿用清晰缓存。
  const edge = Math.min(
    { print: 4096, edit: moving?.value ? 272 : 820, preview: 480 }[props.view],
    Math.ceil(Math.max(width, height)),
  )
  const key = JSON.stringify([current, aspect, isFigures.value])
  if (lastKey === key && lastEdge >= edge) return lastPng
  const frame = renderStoryboardFrame({
    scene: current,
    aspect,
    edge,
    isSubjectsOnly: isFigures.value,
  })
  const canvas = document.createElement('canvas')
  canvas.width = frame.width
  canvas.height = frame.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new UserIssue('无法绘制分镜镜头')
  }
  ctx.putImageData(new ImageData(frame.pixels, frame.width, frame.height), 0, 0)
  lastPng = canvas.toDataURL('image/png')
  lastKey = key
  lastEdge = edge
  return lastPng
})
</script>
