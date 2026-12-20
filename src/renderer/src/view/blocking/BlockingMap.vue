<template>
  <svg
    ref="svg"
    class="view--blocking-map blocking-map vector-img"
    :class="{
      'is-interactive': interactive,
      'is-placing': placeOnClick,
      'is-dragging': drag,
      'is-drawing': drawing,
    }"
    viewBox="0 0 420 420"
    width="100%"
    height="100%"
    fill="none"
    font-family="Segoe UI, Microsoft YaHei, sans-serif"
    text-anchor="middle"
    dominant-baseline="central"
    role="img"
    :tabindex="placeOnClick ? 0 : undefined"
    :aria-label="
      '俯视站位图，' +
      (footprint
        ? '机位转向 ' + Math.round(footprint.yaw) + '°'
        : '机位在' + cameraEdges[plan.camera].label) +
      '，' +
      (plan.obstacles?.length ?? 0) +
      ' 个阻挡物' +
      (motion ? '，对照上一格，' + motion.summary : '')
    "
    @pointerdown="begin"
    @pointermove="move"
    @pointerup="finish"
    @pointercancel="cancel"
    @lostpointercapture="cancel"
  >
    <rect
      width="420"
      height="420"
      fill="#20232a"
    />
    <rect
      x="46"
      y="46"
      width="328"
      height="328"
      rx="5"
      fill="#272c34"
      stroke="#49505b"
    />
    <g stroke="#383e48">
      <path
        v-for="i in 9"
        :key="i"
        class="shape-path"
        :d="'M' + position(i / 10) + ' 46v328M46 ' + position(i / 10) + 'h328'"
      />
    </g>
    <StagePlan
      v-if="plan.stage"
      :stage="plan.stage"
    />
    <g
      v-if="priorView"
      pointer-events="none"
      stroke="#efa5b9"
    >
      <polygon
        v-if="priorView.points.length >= 3"
        :points="priorView.points.map(([x, y]) => position(x) + ',' + position(y)).join(' ')"
        fill="#efa5b9"
        fill-opacity=".06"
        stroke-dasharray="3 5"
      />
      <g
        :transform="
          'translate(' +
          position(priorView.x) +
          ' ' +
          position(priorView.y) +
          ') rotate(' +
          priorView.yaw +
          ')'
        "
      >
        <circle
          class="shape-circle"
          r="9"
          fill="#20232a"
          stroke-width="2"
          stroke-dasharray="4 3"
        />
        <path
          class="shape-path"
          d="M-6 -11L0 -19L6 -11Z"
          fill="#efa5b9"
        />
      </g>
    </g>
    <g
      v-if="footprint"
      pointer-events="none"
      stroke="#a7dcca"
    >
      <title>绿色范围为离地 0.6 米处的取景截面，实际遮挡请看镜头预览</title>
      <polygon
        v-if="footprint.points.length >= 3"
        :points="footprint.points.map(([x, y]) => position(x) + ',' + position(y)).join(' ')"
        fill="#a7dcca"
        fill-opacity=".09"
        stroke-opacity=".7"
        stroke-dasharray="5 4"
      />
      <g
        :transform="
          'translate(' +
          position(footprint.x) +
          ' ' +
          position(footprint.y) +
          ') rotate(' +
          footprint.yaw +
          ')'
        "
      >
        <circle
          class="shape-circle"
          r="9"
          fill="#20232a"
          stroke-width="2"
          :stroke-dasharray="footprint.outside ? '3 3' : undefined"
        />
        <path
          class="shape-path"
          d="M-6 -11L0 -19L6 -11Z"
          fill="#a7dcca"
        />
        <circle
          class="shape-circle"
          r="3"
          fill="#a7dcca"
        />
      </g>
    </g>
    <g
      v-else
      :transform="'rotate(' + camera + ' 210 210)'"
    >
      <path
        class="shape-path"
        d="M46 46H374V155.3H46Z"
        fill="#88b8e8"
        fill-opacity=".05"
      />
      <path
        class="shape-path"
        d="M46 264.7H374V374H46Z"
        fill="#a7dcca"
        fill-opacity=".045"
      />
      <path
        class="shape-path"
        d="M46 155.3H374M46 264.7H374"
        stroke="#7e8c9c"
        stroke-dasharray="4 6"
        opacity=".5"
      />
      <path
        class="shape-path"
        d="M202 383L210 374L218 383Z"
        fill="#a7dcca"
      />
    </g>
    <path
      class="shape-path"
      d="M46 62V51Q46 46 51 46H62M358 46H369Q374 46 374 51V62M46 358V369Q46 374 51 374H62M358 374H369Q374 374 374 369V358M202 210H218M210 202V218"
      stroke="#82909e"
      stroke-width="1.5"
    />
    <g
      v-for="side in sides"
      :key="side.label"
      :transform="'translate(' + side.x + ' ' + side.y + ')'"
    >
      <g
        v-if="side.label === '机位'"
        fill="#a7dcca"
      >
        <g :transform="camera % 180 === 0 ? 'translate(-18 0)' : 'translate(0 -14)'">
          <rect
            x="-10"
            y="-7"
            width="20"
            height="14"
            rx="3"
          />
          <circle
            class="shape-circle"
            cy="0"
            r="4.3"
            fill="#20232a"
          />
          <path
            class="shape-path"
            d="M-6 -7L-4 -10H4L6 -7Z"
          />
        </g>
        <text
          class="vector-text"
          :x="camera % 180 === 0 ? 12 : 0"
          :y="camera % 180 === 0 ? 0 : 9"
          font-size="14"
        >
          前景
        </text>
      </g>
      <text
        v-else
        class="vector-text"
        font-size="14"
        fill="#a8b0be"
      >
        {{ side.label }}
      </text>
    </g>
    <BlockingObstacles
      v-if="plan.obstacles?.length"
      :items="plan.obstacles"
      :occupied="markerLayout.occupied"
      :interactive="interactive && !drawing"
      :active="selectedObstacle"
      :inset="inset"
      :span="span"
    />
    <rect
      v-if="drawing"
      :x="inset"
      :y="inset"
      :width="span"
      :height="span"
      rx="5"
      stroke="#ffc783"
      fill="#ffc783"
      fill-opacity=".045"
      stroke-width="2"
      stroke-dasharray="6 5"
    />
    <template
      v-for="marker in markers"
      :key="'line-' + marker.actor.slot"
    >
      <path
        v-if="
          preview && drag?.kind === 'actor' && drag.actor.slot === marker.actor.slot && !drag.turn
        "
        class="shape-path"
        :d="'M46 ' + marker.y + 'h328M' + marker.x + ' 46v328'"
        :stroke="marker.color"
        stroke-dasharray="3 4"
        opacity=".68"
      />
      <line
        v-if="
          marker.target &&
          (marker.target.face !== marker.actor.slot || marker.actor.slot < marker.target.slot)
        "
        :x1="marker.x"
        :y1="marker.y"
        :x2="position(marker.target.x)"
        :y2="position(marker.target.y)"
        :stroke="marker.blocked ? '#ffcf8d' : '#cad5de'"
        stroke-dasharray="4 6"
        stroke-width="1.5"
        opacity=".6"
        pointer-events="none"
      />
      <g
        v-if="
          marker.blocked &&
          (marker.target?.face !== marker.actor.slot || marker.actor.slot < marker.target.slot)
        "
        class="sight-break"
        pointer-events="none"
        :transform="
          'translate(' + position(marker.blocked.x) + ' ' + position(marker.blocked.y) + ')'
        "
      >
        <circle
          class="shape-circle"
          r="7"
          fill="#473628"
          stroke="#f5bd79"
        />
        <path
          class="shape-path"
          d="M-3 -3L3 3M3 -3L-3 3"
          stroke="#ffda9b"
          stroke-width="1.8"
          stroke-linecap="round"
        />
      </g>
    </template>
    <BlockingMotion
      v-if="previous && motion && !plan.lens?.backgroundOnly && !previous.lens?.backgroundOnly"
      :previous="previous"
      :motion="motion"
      :inset="inset"
      :span="span"
      :active="active"
    />
    <g
      v-for="[slot, hit] in crossings"
      :key="'hit-' + slot"
      :transform="'translate(' + position(hit.x) + ' ' + position(hit.y) + ')'"
      pointer-events="none"
    >
      <circle
        class="shape-circle"
        r="8"
        stroke="#ffcb7c"
        stroke-width="1.5"
        fill="#4e3822"
      />
      <path
        class="shape-path"
        d="M0 -4 V0 M0 4 V3.8"
        stroke="#ffcb7c"
        stroke-width="2"
        stroke-linecap="round"
      />
    </g>
    <g
      v-for="marker in markers"
      :key="marker.actor.slot"
      :transform="'translate(' + marker.x + ' ' + marker.y + ')'"
      :fill="marker.color"
      :data-actor="marker.actor.slot"
      class="blocking-marker"
    >
      <title>
        {{ marker.actor.name }} · {{ Math.round(marker.actor.x * 100) }},
        {{ Math.round(marker.actor.y * 100) }}
      </title>
      <circle
        v-if="active === marker.actor.slot"
        class="shape-circle"
        r="23"
        fill="none"
        :stroke="marker.color"
        stroke-width="1.6"
      />
      <circle
        class="shape-circle"
        r="19"
        stroke="#1d2026"
        stroke-width="2.5"
      />
      <text
        class="vector-text"
        font-size="17"
        font-weight="700"
        fill="#191b21"
        y="-1"
      >
        {{ marker.actor.slot }}
      </text>
      <text
        v-if="marker.show"
        class="vector-text"
        :x="marker.labelX"
        :y="marker.labelY"
        font-size="15"
        font-weight="600"
        stroke="#22272e"
        stroke-width="5"
        stroke-linejoin="round"
        paint-order="stroke"
        fill="#eef1f6"
      >
        {{ marker.name }}
      </text>
      <g
        :transform="'rotate(' + marker.angle + ')'"
        class="blocking-heading"
      >
        <title>拖动箭头调整朝向</title>
        <circle
          class="shape-circle"
          cy="-33"
          r="12"
          fill="transparent"
        />
        <path
          class="shape-path"
          d="M0 -42L10 -25L0 -28L-10 -25Z"
          stroke="#20232a"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
      </g>
    </g>
  </svg>
