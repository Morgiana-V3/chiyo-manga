<template>
  <article
    class="view--board-card board-card"
    :class="{
      'is-editing': editing,
      'is-page': item.kind === 'page',
      'is-note': item.kind === 'text' && !!item.note,
      'is-resolved': item.kind === 'text' && item.note?.done,
      'is-portal': item.kind === 'portal',
      'is-selected': selected,
      'is-flashing': flashing,
    }"
    :data-element-id="item.id"
    :data-empty-image="item.kind === 'image' && !item.assetId ? '' : undefined"
    :style="[
      boxStyle(bounds),
      { zIndex: editing ? 100001 : item.z },
      item.kind === 'portal' && portalStyle,
    ]"
    @pointerdown.left="moveCard"
    @dragstart.prevent
    @dblclick.stop="emit('open', true)"
    @contextmenu.stop="emit('menu', $event)"
  >
    <div
      class="board-item-label"
      :style="{ '--label-scale': labelScale }"
    >
      <button
        v-if="item.kind === 'portal'"
        class="portal-jump control-btn"
        type="button"
        :aria-label="portalAction"
        :data-tooltip="portalAction"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="emit('open', true)"
      >
        <SquareArrowOutUpRight
          :size="14"
          aria-hidden="true"
        />
      </button>
      <component
        :is="item.kind === 'text' && item.note ? StickyNote : icons[item.kind]"
        v-else-if="!('recipe' in item)"
        :size="14"
        aria-hidden="true"
      />
      <BoardToolIcons
        v-else
        :name="item.kind === 'gpt-image' ? 'gpt' : 'vfive'"
      />
      <input
        v-if="field === 'title'"
        ref="input"
        v-model="draft"
        spellcheck="false"
        class="board-title-input field-input"
        aria-label="元素名称"
        maxlength="200"
        @blur="finish({ isSaveRequested: true })"
        @keydown.enter.stop="finishOnKey({ event: $event, isSaveRequested: true })"
        @keydown.esc.stop="finishOnKey({ event: $event, isSaveRequested: false })"
        @dblclick.stop
      />
      <button
        v-else
        type="button"
        class="board-item-name control-btn"
        :title="title"
        :aria-pressed="selected"
        tabindex="-1"
        @dblclick.stop="startEditing('title')"
        @keydown.enter.stop.prevent="emit('open', true)"
      >
        {{ title }}
      </button>
      <button
        v-if="item.locked || item.kind === 'page'"
        class="icon-button card-lock control-btn"
        :class="{ 'is-locked': item.locked }"
        :aria-label="item.locked ? '解锁' : '锁定'"
        :title="item.locked ? '解锁' : '锁定'"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="emit('toggleLock')"
      >
        <component
          :is="item.locked ? LockKeyhole : UnlockKeyhole"
          :size="14"
        />
      </button>
      <span
        v-if="target && field !== 'title' && bounds.width * zoom >= 115"
        class="board-item-meta item-text"
        :title="target.page.name + ' · ' + target.panel.name"
        >{{ pageNumbers.get(target.page.id)?.folio ?? target.page.name }} ·
        {{ target.panel.name }}</span
      >
      <span
        v-if="'recipe' in item && isGenerating(item)"
        class="vfive-busy-dot item-text"
        aria-hidden="true"
      />
      <span
        v-if="pageMark && field !== 'title' && bounds.width * zoom >= 100"
        class="board-item-meta item-text"
        >{{ pageMark }}</span
      >
      <span
        v-else-if="
          !(item.kind === 'text' && item.note) &&
          !('recipe' in item) &&
          field !== 'title' &&
          bounds.width * zoom >= 150 &&
          meta
        "
        class="board-item-meta item-text"
        >{{ meta }}</span
      >
    </div>
    <div class="board-artwork">
      <PortalPreview
        v-if="item.kind === 'portal'"
        :target="item.target"
      />
      <template v-else-if="item.kind === 'image'">
        <ReferenceCropPreview
          v-if="crop && asset"
          :asset="asset!"
          :crop="crop!"
          :label="title"
        />
        <img
          v-else-if="item.assetId"
          class="media-img"
          :width="thumbnailSize(item.assetId)?.width"
          :height="thumbnailSize(item.assetId)?.height"
          :src="assetUrl(item.assetId)"
          :alt="title"
          draggable="false"
        />
        <div
          v-else
          class="board-empty-image"
        >
          <button
            type="button"
            class="board-image-upload control-btn"
            :disabled="state?.busy"
            @click.stop="emit('open', false)"
            @dblclick.stop
          >
            <ImageUp
              :size="26"
              :stroke-width="1.5"
            />
            点击上传图片
          </button>
          <small class="tip-text">或拖入本地文件 / 素材</small>
        </div>
      </template>
      <BoardReviewCard
        v-else-if="item.kind === 'review'"
        :card="item"
        :width="bounds.width"
        :board-id="boardId"
        :interactive="resizable"
        @locate="emit('locateNote')"
        @ask="emit('reviewAi')"
        @select="emit('select')"
      />
      <CameraCardView
        v-else-if="item.kind === 'camera'"
        :card="item"
        :board-id="boardId"
        :selected="selected"
        :interactive="resizable && !item.locked && !state?.busy"
        :zoom="zoom"
        :preview="
          item.blocking && 'sourceCardId' in item.blocking
            ? blockingPreviews.get(item.blocking.sourceCardId)
            : undefined
        "
        @preview="emit('previewBlocking', $event)"
        @open="emit('open', true)"
      />
      <BlockingMap
        v-else-if="item.kind === 'blocking'"
        :layout="pendingLayout ?? item.layout"
        :lens="planLens"
        :previous="previous"
        :interactive="resizable && !item.locked && !state?.busy"
        :active="selected && !obstacleTool ? activeActor : undefined"
        :drawing="!!obstacleTool && !obstacleTool.id"
        :active-obstacle="obstacleTool?.id"
        @select="selectActor"
        @obstacle="selectObstacle"
        @cancel-draw="emit('obstacle')"
        @preview="emit('previewBlocking', $event)"
        @change="updateBlocking"
      />
      <template v-else-if="item.kind === 'text'">
        <BoardNoteBar
          v-if="item.note"
          :id="item.id"
          :board-id="boardId"
          :note="item.note"
          :locked="item.locked"
          :editing="field === 'text'"
          @locate="emit('locateNote')"
        />
        <textarea
          v-if="field === 'text'"
          ref="input"
          v-model="draft"
          spellcheck="false"
          class="board-text-editor memo-input"
          :aria-label="item.note ? '备注内容' : '文字内容'"
          maxlength="4000"
          @wheel="scrollText"
          @blur="finish({ isSaveRequested: true })"
          @keydown.ctrl.enter.stop="finishOnKey({ event: $event, isSaveRequested: true })"
          @keydown.esc.stop="finishOnKey({ event: $event, isSaveRequested: false })"
          @dblclick.stop
        />
        <p
          v-else
          class="board-text desc-text"
          @wheel="scrollText"
        >
          {{ item.text || (item.note ? '双击写下要改的地方' : '双击输入文字') }}
        </p>
      </template>
      <BoardV5Artwork
        v-else-if="'recipe' in item"
        :card="item"
        :preview="
          item.blocking && 'sourceCardId' in item.blocking
            ? blockingPreviews.get(item.blocking.sourceCardId)
            : undefined
        "
      />
      <BoardCompositionEditor
        v-else-if="item.kind === 'page' && editing && page"
        :key="item.pageId"
        ref="editor"
        :page-id="item.pageId"
        :width="bounds.width"
        :height="bounds.height"
        :board-zoom="zoom"
        :toolbar-host="compositionToolbar"
        :layers-open="layersOpen"
        @lock="emit('toggleLock')"
        @focus-mode="emit('focusMode')"
        @frame="emit('frame', $event)"
        @close="emit('close')"
        @toggle-layers="emit('toggleLayers')"
      />
      <svg
        v-else-if="item.kind === 'page' && page"
        class="vector-img"
        :viewBox="`0 0 ${page!.width} ${page!.height}`"
      >
        <rect
          :width="page!.width"
          :height="page!.height"
          fill="#ffffff"
        />
        <ArtworkSurface
          :layers="resolvedArtwork(page!, state?.project.assets ?? [], 'final')"
          :storyboard-view="page.storyboard ? 'edit' : undefined"
        />
        <text
          v-if="page.storyboard && !page.layers.length"
          class="vector-text"
          x="50%"
          y="50%"
          fill="#657985"
          text-anchor="middle"
          :font-size="page.width / 26"
          pointer-events="none"
        >
          双击绘制画格 · 拖入 3D 镜头
        </text>
        <LayerOutline
          v-if="inspected"
          :page="page"
          :layer="inspected"
          :zoom="zoom * Math.min(bounds.width / page.width, bounds.height / page.height)"
          :transform="`translate(${inspected.x} ${inspected.y}) rotate(${inspected.rotation} ${inspected.width / 2} ${inspected.height / 2})`"
        />
      </svg>
    </div>
    <button
      v-for="side in ports"
      :key="side"
      type="button"
      class="wire-port control-btn"
      :class="{ 'input-port': side === 'input', 'output-port': side === 'output' }"
      :style="{
        '--port-radius': portRadius + 'px',
        '--port-x': (hoverPort?.side === side ? hoverPort.x : 0) + 'px',
        '--port-y': (hoverPort?.side === side ? hoverPort.y : 0) + 'px',
      }"
      :disabled="
        state?.busy ||
        (side === 'input' && (item.locked || ('recipe' in item && isGenerating(item))))
      "
      :aria-label="title + '：' + portLabel(side)"
      :title="portLabel(side)"
      @pointermove="trackPort($event, side)"
      @pointerleave="hoverPort = undefined"
      @pointerdown.left.stop.prevent="emit('wire', $event, side)"
      @click.stop="activatePort($event, side)"
      @dblclick.stop
    >
      <svg
        class="wire-port-icon vector-img"
        viewBox="0 0 20 20"
        width="18"
        height="18"
        aria-hidden="true"
      >
        <circle
          cx="10"
          cy="10"
          r="8.7"
          fill="transparent"
          stroke="currentColor"
          stroke-width="1.2"
        />
        <path
          :d="side === 'input' ? 'M5 10h8m-3-3 3 3-3 3' : 'M6.3 10h7.4M10 6.3v7.4'"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
        />
      </svg>
    </button>
    <div
      v-if="resizable && !item.locked && !editing"
      class="board-resizer"
      aria-hidden="true"
      @pointerdown.left.stop="emit('capture', $event, 'resize')"
    />
  </article>
