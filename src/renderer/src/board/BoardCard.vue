<script setup lang="ts">
import BoardToolIcons from './BoardToolIcons.vue'
import PortalPreview from './PortalPreview.vue'
import { pageNumbers } from '../session'
import BoardV5Artwork from './BoardV5Artwork.vue'
import { isGenerating, outputAsset } from './nai-v5'
import { computed, ref, nextTick } from 'vue'
import {
  LockKeyhole,
  UnlockKeyhole,
  ImageUp,
  Image as ImageIcon,
  Type,
  PanelsTopLeft,
  SquareArrowOutUpRight,
} from 'lucide-vue-next'
import type { CanvasItem } from './board-items'
import { magneticOffset, portRadius, type WirePort } from './wire-target'
import { boxStyle, type BoardBox } from './geometry'
import type { Asset, Page } from '../../../shared/model'
import { findTargetPanel, isGenerationCard } from '../../../shared/board'
import { portalInset, portalCaption, resolvePortal } from '../../../shared/board-portals'
import { isLayerVisible, resolvedArtwork } from '../../../shared/layers'
import { composition } from './composition-context'
import LayerOutline from '../components/LayerOutline.vue'
import { assetUrl, execute, state } from '../editor'
import ArtworkSurface from '../components/ArtworkSurface.vue'
import ReferenceCropPreview from '../components/ReferenceCropPreview.vue'
import BoardCompositionEditor from '../components/BoardCompositionEditor.vue'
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
  selected: boolean
  flashing: boolean
  editing: boolean
  resizable: boolean
  compositionToolbar?: HTMLElement
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  capture: [event: PointerEvent, mode: 'move' | 'resize']
  menu: [event: MouseEvent]
  open: [focus: boolean]
  select: []
  close: []
  toggleLock: []
  wire: [event: PointerEvent, port: WirePort]
  chooseWire: [event: MouseEvent, port: WirePort]
  focusMode: []
  frame: [actual?: boolean]
  toggleLayers: []
}>()
const inspected = computed(() => {
  const p = props.page
  if (!props.layersOpen || !p || props.editing || composition.inspectPage !== p.id) return
  const layer = p.layers.find((l) => l.id === state.value?.project.selectedId)
  return layer && isLayerVisible(p.layers, layer) ? layer : undefined
})
const editor = ref<InstanceType<typeof BoardCompositionEditor>>()
const ports = computed(() => {
  const sides: WirePort[] = []
  if ('recipe' in props.item) sides.push('input')
  if (outputAsset(props.item)) sides.push('output')
  return sides
})
const hoverPort = ref<{ side: WirePort; x: number; y: number }>()
function trackPort(event: PointerEvent, side: WirePort) {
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
const icons = { image: ImageIcon, text: Type, page: PanelsTopLeft }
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
  const n = pageNumbers.value.get(p.id)?.folio
  if (p.adopted === false) return n ? n + ' 备选' : '独立草稿'
  return (n ?? '') + ' 正稿'
})
const field = ref<'text' | 'title'>()
const draft = ref('')
const input = ref<HTMLInputElement | HTMLTextAreaElement>()
async function startEditing(kind: 'text' | 'title') {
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
function finishOnKey(event: KeyboardEvent, save: boolean) {
  if (!event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    finish(save)
  }
}
function finish(save: boolean) {
  const kind = field.value
  field.value = undefined
  if (!save || !kind) {
    return
  }
  const value = kind === 'title' ? draft.value.trim() : draft.value
  if (kind === 'title' && (!value || value === props.title)) {
    return
  }
  if (kind === 'text' && props.item.kind === 'text' && value === props.item.text) {
    return
  }
  void execute({
    type: 'board.item.update',
    boardId: props.boardId,
    id: props.item.id,
    patch: { [kind]: value },
  })
}
function hoverAsset(x?: number, y?: number) {
  editor.value?.hoverAsset(x, y)
}
function placeAsset(id: string, x: number, y: number, viewId?: string) {
  return editor.value?.placeAsset(id, x, y, viewId)
}
defineExpose({ startEditing, placeAsset, hoverAsset })
</script>
<template>
  <article
    class="board-card"
    :class="{
      'is-editing': editing,
      'is-page': item.kind === 'page',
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
    @pointerdown.left="emit('capture', $event, 'move')"
    @dragstart.prevent
    @dblclick.stop="emit('open', true)"
    @contextmenu.stop="emit('menu', $event)"
  >
    <div class="board-item-label">
      <button
        v-if="item.kind === 'portal'"
        class="portal-jump"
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
        :is="icons[item.kind]"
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
        class="board-title-input"
        aria-label="元素名称"
        maxlength="200"
        @blur="finish(true)"
        @keydown.enter.stop="finishOnKey($event, true)"
        @keydown.esc.stop="finishOnKey($event, false)"
        @dblclick.stop
      />
      <button
        v-else
        type="button"
        class="board-item-name"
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
        class="icon-button card-lock"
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
        class="board-item-meta"
        :title="target.page.name + ' · ' + target.panel.name"
        >{{ pageNumbers.get(target.page.id)?.folio ?? target.page.name }} ·
        {{ target.panel.name }}</span
      >
      <span
        v-if="'recipe' in item && isGenerating(item)"
        class="vfive-busy-dot"
        aria-hidden="true"
      />
      <span
        v-if="pageMark && field !== 'title' && bounds.width * zoom >= 100"
        class="board-item-meta"
        >{{ pageMark }}</span
      >
      <span
        v-else-if="!('recipe' in item) && field !== 'title' && bounds.width * zoom >= 150 && meta"
        class="board-item-meta"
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
            class="board-image-upload"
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
          <small>或拖入本地文件 / 素材</small>
        </div>
      </template>
      <template v-else-if="item.kind === 'text'">
        <textarea
          v-if="field === 'text'"
          ref="input"
          v-model="draft"
          spellcheck="false"
          class="board-text-editor"
          aria-label="文字内容"
          maxlength="4000"
          @blur="finish(true)"
          @keydown.ctrl.enter.stop="finishOnKey($event, true)"
          @keydown.esc.stop="finishOnKey($event, false)"
          @dblclick.stop
        />
        <p
          v-else
          class="board-text"
        >
          {{ item.text || '点击输入文字' }}
        </p>
      </template>
      <BoardV5Artwork
        v-else-if="'recipe' in item"
        :card="item"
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
        :viewBox="`0 0 ${page!.width} ${page!.height}`"
      >
        <rect
          :width="page!.width"
          :height="page!.height"
          fill="#ffffff"
        />
        <ArtworkSurface :layers="resolvedArtwork(page!, state?.project.assets ?? [], 'final')" />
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
      class="wire-port"
      :class="side + '-port'"
      :style="{
        '--port-radius': portRadius + 'px',
        '--port-x': (hoverPort?.side === side ? hoverPort.x : 0) + 'px',
        '--port-y': (hoverPort?.side === side ? hoverPort.y : 0) + 'px',
      }"
      :disabled="
        state?.busy || (side === 'input' && 'recipe' in item && (item.locked || isGenerating(item)))
      "
      :aria-label="title + (side === 'input' ? '：选择参考图片' : '：连接到生图节点')"
      :title="side === 'input' ? '选择参考图片，或拖到图片节点' : '连接到生图节点，或拖出连线'"
      @pointermove="trackPort($event, side)"
      @pointerleave="hoverPort = undefined"
      @pointerdown.left.stop.prevent="emit('wire', $event, side)"
      @click.stop="$event.detail === 0 && emit('chooseWire', $event, side)"
      @dblclick.stop
    >
      <svg
        class="wire-port-icon"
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
