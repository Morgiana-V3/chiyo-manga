<template>
  <svg
    v-if="visible"
    class="view--board-wires board-wires vector-img"
    :class="{ 'is-wiring': drag }"
    aria-hidden="true"
  >
    <RelationWire
      v-for="wire in visibleWires"
      :key="wire.key"
      :path="wire.path"
      :flow="wire.active"
      :class="{
        'is-active': wire.active,
        'is-inspecting': wire.inspecting,
        'is-editing': wire.editingWire,
      }"
    >
      <path
        class="wire-hit"
        :d="wire.path"
        @pointerenter="hoveredWire = wire.key"
        @pointerleave="hoveredWire = undefined"
        @pointerdown.stop="pressWire($event, wire)"
        @pointermove="trackWire"
        @pointerup.stop="releaseWire($event, wire)"
        @lostpointercapture="pressed = undefined"
        @click.stop
        @dblclick.stop
        @contextmenu.stop.prevent
      >
        <title>{{ wireName(wire) }} · 点击编辑连线</title>
      </path>
    </RelationWire>
  </svg>
  <svg
    v-if="preview"
    class="view--board-wires board-wires wire-preview vector-img"
    :class="{ 'is-snapped': drag?.target }"
    aria-hidden="true"
  >
    <path
      class="wire-line"
      :d="preview"
    />
  </svg>
  <svg
    v-if="panelHighlight"
    class="view--board-wires storyboard-drop vector-img"
    :class="{ 'is-locked': panelHighlight.locked }"
    :style="{
      left: panelHighlight.box.x + 'px',
      top: panelHighlight.box.y + 'px',
      width: panelHighlight.box.width + 'px',
      height: panelHighlight.box.height + 'px',
    }"
    :viewBox="
      [
        panelHighlight.box.x,
        panelHighlight.box.y,
        panelHighlight.box.width,
        panelHighlight.box.height,
      ].join(' ')
    "
    aria-hidden="true"
  >
    <polygon :points="panelHighlight.points" />
  </svg>
  <button
    v-for="wire in visibleWires"
    :key="wire.key"
    type="button"
    class="view--board-wires wire-label control-btn"
    :class="{ 'is-visible': focusedWire === wire.key, 'is-wiring': drag }"
    :style="{ left: wire.x + 'px', top: wire.y + 'px' }"
    :aria-label="
      '编辑连线 · ' +
      model.itemTitle(wire.source) +
      ' → ' +
      model.itemTitle(wire.target) +
      ' · ' +
      wireName(wire)
    "
    :aria-expanded="wire.editingWire"
    @focus="focusedWire = wire.key"
    @blur="focusedWire = undefined"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop.prevent
    @click="openEditor($event, wire.key)"
  >
    {{ wireName(wire) }}
  </button>
  <Popover
    v-if="picker"
    :key="picker.id + picker.port"
    focus-first
    :x="picker.x"
    :y="picker.y"
    :label="pickerTitle"
    @close="picker = undefined"
  >
    <strong class="view--board-wires emphasis-text">{{ pickerTitle }}</strong>
    <div class="view--board-wires wire-choices">
      <template v-if="picker.port === 'output'">
        <button
          v-if="
            pickerSource?.kind === 'blocking' ||
            (pickerSource?.kind === 'camera' &&
              pickerSource.blocking &&
              'sourceCardId' in pickerSource.blocking)
          "
          class="control-btn"
          type="button"
          @click="create('blocking')"
        >
          ＋ 接下一格
        </button>
        <button
          v-if="pickerSource?.kind === 'blocking'"
          class="control-btn"
          type="button"
          @click="create('camera')"
        >
          ＋ 新建 3D 镜头
        </button>
        <button
          class="control-btn"
          type="button"
          @click="create('nai-v5')"
        >
          ＋ 新建 V5 生图
        </button>
        <button
          class="control-btn"
          type="button"
          @click="create('gpt-image')"
        >
          ＋ 新建 GPT 生图
        </button>
      </template>
      <template v-if="!picker.point">
        <button
          v-for="slot in panelChoices"
          :key="slot.target.id + '/' + slot.panel.id"
          class="control-btn"
          type="button"
          :disabled="
            slot.locked || state?.busy || slot.panel.storyboardShot?.cameraId === picker.id
          "
          @click="setPanelShot(slot, picker.id)"
        >
          <span class="item-text">{{ model.itemTitle(slot.target) }} · 第 {{ slot.rank }} 格</span>
          <small class="tip-text">{{ panelChoiceLabel(slot, picker.id) }}</small>
        </button>
        <button
          v-for="choice in choices"
          :key="choice.other.id"
          class="control-btn"
          type="button"
          :disabled="!!choice.issue || state?.busy"
          @click="chooseTarget(choice.other)"
        >
          <span class="item-text">{{ model.itemTitle(choice.other) }}</span>
          <small class="tip-text">{{ choice.issue || model.itemMeta(choice.other) }}</small>
        </button>
        <p
          v-if="!choices.length && picker.port === 'input'"
          class="desc-text"
        >
          {{
            pickerSource?.kind === 'blocking' || pickerSource?.kind === 'camera'
              ? '从另一张站位图的右端拖线到这里。'
              : '先在画布添加图片或站位图，也可使用已出图的生图节点。'
          }}
        </p>
      </template>
    </div>
  </Popover>
  <Popover
    v-if="editing && editor"
    v-bind="editor"
    :label="editorTitle"
    @close="editor = undefined"
  >
    <div class="view--board-wires wire-heading">
      <strong class="emphasis-text">{{ editorTitle }}</strong>
      <p class="desc-text">
        {{ model.itemTitle(editing.source) }} → {{ model.itemTitle(editing.target) }}
      </p>
    </div>
    <fieldset
      class="view--board-wires field-group"
      :disabled="
        state?.busy ||
        editing.target.locked ||
        editorPanel?.locked ||
        ('recipe' in editing.target && isGenerating(editing.target))
      "
    >
      <p
        v-if="editorPanel"
        class="blocking-note desc-text"
      >
        画面跟随 3D 镜头，按第 {{ editorPanel.rank }} 格的形状裁切。拖入其他镜头可替换此连线。
      </p>
      <template v-else-if="editing.target.kind === 'blocking'">
        <p class="blocking-note desc-text">
          按角色编号比较两格。修改上一格只更新对照起点，本格站位保持独立。
        </p>
        <button
          class="wire-freeze control-btn"
          @click="disconnect({ wire: editing, isFreezeRequested: true })"
        >
          固定上一格
        </button>
      </template>
      <template v-else-if="editing.source.kind === 'camera'">
        <p class="blocking-note desc-text">
          生图时跟随镜头的取景和人物关系。固定后保留此刻的镜头和场景。
        </p>
        <button
          class="wire-freeze control-btn"
          @click="disconnect({ wire: editing, isFreezeRequested: true })"
        >
          固定当前镜头
        </button>
      </template>
      <template v-else-if="editing.target.kind === 'camera'">
        <p class="blocking-note desc-text">跟随站位图中的人物和阻挡物。固定后可独立调整镜头。</p>
        <button
          class="wire-freeze control-btn"
          @click="disconnect({ wire: editing, isFreezeRequested: true })"
        >
          固定当前站位
        </button>
      </template>
      <template v-else-if="editing.source.kind === 'blocking'">
        <p class="blocking-note desc-text">
          生成时跟随最新站位。固定后，这一格会保留当前布局并断开连线。
        </p>
        <button
          class="wire-freeze control-btn"
          @click="disconnect({ wire: editing, isFreezeRequested: true })"
        >
          固定当前站位
        </button>
      </template>
      <div
        v-else-if="editing.target.kind === 'nai-v5'"
        class="wire-purpose"
      >
        <button
          class="control-btn"
          :aria-pressed="'role' in editing.reference"
          @click="switchPurpose({ isBase: false })"
        >
          精确参考
        </button>
        <button
          class="control-btn"
          :aria-pressed="'noise' in editing.reference"
          @click="switchPurpose({ isBase: true })"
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
        class="wire-disconnect control-btn"
        @click="disconnect({ wire: editing })"
      >
        断开连线
      </button>
    </fieldset>
  </Popover>