</template>

<script lang="ts" setup>
/** 将站位数据投影到俯视平面，显示人物朝向、障碍物和相机视野。 */
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'

import {
  actorHeading,
  bearing,
  cameraEdges,
  changeActor,
  normalizedPosition,
  type BlockingActor,
  type BlockingLayout,
} from '@/shared/blocking/scene-blocking'
import { stageFootprint } from '@/shared/stage/stage-shots'
import type { Lens } from '@/shared/camera/camera-stage'
import { compareBlocking } from '@/shared/blocking/scene-motion'
import { sameStage } from '@/shared/stage/stage-model'
import {
  changeObstacle,
  drawObstacle,
  handles,
  maxObstacles,
  moveObstacle,
  obstruction,
  resizeObstacle,
  type BlockingObstacle,
  type ObstacleHandle,
} from '@/shared/blocking/scene-obstacles'
import { subjectColor } from '@/renderer/src/service/agent'
import StagePlan from '@/renderer/src/view/camera/StagePlan.vue'

import BlockingObstacles from './BlockingObstacles.vue'
import BlockingMotion from './BlockingMotion.vue'

const props = defineProps<{
  layout: BlockingLayout
  lens?: Lens
  previous?: BlockingLayout
  crossings?: Map<number, { x: number; y: number }>
  interactive?: boolean
  active?: number
  placeOnClick?: boolean
  drawing?: boolean
  activeObstacle?: number
}>()
const emit = defineEmits<{
  select: [slot: number]
  obstacle: [id: number]
  cancelDraw: []
  preview: [layout?: BlockingLayout]
  change: [layout: BlockingLayout]
}>()

