<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cameraRatios, wrapYaw, type Lens } from '../../../shared/camera-stage'
import type { BlockingLayout } from '../../../shared/scene-blocking'
import { stageMesh } from '../../../shared/camera-mesh'
import { drawStudio } from './camera-render'
import type { StageInk } from '../../../shared/stage-ink'

const props = defineProps<{
  scene: BlockingLayout
  interactive?: boolean
  large?: boolean
  hideLabels?: boolean
  ink?: StageInk
}>()
const emit = defineEmits<{ adjust: [lens: Lens]; commit: [lens: Lens]; cancel: [] }>()
const canvas = ref<HTMLCanvasElement>()
const moving = ref(false)
const visible = ref(false)
const ratio = computed(() => props.scene.lens && cameraRatios[props.scene.lens.ratio])
let gesture:
  | {
      id: number
      x: number
      y: number
      width: number
      height: number
      start: Lens
      last: Lens
      pan: boolean
    }
  | undefined
let frame = 0
let observer: IntersectionObserver | undefined
let mesh: ReturnType<typeof stageMesh> | undefined
let geometry = ''
let lastRender = ''

function schedule() {
  if (!visible.value || frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    const scene = props.scene
    if (!canvas.value || !scene.lens || !visible.value) return
    const shape = JSON.stringify([
      scene.actors,
      scene.obstacles,
      scene.stage,
      scene.lens.backgroundOnly,
    ])
    const largeEdge = props.ink ? 960 : 1280
    const edge = props.large ? largeEdge : 640
    const resolution = moving.value ? Math.min(edge, props.ink ? 384 : 576) : edge
    const key =
      shape + JSON.stringify([scene.camera, scene.lens, resolution, props.hideLabels, props.ink])
    if (key === lastRender) return
    if (!props.ink && (!mesh || shape !== geometry)) {
      mesh = stageMesh(scene)
      geometry = shape
    }
    drawStudio(
      canvas.value,
      { ...scene, lens: scene.lens },
      resolution,
      mesh,
      !props.hideLabels,
      props.ink,
    )
    lastRender = key
  })
}
watch([() => props.scene, () => props.hideLabels, () => props.ink, visible, moving], schedule, {
  deep: true,
})
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    visible.value = entries.some((entry) => entry.isIntersecting)
    if (!visible.value) mesh = undefined
  })
  if (canvas.value) observer.observe(canvas.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
})

function begin(event: PointerEvent) {
  if (
    !props.interactive ||
    !event.isPrimary ||
    event.button !== 0 ||
    !canvas.value ||
    gesture ||
    !props.scene.lens ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return
  const bounds = canvas.value.getBoundingClientRect()
  const aspect = ratio.value ?? 1
  const width = Math.min(bounds.width, bounds.height * aspect)
  const height = width / aspect
  if (
    !width ||
    Math.abs(event.clientX - bounds.x - bounds.width / 2) > width / 2 ||
    Math.abs(event.clientY - bounds.y - bounds.height / 2) > height / 2
  )
    return
  event.stopPropagation()
  event.preventDefault()
  canvas.value.setPointerCapture(event.pointerId)
  const start = props.scene.lens
  gesture = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    width,
    height,
    start,
    last: start,
    pan: event.shiftKey,
  }
}
function move(event: PointerEvent) {
  if (!gesture || gesture.id !== event.pointerId) return
  const dx = event.clientX - gesture.x
  const dy = event.clientY - gesture.y
  if (!moving.value && Math.hypot(dx, dy) < 3) return
  moving.value = true
  const { start, width, height } = gesture
  const pan = (value: number) => Math.max(-0.75, Math.min(0.75, Math.round(value * 1000) / 1000))
  if (gesture.pan) {
    gesture.last = {
      ...start,
      panX: pan(start.panX + dx / width),
      panY: pan(start.panY + dy / height),
    }
  } else {
    const span = Math.max(width, height)
    gesture.last = {
      ...start,
      yaw: wrapYaw(Math.round(start.yaw + (dx * 240) / span)),
      pitch: Math.max(-60, Math.min(90, Math.round(start.pitch + (dy * 180) / span))),
    }
  }
  emit('adjust', gesture.last)
}
function finish(event: PointerEvent, cancel = false) {
  if (!gesture || gesture.id !== event.pointerId) return
  const last = gesture.last
  gesture = undefined
  if (moving.value) {
    moving.value = false
    if (cancel) emit('cancel')
    else emit('commit', last)
  }
}
function wheel(event: WheelEvent) {
  const lens = props.scene.lens
  if (!props.large || !props.interactive || !lens || gesture) return
  event.stopPropagation()
  event.preventDefault()
  if (lens.fixed) {
    const focalMm = Math.min(120, Math.max(16, lens.focalMm - Math.sign(event.deltaY) * 2))
    emit('commit', { ...lens, focalMm })
    return
  }
  const zoom = Math.max(
    0.25,
    Math.min(5, Math.round(lens.zoom * Math.exp(-Math.sign(event.deltaY) * 0.08) * 100) / 100),
  )
  emit('commit', { ...lens, zoom })
}
</script>
<template>
  <canvas
    ref="canvas"
    class="camera-preview"
    :class="{ orbit: interactive, moving }"
    role="img"
    aria-label="3D 镜头取景预览"
    @pointerdown="begin"
    @pointermove="move"
    @pointerup="finish($event)"
    @pointercancel="finish($event, true)"
    @lostpointercapture="finish($event, true)"
    @wheel="wheel"
  />
</template>
<style scoped lang="less">
.camera-preview {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  user-select: none;
}

.orbit {
  cursor: grab;
  touch-action: none;
}

.moving {
  cursor: grabbing;
}
</style>