</template>

<script lang="ts" setup>
/** 绘制画布节点间的连线和拖动预览，显示可以接收当前连接的端口。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import {
  allBoardItems,
  resolveBlocking,
  type BoardElement,
  type GptImageReference,
  type GptImageCard,
  type NaiV5Card,
  type NaiV5Reference,
  type NaiV5Recipe,
} from '@/shared/board/element'
import { editorFeedback, state, commandService } from '@/renderer/src/service/editor'
import { defaultBinding } from '@/shared/book/book-spreads'
import {
  hasWireOutput,
  portRadius,
  wireTarget as findWireTarget,
  type WirePort,
  referenceWireRoute,
  wireCurve,
  type BoardBox,
} from '@/renderer/src/service/board'
import { storyboardPorts, type StoryboardPort } from '@/renderer/src/service/storyboard'
import Popover from '@/renderer/src/component/Popover.vue'
import type { BoardItems, Point } from '@/renderer/src/hook/board'
import {
  defaultReference,
  isGenerating,
  matchesReference,
  outputAsset,
  referenceSource,
  roleLabels,
} from '@/renderer/src/service/agent'
import Img2imgOptions from '@/renderer/src/view/generation/Img2imgOptions.vue'
import BoardReferenceOptions from '@/renderer/src/view/card/BoardReferenceOptions.vue'

import RelationWire from './RelationWire.vue'

const props = defineProps<{
  model: BoardItems
  bounds: (item: BoardElement) => BoardBox
  world: (x: number, y: number) => Point
  zoom: number
  selected: ReadonlySet<string>
  visible: boolean
  focusEnabled: boolean
}>()
const emit = defineEmits<{
  dragging: [active: boolean]
  create: [kind: 'nai-v5' | 'gpt-image', source: BoardElement, point?: Point]
  continueShot: [source: BoardElement, point?: Point]
  addCamera: [source: BoardElement, point?: Point]
}>()
type Origin = { id: string; port: WirePort }
const drag = ref<
  Origin & {
    pointer: number
    start: Point
    moved: boolean
    end: Point
    target?: string
    panel?: StoryboardPort
  }
>()
const picker = ref<Origin & { x: number; y: number; point?: Point }>()
const pickerSource = computed(() =>
  props.model.items.value.find((item) => item.id === picker.value?.id),
)
const pickerTitle = computed(() => {
  if (pickerSource.value?.kind === 'camera' && picker.value?.port === 'input') return '选择站位图'
  if (
    pickerSource.value?.kind === 'camera' &&
    pickerSource.value.blocking &&
    'sourceCardId' in pickerSource.value.blocking
  )
    return '沿用机位、连接画格或生图节点'
  if (pickerSource.value?.kind === 'camera') return '连接分镜画格或生图节点'
  if (pickerSource.value?.kind === 'blocking') {
    return picker.value?.port === 'input' ? '选择上一格站位图' : '连接下一格、3D 镜头或生图节点'
  }
  return picker.value?.port === 'output' ? '连接到生图节点' : '选择参考图、站位图或 3D 镜头'
})
const plans = computed(() => {
  const project = props.model.project.value
  const all = project ? allBoardItems(project) : []
  return new Map(all.filter((item) => item.kind === 'blocking').map((item) => [item.id, item]))
})
const wireTarget = (origin: BoardElement, other: BoardElement, side: WirePort) => {
  return findWireTarget({ origin, other, port: side, plans: plans.value })
}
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
  // 本地偏好不可用时仍可依靠素材和裁切范围匹配。
}
const editor = ref<{ key: string; x: number; y: number }>()
const hoveredWire = ref<string>()
const focusedWire = ref<string>()
let capture: Element | undefined

const port = ({ item, isOutput }: { item: BoardElement; isOutput: boolean }): Point => {
  const box = props.bounds(item)
  return [box.x + (isOutput ? box.width : 0), box.y + box.height / 2]
}
const openEditor = (event: MouseEvent, key: string) => {
  picker.value = undefined
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  editor.value = { key, x: rect.left, y: rect.bottom }
}
const storyboards = computed(() => {
  const direction = (props.model.project.value?.binding ?? defaultBinding).direction
  const pages = new Map<string, ReturnType<typeof storyboardPorts>>()
  for (const item of props.model.items.value) {
    if (item.kind !== 'page') {
      continue
    }
    const page = props.model.pageById(item.pageId)
    if (page?.storyboard) {
      pages.set(
        item.id,
        storyboardPorts({ target: item, page, box: props.bounds(item), direction }),
      )
    }
  }
  return pages
})
const panelChoices = computed(() =>
  pickerSource.value?.kind === 'camera' && picker.value?.port === 'output'
    ? [...storyboards.value.values()].flatMap((entry) => entry.ports)
    : [],
)
const panelChoiceLabel = (slot: StoryboardPort, cameraId: string) => {
  if (slot.locked) return '已锁定'
  if (slot.panel.storyboardShot?.cameraId === cameraId) return '已连接'
  return slot.panel.storyboardShot ? '替换镜头' : '连接镜头'
}
const setPanelShot = async (slot: StoryboardPort, cameraId?: string) => {
  picker.value = undefined
  if (state.value?.busy) return
  if (slot.locked) {
    editorFeedback.notify('请先解锁分镜稿和画格')
    return
  }
  const old = slot.panel.storyboardShot
  if (cameraId && old?.cameraId === cameraId) {
    editorFeedback.notify('该镜头已连接第 ' + slot.rank + ' 格')
    return
  }
  const operationResult = await commandService.execute({
    type: 'layer.update',
    pageId: slot.target.pageId,
    id: slot.panel.id,
    patch: { storyboardShot: cameraId ? { cameraId, subjectsOnly: old?.subjectsOnly } : null },
  })
  const message = old ? '已换用新镜头' : '已连接镜头'
  if (operationResult.success) {
    editorFeedback.notifyUndo('第 ' + slot.rank + ' 格' + (cameraId ? message : '已断开镜头'))
  }
}
type Link =
  | { sourceCardId: string; panelPort: StoryboardPort }
  | GptImageReference
  | NaiV5Reference
  | NonNullable<NaiV5Recipe['img2img']>
  | Extract<import('@/shared/blocking/scene-blocking').BlockingLink, { sourceCardId: string }>
const wireKey = (id: string, reference: Link) => {
  if ('panelPort' in reference) return id + '/panel/' + reference.panelPort.panel.id
  if (!('assetId' in reference)) {
    return id + '/blocking/' + reference.sourceCardId
  }
  const key = [id, reference.assetId, reference.viewId].join('/')
  return 'noise' in reference ? key + '/base' : key
}
const cardBounds = computed(() => props.model.items.value.map((item) => props.bounds(item)))
const wires = computed(() => {
  const items = props.model.items.value
  const occupied = [...cardBounds.value]
  return items.flatMap((target) => {
    if (
      !('recipe' in target) &&
      target.kind !== 'blocking' &&
      target.kind !== 'camera' &&
      target.kind !== 'page'
    ) {
      return []
    }
    const links: Link[] = 'recipe' in target ? [...target.recipe.references] : []
    if (target.kind === 'nai-v5' && target.recipe.img2img) {
      links.push(target.recipe.img2img)
    }
    if (target.kind === 'page') {
      for (const panelPort of storyboards.value.get(target.id)?.ports ?? []) {
        const shot = panelPort.panel.storyboardShot
        if (shot) {
          links.push({ sourceCardId: shot.cameraId, panelPort })
        }
      }
    } else {
      const plan = target.kind === 'blocking' ? target.previous : target.blocking
      if (plan && 'sourceCardId' in plan) {
        links.push(plan)
      }
    }
    const connected = links.flatMap((reference, index) => {
      const sourceKey = wireKey(target.id, reference)
      const key = sourceKey + ':' + index
      let source: BoardElement | undefined
      if ('panelPort' in reference) {
        source = items.find((item) => item.kind === 'camera' && item.id === reference.sourceCardId)
      } else if (!('assetId' in reference)) {
        source = items.find(
          (item) =>
            (item.kind === 'blocking' || item.kind === 'camera') &&
            item.id === reference.sourceCardId,
        )
      } else if ('recipe' in target) {
        source = referenceSource({
          items,
          target,
          reference,
          preferredId: chosenSources.get(sourceKey),
        })
      }
      if (!source) {
        return []
      }
      return [{ key, source, target, reference, index }]
    })
    return connected.map((wire) => {
      const shared = connected.filter((other) => other.source.id === wire.source.id)
      const offset = (shared.indexOf(wire) - (shared.length - 1) / 2) * 34
      const route = referenceWireRoute({
        source: props.bounds(wire.source),
        target:
          'panelPort' in wire.reference ? wire.reference.panelPort.anchor : props.bounds(target),
        lane: offset,
        occupied,
      })
      if (route.detour) {
        occupied.push(route.detour)
      }
      return { ...wire, ...route }
    })
  })
})
const editing = computed(() => wires.value.find((wire) => wire.key === editor.value?.key))
const editorPanel = computed(() =>
  editing.value && 'panelPort' in editing.value.reference
    ? editing.value.reference.panelPort
    : undefined,
)
const editorTitle = computed(() => {
  if (editorPanel.value) return '分镜稿 · 第 ' + editorPanel.value.rank + ' 格'
  if (editing.value?.source.kind === 'camera') return '3D 镜头连线'
  if (editing.value?.target.kind === 'camera') return '取景站位'
  if (editing.value?.target.kind === 'blocking') return '前后格对照'
  return editing.value?.source.kind === 'blocking' ? '站位连线' : '参考连线'
})
watch(
  () => props.visible,
  (visible) => {
    if (visible) return
    hoveredWire.value = undefined
    focusedWire.value = undefined
    editor.value = undefined
  },
)
const visibleWires = computed(() => {
  if (!props.visible) return []
  const hot = hoveredWire.value ?? focusedWire.value
  return wires.value.map((wire) => {
    const isEditingWire = editing.value?.key === wire.key
    const isInspecting = !drag.value && hot === wire.key
    const isActive =
      isEditingWire ||
      (props.focusEnabled &&
        (props.selected.has(wire.source.id) || props.selected.has(wire.target.id)))
    return { ...wire, active: isActive, editingWire: isEditingWire, inspecting: isInspecting }
  })
})
const dragOrigin = computed(() => {
  const id = drag.value?.id
  return id ? props.model.items.value.find((item) => item.id === id) : undefined
})
const panelHighlight = computed(() => {
  if (drag.value) return drag.value.panel
  const wire = visibleWires.value.find((wire) => wire.editingWire || wire.inspecting)
  return wire && 'panelPort' in wire.reference ? wire.reference.panelPort : undefined
})

const detours = () => {
  if (!props.visible) return []
  return wires.value.flatMap((wire) => (wire.detour ? [wire.detour] : []))
}

const preview = computed(() => {
  const gesture = drag.value
  const origin = dragOrigin.value
  if (!origin || !gesture?.moved) return
  const target = props.model.items.value.find((item) => item.id === gesture.target)
  if (target) {
    const [source, sink] = gesture.port === 'output' ? [origin, target] : [target, origin]
    return referenceWireRoute({
      source: props.bounds(source),
      target: gesture.panel?.anchor ?? props.bounds(sink),
      lane: 0,
      occupied: [...cardBounds.value, ...detours()],
    }).path
  }
  const isOutput = gesture.port === 'output'
  const [sourceX, sourceY] = isOutput ? port({ item: origin, isOutput }) : gesture.end
  const [targetX, targetY] = isOutput ? gesture.end : port({ item: origin, isOutput })
  return wireCurve({ sourceX, sourceY, targetX, targetY }).path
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
const save = (
  target: NaiV5Card,
  references: NaiV5Reference[],
  img2img: NaiV5Recipe['img2img'] | null = target.recipe.img2img,
) => {
  return commandService.execute({
    type: 'board.item.update',
    boardId: props.model.boardId,
    id: target.id,
    patch: { recipe: { ...target.recipe, references, img2img: img2img ?? undefined } },
  })
}
const saveGpt = (target: GptImageCard, references: GptImageReference[]) => {
  return commandService.execute({
    type: 'board.item.update',
    boardId: props.model.boardId,
    id: target.id,
    patch: { gptRecipe: { references } },
  })
}
type Wire = (typeof wires.value)[number]
const wireName = (wire: Wire) => {
  if ('panelPort' in wire.reference) return '分镜 · 第 ' + wire.reference.panelPort.rank + ' 格'
  if (wire.target.kind === 'blocking') return '前后格'
  const ref = wire.reference
  if (!('assetId' in ref)) return wire.source.kind === 'camera' ? '3D 镜头' : '站位图'
  if ('role' in ref) return roleLabels[ref.role] + ' · ' + ref.strength.toFixed(2)
  if ('noise' in ref) return '图生图 · ' + ref.strength.toFixed(2)
  return '参考图'
}
let pressed: { key: string; x: number; y: number; id: number } | undefined
const pressWire = (event: PointerEvent, wire: Wire) => {
  if (event.button !== 0 || !event.isPrimary) {
    return
  }
  pressed = { key: wire.key, x: event.clientX, y: event.clientY, id: event.pointerId }
  ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
}
const trackWire = (event: PointerEvent) => {
  if (
    pressed?.id === event.pointerId &&
    Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >= 5
  ) {
    pressed = undefined
  }
}
const releaseWire = (event: PointerEvent, wire: Wire) => {
  trackWire(event)
  if (pressed?.id === event.pointerId && pressed.key === wire.key) {
    picker.value = undefined
    editor.value = { key: wire.key, x: event.clientX, y: event.clientY }
  }
  pressed = undefined
}
const disconnect = ({
  wire,
  isFreezeRequested = false,
}: {
  wire: Wire
  isFreezeRequested?: boolean
}) => {
  if (
    state.value?.busy ||
    wire.target.locked ||
    ('recipe' in wire.target && isGenerating(wire.target))
  ) {
    return
  }
  editor.value = undefined
  if ('panelPort' in wire.reference) {
    void setPanelShot(wire.reference.panelPort)
    return
  }
  if (wire.target.kind === 'blocking' && wire.source.kind === 'blocking') {
    void commandService.execute({
      type: 'board.item.update',
      boardId: props.model.boardId,
      id: wire.target.id,
      patch: { previous: isFreezeRequested ? { snapshot: wire.source.layout } : null },
    })
    return
  }
  if (!('assetId' in wire.reference) && state.value) {
    const layout = resolveBlocking(state.value.project, wire.reference)
    if (isFreezeRequested && !layout) return
    void commandService.execute({
      type: 'board.item.update',
      boardId: props.model.boardId,
      id: wire.target.id,
      patch: {
        blocking:
          isFreezeRequested && layout
            ? {
                snapshot: layout,
                sceneGuide: wire.reference.sceneGuide,
              }
            : null,
      },
    })
    return
  }
  if (!('recipe' in wire.target)) return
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
const patchReference = (patch: Partial<NaiV5Reference>) => {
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
const changeBase = (patch: Partial<NonNullable<NaiV5Recipe['img2img']>>) => {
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
const switchPurpose = async ({ isBase }: { isBase: boolean }) => {
  const wire = editing.value
  if (
    !wire ||
    wire.target.kind !== 'nai-v5' ||
    !('assetId' in wire.reference) ||
    !editor.value ||
    isGenerating(wire.target) ||
    state.value?.busy ||
    isBase === 'noise' in wire.reference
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
  if (isBase) {
    next = { assetId, viewId, sourceCardId: wire.source.id, strength: 0.7, noise: 0 }
    references.splice(wire.index, 1)
    await save(wire.target, references, next)
  } else {
    const existing = references.find((ref) => ref.assetId === assetId && ref.viewId === viewId)
    if (!existing && references.length >= 6) {
      editorFeedback.notify('最多可连接 6 张参考图')
      return
    }
    const reference = {
      ...(existing ?? defaultReference(asset, viewId)),
      sourceCardId: wire.source.id,
    }
    next = reference
    if (existing) {
      references[references.indexOf(existing)] = reference
    } else {
      references.push(reference)
    }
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
const canStart = (item: BoardElement, side: WirePort) => {
  if (item.kind === 'blocking' || item.kind === 'camera') return side === 'output' || !item.locked
  return side === 'output'
    ? hasWireOutput(item)
    : 'recipe' in item && !item.locked && !isGenerating(item)
}
const choose = (event: MouseEvent, item: BoardElement, side: WirePort) => {
  if (state.value?.busy || !canStart(item, side)) return
  const rect = (event.currentTarget as Element).getBoundingClientRect()
  editor.value = undefined
  picker.value = { id: item.id, port: side, x: rect.left, y: rect.bottom }
}
const create = (kind: 'gpt-image' | 'nai-v5' | 'blocking' | 'camera') => {
  const choice = picker.value
  const source = props.model.items.value.find((item) => item.id === choice?.id)
  picker.value = undefined
  if (choice?.port !== 'output' || !source || !hasWireOutput(source) || state.value?.busy) return
  if (kind === 'blocking') {
    emit('continueShot', source, choice.point)
  } else if (kind === 'camera') {
    emit('addCamera', source, choice.point)
  } else {
    emit('create', kind, source, choice.point)
  }
}
const start = (event: PointerEvent, item: BoardElement, side: WirePort) => {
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
const escape = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.stopPropagation()
    cancel()
  }
}
const cancelPointer = (event: Event) => {
  if ((event as PointerEvent).pointerId === drag.value?.pointer) {
    cancel()
  }
}
const cancel = () => {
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
const locate = (event: PointerEvent, origin: BoardElement, side: WirePort) => {
  const element = document.elementFromPoint(event.clientX, event.clientY)
  const stage = capture?.closest('.board-stage')
  if (!stage || !element || !stage.contains(element)) return {}
  const items = props.model.items.value
  const card = element.closest<HTMLElement>('[data-element-id]')
  if (card) return { other: items.find((item) => item.id === card.dataset.elementId) }
  if (element !== stage && !element.matches('.board-camera')) return {}
  const point = props.world(event.clientX, event.clientY)
  let nearest: BoardElement | undefined
  let radius = portRadius / props.zoom
  for (const item of items) {
    const pair = wireTarget(origin, item, side)
    if (!pair || pair.issue) {
      continue
    }
    const anchor = port({ item, isOutput: side === 'input' })
    const distance = Math.hypot(anchor[0] - point[0], anchor[1] - point[1])
    if (distance < radius) {
      nearest = item
      radius = distance
    }
  }
  return { other: nearest, blank: !nearest }
}
const move = (event: PointerEvent) => {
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
  gesture.panel =
    other && origin.kind === 'camera' && gesture.port === 'output'
      ? storyboards.value.get(other.id)?.at(props.world(event.clientX, event.clientY))
      : undefined
  gesture.target =
    (pair && !pair.issue) || (gesture.panel && !gesture.panel.locked) ? other?.id : undefined
  gesture.end =
    other && gesture.target
      ? port({ item: other, isOutput: gesture.port === 'input' })
      : props.world(event.clientX, event.clientY)
}
const drop = (event: PointerEvent) => {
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
  if (gesture.panel) {
    void setPanelShot(gesture.panel, origin.id)
    return
  }
  if (
    other &&
    origin.kind === 'camera' &&
    gesture.port === 'output' &&
    storyboards.value.has(other.id)
  ) {
    editorFeedback.notify('请把镜头连线拖到分镜稿的画格内')
    return
  }
  if (other) {
    void connect(origin, other, gesture.port)
  }
}
const connect = async (origin: BoardElement, other: BoardElement, side: WirePort) => {
  picker.value = undefined
  if (state.value?.busy) return
  const pair = wireTarget(origin, other, side)
  if (!pair || pair.issue) {
    editorFeedback.notify(
      pair?.issue ?? (side === 'output' ? '请选择生图节点' : '请选择参考图或站位图'),
    )
    return
  }
  const { source, target } = pair
  if (target.kind === 'blocking') {
    await commandService.execute({
      type: 'board.item.update',
      boardId: props.model.boardId,
      id: target.id,
      patch: { previous: { sourceCardId: source.id } },
    })
    return
  }
  if (source.kind === 'blocking' || source.kind === 'camera' || target.kind === 'camera') {
    await commandService.execute({
      type: 'board.item.update',
      boardId: props.model.boardId,
      id: target.id,
      patch: { blocking: { sourceCardId: source.id } },
    })
    return
  }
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
const chooseTarget = (other: BoardElement) => {
  const choice = picker.value
  const origin = props.model.items.value.find((item) => item.id === choice?.id)
  if (choice && origin) {
    void connect(origin, other, choice.port)
  }
}
/** 连线候选只在手势有效时标记端口方向，避免把悬停样式留给不可用的目标。 */
const targetClass = (item: BoardElement) => {
  const gesture = drag.value
  if (!gesture?.moved) return {}
  const isOrigin = gesture.id === item.id
  const isTarget = gesture.target === item.id
  const origin = dragOrigin.value
  const pair = !isOrigin && !isTarget && origin ? wireTarget(origin, item, gesture.port) : undefined
  const isCandidate = !!pair && !pair.issue
  const isAvailable = isOrigin || isTarget || isCandidate
  const isInput = isOrigin ? gesture.port === 'input' : gesture.port === 'output'
  return {
    'is-wire-origin': isOrigin,
    'is-wire-snap-target': isTarget,
    'is-wire-candidate': isCandidate,
    'is-wire-unavailable': !isAvailable,
    'is-wire-input': isAvailable && isInput,
    'is-wire-output': isAvailable && !isInput,
  }
}

