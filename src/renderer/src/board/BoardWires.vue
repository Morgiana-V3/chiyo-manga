<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { wireTarget, type WirePort } from './wire-target'
import type {
  BoardElement,
  GptImageReference,
  GptImageCard,
  NaiV5Card,
  NaiV5Reference,
  NaiV5Recipe,
} from '../../../shared/board'
import { execute, notice, state } from '../editor'
import Img2imgOptions from './Img2imgOptions.vue'
import BoardReferenceOptions from './BoardReferenceOptions.vue'
import BoardPopover from './BoardPopover.vue'
import type { BoardItems, Point } from './board-items'
import { referenceWireRoute, type BoardBox } from './geometry'
import {
  defaultReference,
  isGenerating,
  matchesReference,
  outputAsset,
  referenceSource,
  roleLabels,
} from './nai-v5'

const props = defineProps<{
  model: BoardItems
  bounds: (item: BoardElement) => BoardBox
  world: (x: number, y: number) => Point
  zoom: number
}>()
const emit = defineEmits<{
  dragging: [active: boolean]
  create: [kind: 'nai-v5' | 'gpt-image', source: BoardElement, point?: Point]
}>()
type Origin = { id: string; port: WirePort }
const drag = ref<
  Origin & { pointer: number; start: Point; moved: boolean; end: Point; target?: string }
>()
const picker = ref<Origin & { x: number; y: number; point?: Point }>()
const sourceKey =
  'chiyo.wireSources.' + props.model.project.value?.id + '.' + (props.model.boardId ?? 'default')
const chosenSources = new Map<string, string>()
try {
  const saved: unknown = JSON.parse(localStorage.getItem(sourceKey) ?? '{}')
  if (saved && typeof saved === 'object') {
    for (const [key, source] of Object.entries(saved)) {
      if (typeof source === 'string') {
        chosenSources.set(key, source)
      }
    }
  }
} catch {
  // Asset and crop matching also works without local preferences.
}
const editor = ref<{ key: string; x: number; y: number }>()
let capture: Element | undefined