</template>

<script lang="ts" setup>
/** 装配画布节点的标题、内容和操作区域，转交选中、拖动、缩放与连接请求。 */
import { computed, ref, nextTick } from 'vue'
import {
  LockKeyhole,
  StickyNote,
  MapPin,
  Camera,
  ClipboardCheck,
  UnlockKeyhole,
  ImageUp,
  Image as ImageIcon,
  Type,
  PanelsTopLeft,
  SquareArrowOutUpRight,
} from 'lucide-vue-next'

import { thumbnailSize, assetUrl, state, commandService } from '@/renderer/src/service/editor'
import { pageNumbers } from '@/renderer/src/store/workspace'
import { linkedStageCameras } from '@/shared/stage/stage-shots'
import type { BlockingLayout } from '@/shared/blocking/scene-blocking'
import type { Asset, Page } from '@/shared/model'
import { findTargetPanel, isGenerationCard, resolveBlocking } from '@/shared/board/element'
import { portalInset, portalCaption, resolvePortal } from '@/shared/board/board-portals'
import { isLayerVisible, resolvedArtwork } from '@/shared/layer/layers'
import { isGenerating } from '@/renderer/src/service/agent'
import type { CanvasItem } from '@/renderer/src/hook/board'
import {
  hasWireOutput,
  magneticOffset,
  portRadius,
  type WirePort,
  boxStyle,
  type BoardBox,
} from '@/renderer/src/service/board'
import { composition } from '@/renderer/src/store/composition-context'
import LayerOutline from '@/renderer/src/view/layer/LayerOutline.vue'
import ArtworkSurface from '@/renderer/src/view/layer/ArtworkSurface.vue'
import ReferenceCropPreview from '@/renderer/src/view/asset/ReferenceCropPreview.vue'
import BoardCompositionEditor from '@/renderer/src/view/composition/BoardCompositionEditor.vue'
import BoardToolIcons from '@/renderer/src/view/board/BoardToolIcons.vue'
import BlockingMap from '@/renderer/src/view/blocking/BlockingMap.vue'