const inset = 46
const span = 420 - 2 * inset
const svg = ref<SVGSVGElement>()
const preview = shallowRef<BlockingLayout>()
const plan = computed(() => preview.value ?? props.layout)
const motion = computed(() =>
  props.previous && sameStage(props.previous, plan.value)
    ? compareBlocking(props.previous, plan.value)
    : undefined,
)
const camera = computed(() => cameraEdges[plan.value.camera].angle)
const footprint = computed(() =>
  plan.value.stage && props.lens ? stageFootprint({ ...plan.value, lens: props.lens }) : undefined,
)
const priorView = computed(() => {
  const prev = props.previous
  if (!footprint.value || !prev?.lens || !sameStage(prev, plan.value)) return
  return stageFootprint({ ...prev, lens: prev.lens })
})
const sides = computed(() => {
  const labels = ['后景', '右', '机位', '左']
  return [
    [210, 21],
    [399, 210],
    [210, 399],
    [21, 210],
  ].map(([x, y], index) => ({
    x,
    y,
    label: footprint.value
      ? ['−Z', '+X', '+Z', '−X'][index]
      : labels[(index + 4 - camera.value / 90) % 4],
  }))
})
const position = (value: number) => {
  return inset + value * span
}
const markerLayout = computed(() => {
  const { actors } = plan.value
  const dots = actors
    .map((actor) => {
      const angle = actorHeading(actor, actors)
      const x = position(actor.x)
      const y = position(actor.y)
      const label = Array.from(actor.name)
      let name = label.length > 7 ? label.slice(0, 6).join('') + '…' : actor.name
      if (preview.value && drag.value?.kind === 'actor' && drag.value.actor.slot === actor.slot) {
        name = drag.value.turn
          ? angle + '°'
          : 'X ' + Math.round(actor.x * 100) + '  Y ' + Math.round(actor.y * 100)
      }
      const target = actors.find((other) => other.slot === actor.face)
      return {
        actor,
        x,
        y,
        angle,
        color: subjectColor(actor.slot - 1),
        target,
        blocked: obstruction(plan.value, actor, target),
        name,
      }
    })
    .sort(
      (left, right) =>
        Number(right.actor.slot === props.active) - Number(left.actor.slot === props.active),
    )
  // 先为编号手柄和方向箭头留位。人物密集时即使放不下名字，也能通过名单找到对应标记。
  const occupied = dots.flatMap(({ x, y, angle }) => {
    const rad = (angle * Math.PI) / 180
    return [
      { x, y, w: 22, h: 22 },
      { x: x + 33 * Math.sin(rad), y: y - 33 * Math.cos(rad), w: 10, h: 10 },
    ]
  })
  for (const side of sides.value) {
    occupied.push({ x: side.x, y: side.y, w: 30, h: 20 })
  }
  for (const { from, to, moved: isMoved, turn, oldHeading } of motion.value?.changed ?? []) {
    if (from && (!to || isMoved)) {
      occupied.push({ x: position(from.x), y: position(from.y), w: 16, h: 16 })
    }
    if (to && Math.abs(turn) >= 35) {
      const rad = ((oldHeading + turn / 2) * Math.PI) / 180
      occupied.push({
        x: position(to.x) + 31 * Math.sin(rad),
        y: position(to.y) - 31 * Math.cos(rad),
        w: 9,
        h: 9,
      })
    }
  }
  for (const { blocked } of dots) {
    if (blocked) {
      occupied.push({ x: position(blocked.x), y: position(blocked.y), w: 8, h: 8 })
    }
  }
  const markers = dots
    .map((dot) => {
      const { x, y, angle } = dot
      const half = Array.from(dot.name).reduce(
        (sum, char) => sum + (char.charCodeAt(0) < 128 ? 5 : 8),
        2,
      )
      const dy = angle > 118 && angle < 242 ? -36 : 36
      const dx = angle < 180 ? -half - 28 : half + 28
      const vertical = Math.min(414 - half, Math.max(6 + half, x))
      const candidates = [
        [vertical, y + dy],
        [vertical, y - dy],
        [x + dx, y],
        [x - dx, y],
      ]
      const free = candidates.find(([u, v]) => {
        if (u - half < 5 || u + half > 415 || v < 12 || v > 408) {
          return false
        }
        return occupied.every(
          (box) => Math.abs(box.x - u) > half + box.w || Math.abs(box.y - v) > 11 + box.h,
        )
      })
      const [u, v] = free ?? [vertical, Math.max(15, Math.min(404, y + dy))]
      const isVisible = !!free || dot.actor.slot === props.active
      if (isVisible) {
        occupied.push({ x: u, y: v, w: half, h: 11 })
      }
      return { ...dot, labelX: u - x, labelY: v - y, show: isVisible }
    })
    .reverse()
  return { markers, occupied }
})
const markers = computed(() => (plan.value.lens?.backgroundOnly ? [] : markerLayout.value.markers))