function port(item: BoardElement, output: boolean): Point {
  const box = props.bounds(item)
  return [box.x + (output ? box.width : 0), box.y + box.height / 2]
}
function curve([x, y]: Point, [endX, endY]: Point) {
  const handle = Math.max(44, Math.min(300, Math.abs(endX - x) * 0.48))
  return `M ${x} ${y} C ${x + handle} ${y}, ${endX - handle} ${endY}, ${endX} ${endY}`
}
function openEditor(event: MouseEvent, key: string) {
  picker.value = undefined
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  editor.value = { key, x: rect.left, y: rect.bottom }
}
type Link = GptImageReference | NaiV5Reference | NonNullable<NaiV5Recipe['img2img']>
function wireKey(id: string, reference: Link) {
  const key = [id, reference.assetId, reference.viewId].join('/')
  return 'noise' in reference ? key + '/base' : key
}
const wires = computed(() => {
  const items = props.model.items.value
  return items.flatMap((target) => {
    if (!('recipe' in target)) {
      return []
    }
    const links: Link[] = [...target.recipe.references]
    if (target.kind === 'nai-v5' && target.recipe.img2img) {
      links.push(target.recipe.img2img)
    }
    return links.flatMap((reference, index) => {
      const sourceKey = wireKey(target.id, reference)
      const key = sourceKey + ':' + index
      const source = referenceSource(items, target, reference, chosenSources.get(sourceKey))
      if (!source) {
        return []
      }
      const shared = links.filter(
        (link) => link.assetId === reference.assetId && link.viewId === reference.viewId,
      )
      const offset = (shared.indexOf(reference) - (shared.length - 1) / 2) * 30
      return [
        {
          key,
          source,
          target,
          reference,
          index,
          ...referenceWireRoute(props.bounds(source), props.bounds(target), offset),
        },
      ]
    })
  })
})
const editing = computed(() => wires.value.find((wire) => wire.key === editor.value?.key))
const dragOrigin = computed(() => {
  const id = drag.value?.id
  return id ? props.model.items.value.find((item) => item.id === id) : undefined
})
const preview = computed(() => {
  const gesture = drag.value
  const origin = dragOrigin.value
  if (!origin || !gesture?.moved) return
  const target = props.model.items.value.find((item) => item.id === gesture.target)
  if (target) {
    const [source, sink] = gesture.port === 'output' ? [origin, target] : [target, origin]
    return referenceWireRoute(props.bounds(source), props.bounds(sink)).path
  }
  return gesture.port === 'output'
    ? curve(port(origin, true), gesture.end)
    : curve(gesture.end, port(origin, false))
})
const choices = computed(() => {
  const choice = picker.value
  const origin = props.model.items.value.find((item) => item.id === choice?.id)
  if (!choice || !origin) return []
  return props.model.items.value.flatMap((other) => {
    const pair = wireTarget(origin, other, choice.port)
    return pair ? [{ other, ...pair }] : []
  })
})
function save(
  target: NaiV5Card,
  references: NaiV5Reference[],
  img2img: NaiV5Recipe['img2img'] | null = target.recipe.img2img,
) {
  return execute({
    type: 'board.item.update',
    boardId: props.model.boardId,
    id: target.id,
    patch: { recipe: { ...target.recipe, references, img2img: img2img ?? undefined } },
  })
}
function saveGpt(target: GptImageCard, references: GptImageReference[]) {
  return execute({
    type: 'board.item.update',
    boardId: props.model.boardId,
    id: target.id,
    patch: { gptRecipe: { references } },
  })
}
type Wire = (typeof wires.value)[number]
let pressed: { key: string; x: number; y: number; id: number } | undefined
function pressWire(event: PointerEvent, wire: Wire) {
  if (event.button !== 0 || !event.isPrimary) {
    return
  }
  pressed = { key: wire.key, x: event.clientX, y: event.clientY, id: event.pointerId }
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
}
function trackWire(event: PointerEvent) {
  if (
    pressed?.id === event.pointerId &&
    Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >= 5
  ) {
    pressed = undefined
  }
}
function releaseWire(event: PointerEvent, wire: Wire) {
  trackWire(event)
  if (pressed?.id === event.pointerId && pressed.key === wire.key) {
    picker.value = undefined
    editor.value = { key: wire.key, x: event.clientX, y: event.clientY }
  }
  pressed = undefined
}
function disconnect(wire: Wire) {
  if (state.value?.busy || isGenerating(wire.target)) {
    return
  }
  editor.value = undefined
  if (wire.target.kind === 'gpt-image') {
    void saveGpt(
      wire.target,
      wire.target.recipe.references.filter((_, index) => index !== wire.index),
    )
  } else if ('noise' in wire.reference) {
    void save(wire.target, wire.target.recipe.references, null)
  } else {
    void save(
      wire.target,
      wire.target.recipe.references.filter((_, index) => index !== wire.index),
    )
  }
}
function patchReference(patch: Partial<NaiV5Reference>) {
  const wire = editing.value
  if (
    !wire ||
    wire.target.kind !== 'nai-v5' ||
    !('role' in wire.reference) ||
    state.value?.busy ||
    isGenerating(wire.target)
  ) {
    return
  }
  const references = [...wire.target.recipe.references]
  references[wire.index] = { ...wire.reference, ...patch }
  void save(wire.target, references)
}
function changeBase(patch: Partial<NonNullable<NaiV5Recipe['img2img']>>) {
  const wire = editing.value
  if (
    wire &&
    wire.target.kind === 'nai-v5' &&
    'noise' in wire.reference &&
    !isGenerating(wire.target) &&
    !state.value?.busy
  ) {
    void save(wire.target, wire.target.recipe.references, { ...wire.reference, ...patch })
  }
}
async function switchPurpose(base: boolean) {
  const wire = editing.value
  if (
    !wire ||
    wire.target.kind !== 'nai-v5' ||
    !editor.value ||
    isGenerating(wire.target) ||
    state.value?.busy ||
    base === 'noise' in wire.reference
  ) {
    return
  }
  const { assetId, viewId } = wire.reference
  const asset = props.model.assetById(assetId)
  if (!asset) {
    return
  }
  const references = [...wire.target.recipe.references]
  let next: Link
  if (base) {
    next = { assetId, viewId, sourceCardId: wire.source.id, strength: 0.7, noise: 0 }
    references.splice(wire.index, 1)
    await save(wire.target, references, next)
  } else {
    const existing = references.find((ref) => ref.assetId === assetId && ref.viewId === viewId)
    if (!existing && references.length >= 6) {
      notice.value = '最多可连接 6 张参考图'
      return
    }
    const reference = {
      ...(existing ?? defaultReference(asset, viewId)),
      sourceCardId: wire.source.id,
    }
    next = reference
    if (existing) references[references.indexOf(existing)] = reference
    else references.push(reference)
    await save(wire.target, references, null)
  }
  const updated = wires.value.find(
    (entry) =>
      entry.target.id === wire.target.id &&
      wireKey(entry.target.id, entry.reference) === wireKey(wire.target.id, next),
  )
  if (editor.value && updated) {
    editor.value.key = updated.key
  }
}
function canStart(item: BoardElement, side: WirePort) {
  return side === 'output'
    ? !!outputAsset(item)
    : 'recipe' in item && !item.locked && !isGenerating(item)
}
function choose(event: MouseEvent, item: BoardElement, side: WirePort) {
  if (state.value?.busy || !canStart(item, side)) return
  const rect = (event.currentTarget as Element).getBoundingClientRect()
  editor.value = undefined
  picker.value = { id: item.id, port: side, x: rect.left, y: rect.bottom }
}
function create(kind: 'gpt-image' | 'nai-v5') {
  const choice = picker.value
  const source = props.model.items.value.find((item) => item.id === choice?.id)
  picker.value = undefined
  if (choice?.port === 'output' && source && outputAsset(source) && !state.value?.busy)
    emit('create', kind, source, choice.point)
}
function start(event: PointerEvent, item: BoardElement, side: WirePort) {
  if (drag.value || state.value?.busy || !event.isPrimary || !canStart(item, side)) return
  editor.value = undefined
  picker.value = undefined
  capture = event.currentTarget as Element
  capture.setPointerCapture(event.pointerId)
  drag.value = {
    pointer: event.pointerId,
    id: item.id,
    port: side,
    start: [event.clientX, event.clientY],
    moved: false,
    end: props.world(event.clientX, event.clientY),
  }
  emit('dragging', true)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', drop)
  window.addEventListener('pointercancel', cancelPointer)
  window.addEventListener('keydown', escape, true)
  window.addEventListener('blur', cancel)
  capture.addEventListener('lostpointercapture', cancelPointer)
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    cancel()
  }
}
function cancelPointer(event: Event) {
  if ((event as PointerEvent).pointerId === drag.value?.pointer) {
    cancel()
  }
}
function cancel() {
  const pointer = drag.value?.pointer
  capture?.removeEventListener('lostpointercapture', cancelPointer)
  if (pointer !== undefined && capture?.hasPointerCapture(pointer)) {
    capture.releasePointerCapture(pointer)
  }
  capture = undefined
  drag.value = undefined
  emit('dragging', false)
  window.removeEventListener('pointermove', move)
  window.removeEventListener('pointerup', drop)
  window.removeEventListener('pointercancel', cancelPointer)
  window.removeEventListener('keydown', escape, true)
  window.removeEventListener('blur', cancel)
}
function locate(event: PointerEvent, origin: BoardElement, side: WirePort) {
  const element = document.elementFromPoint(event.clientX, event.clientY)
  const stage = capture?.closest('.board-stage')
  if (!stage || !element || !stage.contains(element)) return {}
  const items = props.model.items.value
  const card = element.closest<HTMLElement>('[data-element-id]')
  if (card) return { other: items.find((item) => item.id === card.dataset.elementId) }
  if (element !== stage && !element.matches('.board-camera')) return {}
  const point = props.world(event.clientX, event.clientY)
  let nearest: BoardElement | undefined
  let radius = 20 / props.zoom
  for (const item of items) {
    const pair = wireTarget(origin, item, side)
    if (!pair || pair.issue) continue
    const anchor = port(item, side === 'input')
    const distance = Math.hypot(anchor[0] - point[0], anchor[1] - point[1])
    if (distance < radius) {
      nearest = item
      radius = distance
    }
  }
  return { other: nearest, blank: !nearest }
}
function move(event: PointerEvent) {
  const gesture = drag.value
  if (!gesture || gesture.pointer !== event.pointerId) return
  if (
    !gesture.moved &&
    Math.hypot(event.clientX - gesture.start[0], event.clientY - gesture.start[1]) < 5
  )
    return
  gesture.moved = true
  const origin = dragOrigin.value
  if (!origin) return cancel()
  const { other } = locate(event, origin, gesture.port)
  const pair = other && wireTarget(origin, other, gesture.port)
  gesture.target = pair && !pair.issue ? other?.id : undefined
  gesture.end =
    other && gesture.target
      ? port(other, gesture.port === 'input')
      : props.world(event.clientX, event.clientY)
}
function drop(event: PointerEvent) {
  const gesture = drag.value
  if (!gesture || gesture.pointer !== event.pointerId) return
  const origin = dragOrigin.value
  if (!origin) return cancel()
  move(event)
  const { other, blank } = locate(event, origin, gesture.port)
  cancel()
  if (!gesture.moved || (blank && gesture.port === 'output')) {
    picker.value = {
      id: origin.id,
      port: gesture.port,
      x: event.clientX,
      y: event.clientY,
      point: gesture.moved ? props.world(event.clientX, event.clientY) : undefined,
    }
    return
  }
  if (other) void connect(origin, other, gesture.port)
}
async function connect(origin: BoardElement, other: BoardElement, side: WirePort) {
  picker.value = undefined
  if (state.value?.busy) return
  const pair = wireTarget(origin, other, side)
  if (!pair || pair.issue) {
    notice.value = pair?.issue ?? (side === 'output' ? '请选择生图节点' : '请选择有图片的节点')
    return
  }
  const { source, target } = pair
  const assetId = outputAsset(source)
  const asset = assetId && props.model.assetById(assetId)
  if (!asset) {
    return
  }
  const reference = {
    ...defaultReference(asset, source.kind === 'image' ? source.viewId : undefined),
    sourceCardId: source.id,
  }
  const index = target.recipe.references.findIndex((entry) => matchesReference(source, entry))
  if (index >= 0) {
    if (target.kind === 'gpt-image') {
      await saveGpt(
        target,
        target.recipe.references.map((r, i) =>
          i === index ? { ...r, sourceCardId: source.id } : r,
        ),
      )
    } else {
      await save(
        target,
        target.recipe.references.map((r, i) =>
          i === index ? { ...r, sourceCardId: source.id } : r,
        ),
      )
    }
    return
  }
  if (target.kind === 'gpt-image') {
    const next = { sourceCardId: source.id, assetId: asset.id, viewId: reference.viewId }
    await saveGpt(target, [...target.recipe.references, next])
    return
  }
  const base = target.recipe.img2img
  if (base && matchesReference(source, base)) {
    await save(target, target.recipe.references, { ...base, sourceCardId: source.id })
    return
  }
  if (target.recipe.references.length >= 6) {
    await save(target, target.recipe.references, {
      sourceCardId: source.id,
      assetId: asset.id,
      viewId: reference.viewId,
      strength: 0.7,
      noise: 0,
    })
    return
  }
  await save(target, [...target.recipe.references, reference])
}
onBeforeUnmount(cancel)
function chooseTarget(other: BoardElement) {
  const choice = picker.value
  const origin = props.model.items.value.find((item) => item.id === choice?.id)
  if (choice && origin) void connect(origin, other, choice.port)
}
function targetClass(item: BoardElement) {
  const gesture = drag.value
  if (!gesture?.moved) return
  if (gesture.id === item.id) return 'wire-origin'
  if (gesture.target === item.id) return 'wire-snap-target'
  const origin = dragOrigin.value
  const pair = origin && wireTarget(origin, item, gesture.port)
  return pair && !pair.issue ? 'wire-candidate' : 'wire-unavailable'
}
defineExpose({ start, choose, targetClass })
</script>
<template>
  <svg
    class="board-wires"
    aria-hidden="true"
  >
    <g
      v-for="wire in wires"
      :key="wire.key"
      class="wire-group"
    >
      <path
        class="wire-line"
        :d="wire.path"
        vector-effect="non-scaling-stroke"
      />
      <path
        class="wire-hit"
        :d="wire.path"
        vector-effect="non-scaling-stroke"
        @pointerdown.stop="pressWire($event, wire)"
        @pointermove="trackWire"
        @pointerup.stop="releaseWire($event, wire)"
        @lostpointercapture="pressed = undefined"
        @click.stop
        @dblclick.stop
        @contextmenu.stop.prevent
      >
        <title>查看或编辑参考连线</title>
      </path>
    </g>
    <path
      v-if="preview"
      class="wire-preview"
      :d="preview"
      vector-effect="non-scaling-stroke"
    />
  </svg>
  <button
    v-for="wire in wires"
    :key="wire.key"
    class="wire-label"
    :style="{ left: wire.x + 'px', top: wire.y + 'px' }"
    aria-label="编辑参考连线"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop.prevent
    @click="openEditor($event, wire.key)"
  >
    <template v-if="'role' in wire.reference"
      >{{ roleLabels[wire.reference.role] }} · {{ wire.reference.strength.toFixed(2) }}</template
    >
    <template v-else-if="'noise' in wire.reference"
      >图生图 · {{ wire.reference.strength.toFixed(2) }}</template
    >
    <template v-else>参考图</template>
  </button>
  <BoardPopover
    v-if="picker"
    :key="picker.id + picker.port"
    focus-first
    :x="picker.x"
    :y="picker.y"
    :label="picker.port === 'output' ? '连接到生图节点' : '选择参考图片'"
    @close="picker = undefined"
  >
    <strong>{{ picker.port === 'output' ? '连接到生图节点' : '选择参考图片' }}</strong>
    <div class="wire-choices">
      <template v-if="picker.port === 'output'">
        <button
          type="button"
          @click="create('nai-v5')"
        >
          ＋ 新建 V5 生图
        </button>
        <button
          type="button"
          @click="create('gpt-image')"
        >
          ＋ 新建 GPT 生图
        </button>
      </template>
      <template v-if="!picker.point">
        <button
          v-for="choice in choices"
          :key="choice.other.id"
          type="button"
          :disabled="!!choice.issue || state?.busy"
          @click="chooseTarget(choice.other)"
        >
          <span>{{ model.itemTitle(choice.other) }}</span>
          <small>{{ choice.issue || model.itemMeta(choice.other) }}</small>
        </button>
        <p v-if="!choices.length && picker.port === 'input'">
          先在画布添加一张图片，或使用已出图的生图节点。
        </p>
      </template>
    </div>
  </BoardPopover>
  <BoardPopover
    v-if="editing && editor"
    v-bind="editor"
    label="参考连线"
    @close="editor = undefined"
  >
    <div class="wire-heading">
      <strong>参考连线</strong>
      <p>{{ model.itemTitle(editing.source) }} → {{ model.itemTitle(editing.target) }}</p>
    </div>
    <fieldset :disabled="state?.busy || editing.target.locked || isGenerating(editing.target)">
      <div
        v-if="editing.target.kind === 'nai-v5'"
        class="wire-purpose"
      >
        <button
          :aria-pressed="'role' in editing.reference"
          @click="switchPurpose(false)"
        >
          精确参考
        </button>
        <button
          :aria-pressed="'noise' in editing.reference"
          @click="switchPurpose(true)"
        >
          图生图
        </button>
      </div>
      <Img2imgOptions
        v-if="'noise' in editing.reference"
        :base="editing.reference"
        @change="changeBase"
      />
      <BoardReferenceOptions
        v-else-if="'role' in editing.reference"
        :reference="editing.reference"
        @change="patchReference"
      />
      <button
        class="wire-disconnect"
        @click="disconnect(editing)"
      >
        断开连线
      </button>
    </fieldset>
  </BoardPopover>