import BoardReviewCard from './BoardReviewCard.vue'
import BoardNoteBar from './BoardNoteBar.vue'
import PortalPreview from './PortalPreview.vue'
import BoardV5Artwork from './BoardV5Artwork.vue'
import CameraCardView from './CameraCardView.vue'

const props = defineProps<{
  item: CanvasItem
  boardId?: string
  bounds: BoardBox
  zoom: number
  title: string
  meta?: string
  crop?: NonNullable<Asset['referenceViews']>[number]
  asset?: Asset
  page?: Page
  notePanel?: string
  selected: boolean
  flashing: boolean
  editing: boolean
  resizable: boolean
  blockingPreviews: ReadonlyMap<string, BlockingLayout>
  obstacleTool?: { id?: number }
  compositionToolbar?: HTMLElement
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  capture: [event: PointerEvent, mode: 'move' | 'resize']
  menu: [event: MouseEvent]
  open: [focus: boolean]
  select: []
  locateNote: []
  reviewAi: []
  close: []
  toggleLock: []
  wire: [event: PointerEvent, port: WirePort]
  chooseWire: [event: MouseEvent, port: WirePort]
  previewBlocking: [layout?: BlockingLayout]
  obstacle: [id?: number]
  focusMode: []
  frame: [actual?: boolean]
  toggleLayers: []
}>()
const inspected = computed(() => {
  const p = props.page
  if (p && !props.editing && props.notePanel)
    return p.layers.find(
      (l) => l.kind === 'panel' && l.id === props.notePanel && isLayerVisible(p.layers, l),
    )
  if (!props.layersOpen || !p || props.editing || composition.inspectPage !== p.id) return
  const layer = p.layers.find((l) => l.id === state.value?.project.selectedId)
  return layer && isLayerVisible(p.layers, layer) ? layer : undefined
})
const editor = ref<InstanceType<typeof BoardCompositionEditor>>()
const ports = computed(() => {
  const sides: WirePort[] = []
  if ('recipe' in props.item || props.item.kind === 'blocking' || props.item.kind === 'camera') {
    sides.push('input')
  }
  if (hasWireOutput(props.item)) {
    sides.push('output')
  }
  return sides
})
const hoverPort = ref<{ side: WirePort; x: number; y: number }>()
const trackPort = (event: PointerEvent, side: WirePort) => {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const offset = magneticOffset(
    event.clientX - rect.left - rect.width / 2,
    event.clientY - rect.top - rect.height / 2,
  )
  hoverPort.value = { side, ...offset }
}
const target = computed(() =>
  state.value && isGenerationCard(props.item)
    ? findTargetPanel(state.value.project, props.item.targetPanel)
    : undefined,
)
const icons = {
  image: ImageIcon,
  text: Type,
  page: PanelsTopLeft,
  blocking: MapPin,
  camera: Camera,
  review: ClipboardCheck,
}
const activeActor = ref<number>()
const previous = computed(() => {
  const card = props.item
  if (card.kind !== 'blocking' || !card.previous || !state.value) return undefined
  if ('sourceCardId' in card.previous) {
    const preview = props.blockingPreviews.get(card.previous.sourceCardId)
    if (preview) return preview
  }
  return resolveBlocking(state.value.project, card.previous)
})
const portLabel = (side: WirePort) => {
  if (props.item.kind === 'camera')
    return side === 'input' ? '选择站位图' : '连接到分镜画格或生图节点'
  if (props.item.kind === 'blocking') {
    return side === 'input' ? '选择上一格站位图' : '连接下一格或生图节点'
  }
  return side === 'input' ? '选择参考图或站位图' : '连接到生图节点'
}
const moveCard = (event: PointerEvent) => {
  if (props.obstacleTool) {
    emit('obstacle')
  }
  emit('capture', event, 'move')
}
const selectActor = (slot: number) => {
  emit('obstacle')
  emit('select')
  activeActor.value = slot
}
const selectObstacle = (id: number) => {
  activeActor.value = undefined
  emit('select')
  emit('obstacle', id)
}
const planLens = computed(() => {
  const card = props.item
  if (card.kind !== 'blocking' || !card.layout.stage || !state.value) return
  const [first] = linkedStageCameras(state.value.project, props.boardId, card.id)
  return first && (props.blockingPreviews.get(first.id)?.lens ?? first.lens)
})
const pendingLayout = ref<BlockingLayout>()
const updateBlocking = async (layout: BlockingLayout) => {
  if (props.item.kind !== 'blocking' || props.item.locked || state.value?.busy) {
    return
  }
  pendingLayout.value = layout
  emit('previewBlocking', layout)
  try {
    await commandService.execute(
      { type: 'board.item.update', boardId: props.boardId, id: props.item.id, patch: { layout } },
      state.value?.project.revision,
    )
  } finally {
    pendingLayout.value = undefined
    emit('previewBlocking')
  }
}
// 缩小画布时最多将标题放大两倍。宽度不足 128 像素的节点保留原比例，避免图标挤掉标题。
// 编辑构图时标题沿用工具条的屏幕尺寸，传送门的标题另有内嵌布局。
const labelScale = computed(() => {
  if (props.editing) return 1 / props.zoom
  return Math.max(1, Math.min(2, 1 / props.zoom, props.bounds.width / 128))
})
const portalStyle = {
  '--portal-inset': portalInset + 'px',
  '--portal-caption': portalCaption + 'px',
}
const portal = computed(() =>
  props.item.kind === 'portal' && state.value
    ? resolvePortal(state.value.project, props.item.target)
    : undefined,
)
const portalAction = computed(() => {
  const source = portal.value
  if (!source) return '重新选择联动目标'
  return source.name === source.boardName
    ? '打开画布 · ' + source.boardName
    : '前往 ' + source.boardName + ' / ' + source.name
})
const pageMark = computed(() => {
  if (props.item.kind === 'portal' && !props.item.target.itemId && portal.value?.page) {
    return pageNumbers.value.get(portal.value.page.id)?.folio
  }
  const p = props.page
  if (!p) return ''
  if (p.storyboard && p.adopted === false)
    return '分镜稿 · ' + p.layers.filter((layer) => layer.kind === 'panel').length + ' 格'
  const n = pageNumbers.value.get(p.id)?.folio
  if (p.adopted === false) return n ? n + ' 备选' : '独立草稿'
  return (n ?? '') + ' 正稿'
})
const field = ref<'text' | 'title'>()
const draft = ref('')
const input = ref<HTMLInputElement | HTMLTextAreaElement>()
const scrollText = (event: WheelEvent) => {
  if (event.ctrlKey || event.metaKey) return
  const field = event.currentTarget as HTMLElement
  if (field.scrollHeight > field.clientHeight) {
    event.stopPropagation()
  }
}
const startEditing = async (kind: 'text' | 'title') => {
  if (props.item.locked || state.value?.busy) {
    return
  }
  emit('select')
  const item = props.item
  draft.value = kind === 'text' && item.kind === 'text' ? item.text : props.title
  field.value = kind
  await nextTick()
  input.value?.focus()
  if (kind === 'title') {
    input.value?.select()
  }
}
const finishOnKey = ({
  event,
  isSaveRequested,
}: {
  event: KeyboardEvent
  isSaveRequested: boolean
}) => {
  if (!event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    finish({ isSaveRequested: isSaveRequested })
  }
}
const finish = ({ isSaveRequested }: { isSaveRequested: boolean }) => {
  const kind = field.value
  field.value = undefined
  if (!isSaveRequested || !kind) {
    return
  }
  const value = kind === 'title' ? draft.value.trim() : draft.value
  if (kind === 'title' && (!value || value === props.title)) {
    return
  }
  if (kind === 'text' && props.item.kind === 'text' && value === props.item.text) {
    return
  }
  void commandService.execute({
    type: 'board.item.update',
    boardId: props.boardId,
    id: props.item.id,
    patch: { [kind]: value },
  })
}
const hoverAsset = (x?: number, y?: number) => {
  editor.value?.hoverAsset(x, y)
}
const placeAsset = ({
  id,
  x,
  y,
  viewId,
}: {
  id: string
  x: number
  y: number
  viewId?: string
}) => {
  return editor.value?.placeAsset({ id, clientX: x, clientY: y, viewId })
}
defineExpose({ startEditing, placeAsset, hoverAsset, activeActor, updateBlocking })

const activatePort = (event: MouseEvent, side: WirePort) => {
  // 指针操作已走拖拽流程，键盘激活按钮时才需要在 click 补发选择。
  if (event.detail !== 0) return
  emit('chooseWire', event, side)
}
</script>
