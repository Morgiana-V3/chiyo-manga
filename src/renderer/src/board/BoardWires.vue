<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowReactive } from 'vue'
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
import type { BoardBox } from './geometry'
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
}>()
const emit = defineEmits<{ dragging: [active: boolean] }>()
const drag = ref<{ source: string; pointer: number; end: Point }>()
const sourceKey =
  'chiyo.wireSources.' + props.model.project.value?.id + '.' + (props.model.boardId ?? 'default')
const chosenSources = shallowReactive(new Map<string, string>())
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
function persistSources() {
  const liveKeys = new Set(
    props.model.items.value.flatMap((item) =>
      'recipe' in item
        ? [
            ...item.recipe.references,
            ...(item.kind === 'nai-v5' && item.recipe.img2img ? [item.recipe.img2img] : []),
          ].map((reference) => wireKey(item.id, reference))
        : [],
    ),
  )
  const entries = [...chosenSources].filter(([key]) => liveKeys.has(key))
  try {
    localStorage.setItem(sourceKey, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // A read-only profile can still retain the chosen source for this session.
  }
}
function remember(id: string, reference: Link, source: string) {
  chosenSources.set(wireKey(id, reference), source)
  persistSources()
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
      const preferred = items.find(
        (item) => item.id === chosenSources.get(sourceKey) && matchesReference(item, reference),
      )
      const source = preferred ?? referenceSource(items, target, reference)
      if (!source) {
        return []
      }
      const start = port(source, true)
      const end = port(target, false)
      const shared = links.filter(
        (link) => link.assetId === reference.assetId && link.viewId === reference.viewId,
      )
      const offset = (shared.indexOf(reference) - (shared.length - 1) / 2) * 30
      end[1] += offset * 2
      return [
        {
          key,
          source,
          target,
          reference,
          index,
          path: curve(start, end),
          x: (start[0] + end[0]) / 2,
          y: (start[1] + end[1]) / 2,
        },
      ]
    })
  })
})
const editing = computed(() => wires.value.find((wire) => wire.key === editor.value?.key))
const preview = computed(() => {
  const source = props.model.items.value.find((item) => item.id === drag.value?.source)
  return source && drag.value ? curve(port(source, true), drag.value.end) : undefined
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
    disconnect(wire)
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
    next = { assetId, viewId, strength: 0.7, noise: 0 }
    references.splice(wire.index, 1)
    await save(wire.target, references, next)
  } else {
    const existing = references.find((ref) => ref.assetId === assetId && ref.viewId === viewId)
    if (!existing && references.length >= 6) {
      notice.value = '最多可连接 6 张参考图'
      return
    }
    const reference = existing ?? defaultReference(asset, viewId)
    next = reference
    if (!existing) {
      references.push(reference)
    }
    await save(wire.target, references, null)
  }
  chosenSources.set(wireKey(wire.target.id, next), wire.source.id)
  persistSources()
  const updated = wires.value.find(
    (entry) =>
      entry.target.id === wire.target.id &&
      wireKey(entry.target.id, entry.reference) === wireKey(wire.target.id, next),
  )
  if (editor.value && updated) {
    editor.value.key = updated.key
  }
}
function start(event: PointerEvent, source: BoardElement) {
  if (drag.value || state.value?.busy || !event.isPrimary || !outputAsset(source)) {
    return
  }
  capture = event.currentTarget as Element
  capture.setPointerCapture(event.pointerId)
  drag.value = {
    pointer: event.pointerId,
    source: source.id,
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
function move(event: PointerEvent) {
  if (drag.value?.pointer === event.pointerId) {
    drag.value.end = props.world(event.clientX, event.clientY)
  }
}
async function drop(event: PointerEvent) {
  if (drag.value?.pointer !== event.pointerId) {
    return
  }
  const items = props.model.items.value
  const source = items.find((item) => item.id === drag.value?.source)
  const element = document
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLElement>('[data-element-id]')
  const target = items.find((item) => item.id === element?.dataset.elementId)
  cancel()
  if (
    !source ||
    !target ||
    !('recipe' in target) ||
    source.id === target.id ||
    isGenerating(target) ||
    state.value?.busy
  ) {
    return
  }
  const assetId = outputAsset(source)
  const asset = assetId && props.model.assetById(assetId)
  if (!asset) {
    return
  }
  const reference = defaultReference(asset, source.kind === 'image' ? source.viewId : undefined)
  if (target.recipe.references.some((entry) => matchesReference(source, entry))) {
    remember(target.id, reference, source.id)
    return
  }
  if (target.kind === 'gpt-image') {
    if (target.recipe.references.length >= 16) {
      notice.value = '最多可连接 16 张参考图'
      return
    }
    const next = { assetId: asset.id, viewId: reference.viewId }
    await saveGpt(target, [...target.recipe.references, next])
    remember(target.id, next, source.id)
    return
  }
  const base = target.recipe.img2img
  if (base && matchesReference(source, base)) {
    remember(target.id, base, source.id)
    return
  }
  if (target.recipe.references.length >= 6) {
    if (!base) {
      const next = { assetId: asset.id, viewId: reference.viewId, strength: 0.7, noise: 0 }
      await save(target, target.recipe.references, next)
      remember(target.id, next, source.id)
      return
    }
    notice.value = '底图与 6 张精确参考均已连接，请先移除一项'
    return
  }
  await save(target, [...target.recipe.references, reference])
  remember(target.id, reference, source.id)
}
onBeforeUnmount(cancel)
defineExpose({ start, remember })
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
        <title>点击剪断连线</title>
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
    v-if="editing && editor"
    v-bind="editor"
    label="参考连线"
    @close="editor = undefined"
  >
    <div class="wire-heading">
      <strong>参考连线</strong>
      <p>{{ model.itemTitle(editing.source) }} → {{ model.itemTitle(editing.target) }}</p>
    </div>
    <fieldset :disabled="state?.busy || isGenerating(editing.target)">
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
  cursor:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'%3E%3Cg fill='none' stroke='%2315171a' stroke-width='4' stroke-linecap='round'%3E%3Cpath id='s' d='M10 10 22 22M10 18 22 6M10.5 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM10.5 20a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'/%3E%3Cuse href='%23s' stroke='white' stroke-width='2'/%3E%3C/g%3E%3C/svg%3E")
      14 14,
    crosshair;
}

.wire-group:has(.wire-hit:hover) .wire-line {
  stroke: var(--accent);
  stroke-width: 2px;
}

.wire-preview {
  stroke: var(--accent);
  stroke-dasharray: 5 4;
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