type Gesture =
  | { kind: 'actor'; actor: BlockingActor; turn: boolean; dx: number; dy: number }
  | { kind: 'draw'; x: number; y: number }
  | { kind: 'obstacle'; item: BlockingObstacle; handle?: ObstacleHandle; dx: number; dy: number }
type Drag = Gesture & {
  pointer: number
  origin?: [number, number]
  start: BlockingLayout
}
const drag = shallowRef<Drag>()
const selectedObstacle = computed(() => {
  if (drag.value?.kind === 'draw') {
    return preview.value?.obstacles?.at(-1)?.id
  }
  return props.activeObstacle
})

const localPoint = (event: PointerEvent) => {
  const transform = svg.value?.getScreenCTM()
  if (transform) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
  }
}

const axis = ({ value, isSnap }: { value: number; isSnap: boolean }) => {
  const unit = normalizedPosition((value - inset) / span)
  return isSnap ? Math.round(unit * 10) / 10 : unit
}

const begin = (event: PointerEvent) => {
  if (!props.interactive || !event.isPrimary || event.button !== 0 || drag.value || !svg.value) {
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) {
    return
  }
  const point = localPoint(event)
  if (!point) {
    return
  }
  const isInside = [point.x, point.y].every(
    (value) => value >= inset - 1 && value <= inset + span + 1,
  )
  const marker = event.target.closest<SVGElement>('[data-actor]')
  const obstacle = event.target.closest<SVGElement>('[data-obstacle]')
  let gesture: Gesture
  let isPlace = false
  if (props.drawing) {
    if (!isInside || (props.layout.obstacles?.length ?? 0) >= maxObstacles) {
      return
    }
    gesture = {
      kind: 'draw',
      x: axis({ value: point.x, isSnap: event.shiftKey }),
      y: axis({ value: point.y, isSnap: event.shiftKey }),
    }
  } else if (obstacle) {
    const item = props.layout.obstacles?.find((o) => o.id === Number(obstacle.dataset.obstacle))
    if (!item) {
      return
    }
    const corner = event.target.closest<SVGElement>('[data-corner]')?.dataset.corner
    const handle = handles.find((h) => h === corner)
    const x = item.x + (handle?.endsWith('e') ? item.width : 0)
    const y = item.y + (handle?.startsWith('s') ? item.height : 0)
    gesture = {
      kind: 'obstacle',
      item,
      handle,
      dx: point.x - position(x),
      dy: point.y - position(y),
    }
  } else {
    const slot = marker ? Number(marker.dataset.actor) : props.active
    const actor = props.layout.actors.find((entry) => entry.slot === slot)
    if (!actor || (!marker && (!isInside || !props.placeOnClick))) {
      return
    }
    isPlace = !marker
    gesture = {
      kind: 'actor',
      actor,
      turn: !!event.target.closest('.blocking-heading'),
      dx: marker ? point.x - position(actor.x) : 0,
      dy: marker ? point.y - position(actor.y) : 0,
    }
  }
  event.preventDefault()
  event.stopPropagation()
  if (props.placeOnClick) {
    svg.value.focus({ preventScroll: true })
  }
  if (gesture.kind === 'obstacle') {
    emit('obstacle', gesture.item.id)
  } else if (gesture.kind === 'actor') {
    emit('select', gesture.actor.slot)
  }
  svg.value.setPointerCapture(event.pointerId)
  drag.value = {
    ...gesture,
    pointer: event.pointerId,
    origin: isPlace ? undefined : [event.clientX, event.clientY],
    start: props.layout,
  }
  window.addEventListener('keydown', escape, true)
  window.addEventListener('blur', cancel)
  if (isPlace) {
    move(event)
  }
}