</template>
<style scoped lang="less">
.board-wires {
  position: absolute;
  inset: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
  fill: none;
  stroke: #9294a4;
  stroke-width: 1.35px;
}

.wire-hit {
  pointer-events: stroke;
  stroke: transparent;
  stroke-width: 14px;
  cursor: pointer;
}

.wire-group:has(.wire-hit:hover) .wire-line {
  stroke: var(--accent);
  stroke-width: 2px;
}

.wire-preview {
  stroke: var(--accent);
  stroke-width: 2px;
  stroke-dasharray: 5 4;
}

.wire-choices {
  display: grid;
  gap: 5px;
  margin-top: 10px;
}

.wire-choices button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  text-align: start;
}

.wire-choices span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wire-choices small,
.wire-choices p {
  color: var(--text-muted);
}

.wire-label {
  position: absolute;
  z-index: 100001;
  min-height: 21px;
  padding: 2px 7px;
  color: #d5d4dc;
  font-size: 11px;
  white-space: nowrap;
  background: var(--surface-raised);
  border-radius: 12px;
  transform: translate(-50%, -50%) scale(var(--board-tool-scale));
}

.wire-heading {
  padding-bottom: 12px;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.wire-heading p {
  margin-top: 5px;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.wire-purpose {
  display: flex;
  gap: 4px;
  margin-bottom: 12px;
}

.wire-purpose button {
  flex: 1;
}

.wire-purpose button[aria-pressed='true'] {
  background: var(--surface-raised);
  color: var(--accent);
}

.wire-disconnect {
  width: 100%;
  margin-top: 14px;
  background: #36292e;
  border-color: #62404a;
  color: #e9b3bf;
}
</style>
