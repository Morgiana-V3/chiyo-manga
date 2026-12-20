<template>
  <canvas
    ref="canvas"
    class="view--camera-preview camera-preview"
    :class="{ 'is-orbit': interactive, 'is-moving': isMoving }"
    role="img"
    :tabindex="interactive && large ? 0 : undefined"
    :aria-description="
      interactive && large
        ? '方向键旋转，Shift 加方向键平移，加减键变焦。拖动时按 Esc 取消。'
        : undefined
    "
    aria-label="3D 镜头取景预览"
    @keydown="key"
    @pointerdown="begin"
    @pointermove="move"
    @pointerup="finish({ event: $event })"
    @pointercancel="finish({ event: $event, isCancelled: true })"
    @lostpointercapture="finish({ event: $event, isCancelled: true })"
    @wheel="wheel"
  />
</template>

<script lang="ts" setup>
/** 将三维场景渲染到可见画布，响应镜头、容器大小和显示状态变化。 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { cameraRatios, wrapYaw, type Lens } from '@/shared/camera/camera-stage'
import type { BlockingLayout } from '@/shared/blocking/scene-blocking'
import { stageMesh } from '@/shared/camera/camera-mesh'
import type { StageInk } from '@/shared/stage/stage-ink'
import { drawStudio } from '@/renderer/src/service/camera'

const props = defineProps<{
  scene: BlockingLayout
  interactive?: boolean
  large?: boolean
  hideLabels?: boolean
  ink?: StageInk
}>()
const emit = defineEmits<{
  adjust: [lens: Lens]
  commit: [lens: Lens, group?: string]
  cancel: []
}>()
const canvas = ref<HTMLCanvasElement>()
const isMoving = ref(false)
const isVisible = ref(false)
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

const schedule = () => {
  if (!isVisible.value || frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    const scene = props.scene
    if (!canvas.value || !scene.lens || !isVisible.value) return
    const shape = JSON.stringify([
      scene.actors,
      scene.obstacles,
      scene.stage,
      scene.lens.backgroundOnly,
    ])
    const largeEdge = props.ink ? 960 : 1280
    const edge = props.large ? largeEdge : 640
    const resolution = isMoving.value ? Math.min(edge, props.ink ? 384 : 576) : edge
    const key =
      shape + JSON.stringify([scene.camera, scene.lens, resolution, props.hideLabels, props.ink])
    if (key === lastRender) return
    if (!props.ink && (!mesh || shape !== geometry)) {
      mesh = stageMesh(scene)
      geometry = shape
    }
    drawStudio({
      canvas: canvas.value,
      scene: { ...scene, lens: scene.lens },
      edge: resolution,
      mesh,
      hasLabels: !props.hideLabels,
      ink: props.ink,
    })
    lastRender = key
  })
}
watch([() => props.scene, () => props.hideLabels, () => props.ink, isVisible, isMoving], schedule, {
  deep: true,
})
onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    isVisible.value = entries.some((entry) => entry.isIntersecting)
    if (!isVisible.value) {
      mesh = undefined
    }
  })
  if (canvas.value) {
    observer.observe(canvas.value)
  }
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
})

const begin = (event: PointerEvent) => {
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
  if (props.large) {
    canvas.value.focus({ preventScroll: true })
  }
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
const move = (event: PointerEvent) => {
  if (!gesture || gesture.id !== event.pointerId) return
  const dx = event.clientX - gesture.x
  const dy = event.clientY - gesture.y
  if (!isMoving.value && Math.hypot(dx, dy) < 3) return
  isMoving.value = true
  const { start, width, height } = gesture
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
const finish = ({ event, isCancelled = false }: { event: PointerEvent; isCancelled?: boolean }) => {
  if (!gesture || gesture.id !== event.pointerId) return
  const last = gesture.last
  gesture = undefined
  if (isMoving.value) {
    isMoving.value = false
    if (isCancelled) {
      emit('cancel')
    } else {
      emit('commit', last)
    }
  }
}
const pan = (value: number) => {
  return Math.max(-0.75, Math.min(0.75, Math.round(value * 1000) / 1000))
}
const key = (event: KeyboardEvent) => {
  const lens = props.scene.lens
  if (!props.interactive || !props.large || !lens || event.ctrlKey || event.metaKey || event.altKey)
    return
  if (gesture) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      canvas.value?.releasePointerCapture(gesture.id)
      gesture = undefined
      isMoving.value = false
      emit('cancel')
    }
    return
  }
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  const zoom = Number(['=', '+'].includes(event.key)) - Number(event.key === '-')
  if (!dx && !dy && !zoom) return
  event.preventDefault()
  event.stopPropagation()
  if (zoom) {
    adjustZoom(lens, zoom)
  } else if (event.shiftKey) {
    emit(
      'commit',
      { ...lens, panX: pan(lens.panX + dx * 0.01), panY: pan(lens.panY + dy * 0.01) },
      'pan',
    )
  } else {
    emit(
      'commit',
      { ...lens, yaw: wrapYaw(lens.yaw + dx), pitch: Math.max(-60, Math.min(90, lens.pitch + dy)) },
      'orbit',
    )
  }
}
const wheel = (event: WheelEvent) => {
  const lens = props.scene.lens
  if (!props.large || !props.interactive || !lens || gesture) return
  event.stopPropagation()
  event.preventDefault()
  if (event.deltaY) {
    adjustZoom(lens, -Math.sign(event.deltaY))
  }
}
const adjustZoom = (lens: Lens, step: number) => {
  if (lens.fixed) {
    const focalMm = Math.min(120, Math.max(16, lens.focalMm + step * 2))
    emit('commit', { ...lens, focalMm }, 'zoom')
    return
  }
  const zoom = Math.max(
    0.25,
    Math.min(5, Math.round(lens.zoom * Math.exp(step * 0.08) * 100) / 100),
  )
  emit('commit', { ...lens, zoom }, 'zoom')
}
</script>

<style lang="less" scoped>
:where(.view--camera-preview) {
  &.camera-preview {
    display: block;
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
    object-fit: contain;
    user-select: none;
  }

  &.is-orbit {
    cursor: grab;
    touch-action: none;
  }

  &.is-orbit:focus-visible {
    outline-offset: -3px;
  }

  &.is-moving {
    cursor: grabbing;
  }
}
</style>