const move = (event: PointerEvent) => {
  const current = drag.value
  if (!current || event.pointerId !== current.pointer) {
    return
  }
  if (
    current.origin &&
    !preview.value &&
    Math.hypot(event.clientX - current.origin[0], event.clientY - current.origin[1]) < 3
  ) {
    return
  }
  const point = localPoint(event)
  if (!point) {
    return
  }
  const { start } = current
  if (current.kind === 'draw') {
    const items = start.obstacles ?? []
    const item = drawObstacle(items, current, {
      x: axis({ value: point.x, isSnap: event.shiftKey }),
      y: axis({ value: point.y, isSnap: event.shiftKey }),
    })
    preview.value = item ? { ...start, obstacles: [...items, item] } : undefined
  } else if (current.kind === 'actor' && current.turn) {
    const dx = point.x - position(current.actor.x)
    const dy = point.y - position(current.actor.y)
    if (Math.hypot(dx, dy) < 5) {
      return
    }
    const angle = bearing(dx, dy)
    const heading = event.shiftKey ? (Math.round(angle / 45) * 45) % 360 : angle
    preview.value = changeActor(start, current.actor.slot, { heading, face: undefined })
  } else {
    const x = axis({ value: point.x - current.dx, isSnap: event.shiftKey })
    const y = axis({ value: point.y - current.dy, isSnap: event.shiftKey })
    if (current.kind === 'obstacle') {
      const item = current.handle
        ? resizeObstacle(current.item, current.handle, { x, y })
        : moveObstacle(current.item, x, y)
      preview.value = changeObstacle(start, item)
    } else {
      preview.value = changeActor(start, current.actor.slot, { x, y })
    }
  }
  emit('preview', preview.value)
}

