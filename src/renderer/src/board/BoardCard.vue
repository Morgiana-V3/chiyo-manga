<script setup lang="ts">
import BoardToolIcons from './BoardToolIcons.vue'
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
} from 'lucide-vue-next'
import type { CanvasItem } from './board-items'
import { boxStyle, type BoardBox } from './geometry'
import type { Asset, Page } from '../../../shared/model'
import { findTargetPanel, isGenerationCard } from '../../../shared/board'
import { resolvedArtwork } from '../../../shared/layers'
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
  resizing: boolean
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
  wire: [event: PointerEvent]
  focusMode: []
  frame: [actual?: boolean]
  toggleLayers: []
}>()
const editor = ref<InstanceType<typeof BoardCompositionEditor>>()
const target = computed(() =>
  state.value && isGenerationCard(props.item)
    ? findTargetPanel(state.value.project, props.item.targetPanel)
    : undefined,
)
const icons = { image: ImageIcon, text: Type, page: PanelsTopLeft }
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
      'is-selected': selected,
      'is-flashing': flashing,
    }"
    :data-element-id="item.id"
    :data-empty-image="item.kind === 'image' && !item.assetId ? '' : undefined"
    :style="{ ...boxStyle(bounds), zIndex: editing ? 100000 : item.z }"
    @pointerdown.left="emit('capture', $event, 'move')"
    @dragstart.prevent
    @dblclick.stop="emit('open', true)"
    @contextmenu.stop="emit('menu', $event)"
  >
    <div class="board-item-label">
      <component
        :is="icons[item.kind]"
        v-if="!('recipe' in item)"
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
        @keydown.enter.stop.prevent="emit('open', item.kind === 'image')"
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
        v-if="target"
        class="board-item-meta"
        >{{ target.page.name }} · {{ target.panel.name }}</span
      >
      <span
        v-if="'recipe' in item && isGenerating(item)"
        class="vfive-busy-dot"
        aria-hidden="true"
      />
      <span
        v-if="!('recipe' in item) && field !== 'title' && bounds.width * zoom >= 150 && meta"
        class="board-item-meta"
        >{{ meta }}</span
      >
    </div>
    <div class="board-artwork">
      <template v-if="item.kind === 'image'">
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
      </svg>
    </div>
    <span
      v-if="'recipe' in item"
      class="wire-port input-port"
      data-tooltip="参考输入"
    />
    <button
      v-if="outputAsset(item)"
      class="wire-port output-port"
      aria-label="拖出参考连线"
      data-tooltip="拖到生图节点以添加参考"
      @pointerdown.left.stop.prevent="emit('wire', $event)"
      @dblclick.stop
    />
    <div
      v-if="resizable && !item.locked"
      class="board-resizer"
      :class="{ 'is-resizing': resizing }"
      aria-hidden="true"
      @pointerdown.left.stop="emit('capture', $event, 'resize')"
    />
  </article>
</template>