const minimapEdges = computed(() => {
  if (!props.visible) return ''
  const center = (item: BoardElement) => {
    const box = props.bounds(item)
    return `${box.x + box.width / 2} ${box.y + box.height / 2}`
  }
  return wires.value.map(({ source, target }) => `M${center(source)}L${center(target)}`).join(' ')
})
defineExpose({ start, choose, targetClass, detours, minimapEdges })
</script>

<style lang="less" scoped>
:where(.view--board-wires) {
  &.storyboard-drop {
    position: absolute;
    z-index: 100002;
    overflow: hidden;
    fill: currentcolor;
    fill-opacity: 0.18;
    stroke: currentcolor;
    stroke-width: calc(2px * var(--board-tool-scale));
    color: var(--board-selection);
    pointer-events: none;
  }

  &.storyboard-drop.is-locked {
    color: #e39758;
  }

  &.board-wires {
    --color-wire: #8da5ff;
    --color-wire-idle: #6c6c6c;
    --color-wire-active: #8fa3f0;
    --color-wire-hover: #a9b9ff;
    --color-wire-flow: #c9d4ff;
    --color-wire-flow-tail: #b9a2ff;
    --wire-idle-opacity: 0.42;
    --ease-out: cubic-bezier(0.2, 0.78, 0.2, 1);

    position: absolute;
    inset: 0;
    width: 1px;
    height: 1px;
    overflow: visible;
    fill: none;
    pointer-events: none;
  }

  .wire-hit {
    stroke: transparent;
    stroke-width: calc(12px * var(--board-tool-scale));
    cursor: pointer;
    pointer-events: stroke;
  }

  &.wire-preview .wire-line {
    stroke: var(--color-wire);
    stroke-width: calc(1px * var(--board-tool-scale));
    stroke-opacity: var(--wire-idle-opacity);
  }

  &.wire-choices {
    display: grid;
    gap: 5px;
    margin-top: 10px;
  }

  &.wire-choices .control-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-align: start;
  }

  &.wire-choices .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  &.wire-choices .tip-text,
  &.wire-choices .desc-text {
    color: var(--text-muted);
  }

  &.wire-label {
    position: absolute;
    z-index: 100001;
    min-height: 22px;
    padding: 2px 8px;
    border: 1px solid color-mix(in srgb, var(--board-selection) 44%, var(--surface));
    border-radius: 12px;
    background: var(--surface);
    box-shadow: 0 2px 9px #0004;
    font-size: 11px;
    color: var(--text);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    opacity: 0;
    transform: translate(-50%, -50%) scale(var(--board-tool-scale));
    pointer-events: none;
    transition: opacity var(--motion-fast);
  }

  &.wire-label.is-visible {
    opacity: 1;
    pointer-events: auto;
  }

  &.wire-label.is-wiring,
  &.board-wires.is-wiring .wire-hit {
    pointer-events: none;
  }

  &.wire-heading {
    padding-bottom: 12px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--line);
  }

  &.wire-heading .desc-text {
    margin-top: 5px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .wire-purpose {
    display: flex;
    gap: 4px;
    margin-bottom: 12px;
  }

  .wire-purpose .control-btn {
    flex: 1;
  }

  .wire-purpose .control-btn[aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--accent);
  }

  .blocking-note {
    color: var(--text-muted);
    line-height: 1.6;
  }

  .wire-freeze {
    width: 100%;
    margin-top: 10px;
  }

  .wire-disconnect {
    width: 100%;
    margin-top: 14px;
    border-color: #62404a;
    background: #36292e;
    color: #e9b3bf;
  }
}
</style>