const escape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    cancel()
  }
}

const release = () => {
  const current = drag.value
  if (!current) {
    return
  }
  drag.value = undefined
  preview.value = undefined
  window.removeEventListener('keydown', escape, true)
  window.removeEventListener('blur', cancel)
  if (svg.value?.hasPointerCapture(current.pointer)) {
    svg.value.releasePointerCapture(current.pointer)
  }
  emit('preview')
}

const cancel = () => {
  if (drag.value?.kind === 'draw') {
    emit('cancelDraw')
  }
  release()
}

const finish = (event: PointerEvent) => {
  const current = drag.value
  if (!current || event.pointerId !== current.pointer) {
    return
  }
  const layout = preview.value
  release()
  if (
    layout &&
    props.interactive &&
    JSON.stringify(current.start) === JSON.stringify(props.layout) &&
    JSON.stringify(current.start) !== JSON.stringify(layout)
  ) {
    emit('change', layout)
    if (current.kind === 'draw') {
      const created = layout.obstacles?.at(-1)
      if (created) {
        emit('obstacle', created.id)
      }
    }
  }
}
onBeforeUnmount(cancel)
</script>

<style lang="less" scoped>
:where(.view--blocking-map) {
  &.blocking-map {
    display: block;
    min-width: 0;
    min-height: 0;
    user-select: none;
    touch-action: none;
  }

  &.is-placing {
    cursor: crosshair;
  }

  &.blocking-map.is-interactive {
    pointer-events: auto;
  }

  &.is-interactive .blocking-marker {
    cursor: grab;
  }

  &.is-interactive .blocking-heading {
    cursor: crosshair;
  }

  &.is-interactive .blocking-marker:hover > .shape-circle {
    stroke: white;
  }

  &.is-interactive .blocking-heading:hover .shape-path {
    stroke: white;
  }

  &.is-dragging .blocking-marker {
    cursor: grabbing;
  }

  &.is-drawing {
    cursor: crosshair;
  }

  &.is-drawing .blocking-marker {
    pointer-events: none;
  }
}
</style>
