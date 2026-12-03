<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Ellipsis,
  LockKeyhole,
  Scaling,
  Focus,
  Contrast,
  Camera,
  ScanLine,
  CircleCheck,
  Eraser,
  Layers3,
  MapPin,
  MessageCircle,
  MousePointer2,
  PanelsTopLeft,
  PenLine,
  Scissors,
  Spline,
  Type,
} from 'lucide-vue-next'
import { isLayerLocked } from '../../../shared/layers'
import { defaultBinding } from '../../../shared/book-spreads'
import { findCanvasBoard } from '../../../shared/board'
import type { Page } from '../../../shared/model'
import { buildTechniqueLayers, planTechniqueEdits } from '../../../shared/storyboard-application'
import type { StoryboardTechnique } from '../../../shared/storyboard-techniques'
import {
  composition,
  openCompositionEditor,
  type CompositionTool,
} from '../board/composition-context'
import { imageSize, limitCoordinate, pasteOffset } from '../board/geometry'
import { renameRequest } from '../context-menu'
import {
  deleteSelection,
  error,
  execute,
  notifyUndo,
  notice,
  run,
  selectedAnnotation,
  page,
  placeAsset as addAssetLayer,
  selected,
  state,
} from '../editor'
import { copyLayer, duplicateLayer, pasteLayers } from '../layer-clipboard'
import BoardPopover from '../board/BoardPopover.vue'
import CompositionCreateTools from './CompositionCreateTools.vue'
import StoryboardTechniquePicker from './StoryboardTechniquePicker.vue'
import ScriptPlacement from './ScriptPlacement.vue'
import { placeScriptLine, scriptLineMime } from '../board/script-placement'
import PrintPage from './PrintPage.vue'
import PageCanvas from './PageCanvas.vue'

const props = defineProps<{
  pageId: string
  width: number
  height: number
  boardZoom?: number
  toolbarHost?: HTMLElement
  layersOpen?: boolean
}>()
const emit = defineEmits<{
  close: []
  lock: []
  focusMode: []
  frame: [actual?: boolean]
  toggleLayers: []
}>()
const assetMime = 'application/x-chiyo-asset'

const more = ref<{ x: number; y: number }>()
function showMore(event: MouseEvent) {
  const bounds = (event.currentTarget as Element).getBoundingClientRect()
  more.value = { x: bounds.left, y: bounds.bottom }
}
const capturing = ref(false)
async function capture() {
  const project = state.value?.project
  const boardId = composition.boardId === 'default' ? undefined : composition.boardId
  const board = project && findCanvasBoard(project, boardId)
  const card = board?.items.find((item) => item.id === composition.itemId)
  if (
    !project ||
    !board ||
    card?.kind !== 'page' ||
    card.pageId !== props.pageId ||
    state.value?.busy ||
    capturing.value
  ) {
    return
  }
  capturing.value = true
  try {
    await run(async () => {
      const asset = await window.chiyo.captureComposition(
        card.pageId,
        project.revision,
        undefined,
        'visible',
      )
      if (state.value?.project.id !== project.id) {
        return
      }
      const target = findCanvasBoard(state.value.project, boardId)
      if (!target) {
        throw new Error('构图已存为工作图，原画布已关闭')
      }
      await execute({
        type: 'board.item.add',
        boardId,
        item: {
          id: crypto.randomUUID(),
          kind: 'image',
          assetId: asset.id,
          title: asset.name,
          x: limitCoordinate(card.x + card.width + 48),
          y: card.y,
          ...imageSize(asset),
          z: Math.min(100000, 1 + Math.max(0, ...target.items.map((item) => item.z))),
        },
      })
      if (error.value) {
        error.value = '构图已存为工作图，放入画布失败：' + error.value
      } else {
        notice.value = '已将「' + asset.name + '」放入当前画布'
      }
    })
  } finally {
    capturing.value = false
  }
}
const valueCheck = ref(false)
const storyboardGuides = ref(true)
function toggleStoryboardGuides() {
  storyboardGuides.value = !storyboardGuides.value
  more.value = undefined
}
const root = ref<HTMLElement>()
const canvas = ref<InstanceType<typeof PageCanvas>>()
const pageIsActive = computed(() => page.value?.id === props.pageId)
const layer = computed(() => (pageIsActive.value ? selected.value : undefined))
const locked = computed(
  () => !!(layer.value && page.value && isLayerLocked(page.value.layers, layer.value)),
)
const activePanel = computed(() =>
  page.value?.layers.find(
    (item) =>
      item.kind === 'panel' && (item.id === layer.value?.id || item.id === layer.value?.parentId),
  ),
)
const techniquePicker = ref<InstanceType<typeof StoryboardTechniquePicker>>()
const techniqueBusy = ref(false)
const techniqueFailure = ref('')
const readDirection = computed(() => (state.value?.project.binding ?? defaultBinding).direction)
const openComposition = inject(openCompositionEditor)
watch(
  [techniquePicker, () => composition.openTechniques],
  ([picker, requested]) => {
    if (picker && requested && composition.pageId === props.pageId) {
      composition.openTechniques = false
      void picker.open()
    }
  },
  { flush: 'post' },
)
async function applyTechnique(request: {
  technique: StoryboardTechnique
  beats: StoryboardTechnique['beats']
  mode: 'create' | 'apply' | 'new'
  startId?: string
  step?: number
  pageId: string
  revision: number
}) {
  if (techniqueBusy.value) return
  const source = page.value
  const host = state.value
  const boardId = composition.boardId === 'default' ? undefined : composition.boardId
  const board = host && findCanvasBoard(host.project, boardId)
  const item = board?.items.find((entry) => entry.id === composition.itemId)
  if (
    !host ||
    !source ||
    source.id !== request.pageId ||
    host.project.revision !== request.revision ||
    !board ||
    item?.kind !== 'page' ||
    item.pageId !== source.id ||
    item.locked ||
    host.busy
  ) {
    techniqueFailure.value = '当前画页已变化或已锁定，请重新读取后再应用。'
    return
  }
  techniqueBusy.value = true
  techniqueFailure.value = ''
  try {
    let newItemId: string | undefined
    if (request.mode === 'new') {
      const { width, height, margin, dpi, printRenderer } = source
      const next: Page = {
        id: crypto.randomUUID(),
        name: request.technique.name,
        ...(source.spread ? { spread: true } : {}),
        width,
        height,
        margin,
        dpi,
        printRenderer,
        layers: [],
      }
      next.layers = buildTechniqueLayers(
        next,
        request.technique,
        readDirection.value,
        request.beats,
      )
      newItemId = crypto.randomUUID()
      const { offsetX, offsetY } = pasteOffset([item], board.items, item.width + 32, 0)
      await execute(
        {
          type: 'page.add',
          page: next,
          anchor: { id: source.id, side: 'after' },
          boardPlacement: {
            id: newItemId,
            boardId,
            x: item.x + offsetX,
            y: item.y + offsetY,
            width: item.width,
            height: item.height,
            z: Math.min(100000, Math.max(...board.items.map((entry) => entry.z)) + 1),
          },
        },
        request.revision,
      )
    } else {
      const edit = planTechniqueEdits(
        source,
        request.technique,
        readDirection.value,
        request.beats,
        request.mode,
        request.startId,
        request.step,
      )
      await execute({ ...edit, boardId }, request.revision)
    }
    if (error.value) {
      techniqueFailure.value = error.value
      return
    }
    techniquePicker.value?.close()
    if (newItemId) {
      await nextTick()
      await openComposition?.(newItemId)
    }
    notifyUndo('已应用「' + request.technique.name + '」')
  } catch (failure) {
    techniqueFailure.value = failure instanceof Error ? failure.message : String(failure)
  } finally {
    techniqueBusy.value = false
  }
}
const zoom = computed(() => {
  if (!page.value) {
    return 1
  }
  return Math.min((props.width - 2) / page.value.width, (props.height - 2) / page.value.height)
})

const tools = [
  { id: 'select', key: 'v', label: '选择', icon: MousePointer2 },
  { id: 'panel', key: 'f', label: '画格', icon: PanelsTopLeft },
  { id: 'knife', key: 'k', label: '切分画格', icon: Scissors },
  { id: 'nodes', key: 'n', label: '调整节点', icon: Spline },
  { id: 'balloon', key: 'b', label: '气泡', icon: MessageCircle },
  { id: 'text', key: 't', label: '文字', icon: Type },
  { id: 'pen', key: 'p', label: '黑笔', icon: PenLine },
  { id: 'white', key: 'e', label: '白笔', icon: Eraser },
  { id: 'annotate', key: 'a', label: '批注', icon: MapPin },
] as const

const availableTools = computed(() =>
  tools.filter((entry) => {
    if (entry.id === 'knife') {
      return !!activePanel.value
    }
    if (entry.id === 'nodes') {
      return (
        layer.value?.kind === 'panel' ||
        layer.value?.kind === 'balloon' ||
        !!layer.value?.soundCurve ||
        (layer.value?.kind === 'effect' && layer.value.effect === 'action')
      )
    }
    return true
  }),
)

watch(availableTools, (entries) => {
  if (
    (composition.tool === 'breakout' && layer.value?.kind === 'image' && layer.value.parentId) ||
    (composition.tool === 'tone-mask' &&
      layer.value?.kind === 'effect' &&
      layer.value.effect === 'tone')
  ) {
    return
  }
  if (!entries.some((entry) => entry.id === composition.tool)) {
    composition.tool = 'select'
  }
})

watch(
  () => composition.focusMode,
  (focused, previous) => {
    if (previous && !focused) root.value?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)

function chooseTool(id: CompositionTool): void {
  if (state.value?.busy || !pageIsActive.value) {
    return
  }
  more.value = undefined
  canvas.value?.endTransform()
  canvas.value?.cancelGesture()
  composition.tool = id
  root.value?.focus({ preventScroll: true })
}

function handleKey(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  const target = event.target as HTMLElement
  const typing =
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (composition.templatePreview) composition.templatePreview = undefined
    else if (composition.transforming) canvas.value?.endTransform()
    else if (!typing && ['nodes', 'breakout', 'tone-mask'].includes(composition.tool))
      chooseTool('select')
    else if (typing) {
      if (target instanceof HTMLInputElement && target.type === 'number') {
        target.value = String(composition.splitGap)
      }
      target.blur()
      root.value?.focus({ preventScroll: true })
    } else if (!canvas.value?.cancelGesture()) {
      if (composition.focusMode) emit('focusMode')
      else emit('close')
    }
    return
  }
  if (typing || event.altKey || (state.value?.busy && !selectedAnnotation.value)) {
    return
  }
  const key = event.key.toLowerCase()
  if (composition.transforming && key === 'enter') {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.endTransform(true)
    return
  }
  if (event.ctrlKey || event.metaKey) {
    if (key === 't') {
      event.preventDefault()
      event.stopPropagation()
      canvas.value?.beginTransform()
      return
    }
    if (['c', 'v', 'd'].includes(key)) {
      event.preventDefault()
      event.stopPropagation()
      if (key === 'c' && layer.value) {
        copyLayer(layer.value.id)
      } else if (key === 'v') {
        void pasteLayers()
      } else if (key === 'd' && layer.value) {
        void duplicateLayer(layer.value.id)
      }
    }
    return
  }
  if (event.key === 'F2' && layer.value && !locked.value) {
    event.preventDefault()
    event.stopPropagation()
    if (!props.layersOpen) {
      emit('toggleLayers')
    }
    renameRequest.value = layer.value.id
    return
  }
  if (['Delete', 'Backspace'].includes(event.key) && (layer.value || selectedAnnotation.value)) {
    event.preventDefault()
    event.stopPropagation()
    void deleteSelection(props.pageId)
    return
  }
  const active = availableTools.value.find((entry) => entry.key === key)
  if (active) {
    event.preventDefault()
    event.stopPropagation()
    chooseTool(active.id)
  }
}

function inspect(kind: 'text' | 'annotation', id: string) {
  composition.inspectorHidden = false
  composition.inspectorFocus = { kind, id }
}
// The sidebar and teleported toolbar share the active canvas transaction.
function sessionKey(e: KeyboardEvent) {
  if (!pageIsActive.value || e.isComposing || e.keyCode === 229) return
  const el = e.target as HTMLElement
  if (!(
    el === document.body ||
    el.closest('.composition-sidebar, .board-composition-editor, .composition-controls')
  ))
    return
  const escape =
    e.key === 'Escape' &&
    (composition.templatePreview ||
      composition.transforming ||
      composition.tool === 'nodes' ||
      composition.tool === 'breakout' ||
      composition.tool === 'tone-mask')
  const shortcut = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't'
  if (escape || shortcut || (composition.transforming && e.key === 'Enter')) handleKey(e)
}
function dragOver(event: DragEvent): void {
  if (event.dataTransfer?.types.some((type) => type === assetMime || type === scriptLineMime)) {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.hoverAsset(event.clientX, event.clientY)
    event.dataTransfer.dropEffect = 'copy'
  }
}

function dropAsset(event: DragEvent): void {
  const script = event.dataTransfer?.getData(scriptLineMime)
  if (script && pageIsActive.value) {
    event.preventDefault()
    event.stopPropagation()
    const hit = canvas.value?.hoverAsset(event.clientX, event.clientY)
    canvas.value?.hoverAsset()
    try {
      const data: unknown = JSON.parse(script)
      if (!Array.isArray(data) || data[0] !== props.pageId || typeof data[1] !== 'number' || !hit) {
        return
      }
      void placeScriptLine(data[1], hit, canvas.value?.point(event))
    } catch {
      return
    }
    return
  }
  const id = event.dataTransfer?.getData(assetMime)
  if (!id || !pageIsActive.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  void placeAsset(id, event.clientX, event.clientY)
}

async function placeAsset(
  id: string,
  clientX: number,
  clientY: number,
  viewId?: string,
): Promise<boolean> {
  if (!pageIsActive.value) {
    return false
  }
  const asset = state.value?.project.assets.find((entry) => entry.id === id)
  const panel = canvas.value?.hoverAsset(clientX, clientY)
  canvas.value?.hoverAsset()
  return asset
    ? addAssetLayer(
        asset,
        panel ?? null,
        asset.referenceViews?.find((v) => v.id === viewId),
        undefined,
        canvas.value?.point({ clientX, clientY }),
      )
    : false
}

function hoverAsset(x?: number, y?: number) {
  canvas.value?.hoverAsset(x, y)
}
defineExpose({ placeAsset, hoverAsset })

onMounted(() => {
  root.value?.focus({ preventScroll: true })
  window.addEventListener('keydown', sessionKey, true)
})
onUnmounted(() => window.removeEventListener('keydown', sessionKey, true))
</script>

<template>
  <section
    v-if="pageIsActive"
    ref="root"
    class="board-composition-editor"
    aria-label="画布内构图编辑"
    tabindex="-1"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
    @dragleave="hoverAsset()"
    @dragover="dragOver"
    @drop="dropAsset"
    @keydown="handleKey"
  >
    <PageCanvas
      ref="canvas"
      v-model:tool="composition.tool"
      class="composition-artwork"
      :zoom="zoom"
      :board-zoom="boardZoom"
      :show-guides="composition.showGuides"
      :storyboard-guides="storyboardGuides"
      :split-gap="composition.splitGap"
      @inspect="inspect"
    />

    <Teleport to="body"
      ><aside
        v-if="composition.focusMode && valueCheck && page"
        class="value-check"
      >
        <button
          title="关闭黑白缩略检查"
          @click="valueCheck = false"
        >
          ×</button
        ><PrintPage
          :page="page"
          view="final"
          show-spine
        /></aside
    ></Teleport>
    <Teleport
      v-if="toolbarHost"
      :to="toolbarHost"
    >
      <div
        class="composition-controls"
        role="toolbar"
        aria-label="构图工具"
        @wheel.stop
        @keydown="handleKey"
      >
        <StoryboardTechniquePicker
          v-if="page && state"
          ref="techniquePicker"
          :page="page"
          :direction="readDirection"
          :selected-panel-id="activePanel?.id"
          :revision="state.project.revision"
          :busy="techniqueBusy || state.busy"
          :failure="techniqueFailure"
          @clear-error="techniqueFailure = ''"
          @apply="applyTechnique"
        />
        <ScriptPlacement :panel="activePanel" />
        <CompositionCreateTools
          :hit="(e, whole) => canvas?.presetHit(e, whole)"
          :clear="() => canvas?.clearPreset()"
        />
        <button
          data-tooltip="自由变换"
          data-shortcut="Ctrl+T"
          aria-label="自由变换"
          aria-keyshortcuts="Control+t"
          :aria-pressed="composition.transforming"
          :disabled="state?.busy || !layer || locked"
          @click="canvas?.beginTransform()"
        >
          <Scaling :size="16" />
        </button>
        <div
          v-if="composition.transforming"
          class="transform-confirm"
        >
          <button
            class="text-control"
            @click="canvas?.endTransform(true)"
          >
            确认 <kbd>Enter</kbd>
          </button>
          <button
            class="text-control"
            @click="canvas?.endTransform()"
          >
            取消 <kbd>Esc</kbd>
          </button>
        </div>
        <button
          v-for="entry in tools.filter((t) =>
            ['select', 'knife', 'nodes', 'pen', 'annotate'].includes(t.id),
          )"
          :key="entry.id"
          type="button"
          :aria-label="entry.label"
          :data-tooltip="entry.label"
          :data-shortcut="entry.key.toUpperCase()"
          :aria-pressed="composition.tool === entry.id"
          :disabled="state?.busy || !availableTools.includes(entry)"
          @click="chooseTool(entry.id)"
        >
          <component
            :is="entry.icon"
            :size="16"
          />
        </button>
        <button
          type="button"
          :aria-pressed="layersOpen"
          :aria-label="layersOpen ? '收起图层' : '展开图层'"
          :title="layersOpen ? '收起图层' : '展开图层'"
          @click="emit('toggleLayers')"
        >
          <Layers3 :size="16" />
        </button>
        <button
          :disabled="capturing || state?.busy || composition.transforming"
          :title="capturing ? '正在捕获…' : '捕获构图到画布'"
          aria-label="捕获构图到画布"
          @click="capture"
        >
          <Camera :size="16" />
        </button>
        <button
          aria-label="聚焦精修"
          data-tooltip="聚焦精修"
          :aria-pressed="composition.focusMode"
          @click="emit('focusMode')"
        >
          <Focus :size="16" />
        </button>
        <button
          title="更多操作"
          aria-label="更多操作"
          @click="showMore"
        >
          <Ellipsis :size="16" />
        </button>
        <BoardPopover
          v-if="more"
          v-bind="more"
          label="更多操作"
          @close="more = undefined"
          ><div class="composition-more">
            <button
              v-if="page?.layers.some((item) => item.storyboardTechniques?.length)"
              type="button"
              :aria-pressed="storyboardGuides"
              @click="toggleStoryboardGuides"
            >
              <PanelsTopLeft :size="14" />分镜指引
            </button>
            <button
              v-for="entry in tools.filter((t) =>
                ['panel', 'balloon', 'text', 'white'].includes(t.id),
              )"
              :key="entry.id"
              :disabled="state?.busy"
              @click="chooseTool(entry.id)"
            >
              <component
                :is="entry.icon"
                :size="14"
              />{{ entry.label }} <kbd>{{ entry.key.toUpperCase() }}</kbd>
            </button>
            <button
              :disabled="state?.busy"
              @click="emit('lock')"
            >
              <LockKeyhole :size="14" />锁定漫画页
            </button>
            <template v-if="composition.focusMode"
              ><button
                aria-label="黑白缩略检查"
                title="黑白缩略检查"
                :aria-pressed="valueCheck"
                @click="valueCheck = !valueCheck"
              >
                <Contrast :size="16" />
              </button>
              <button
                aria-label="安全框与出血线"
                data-tooltip="安全框与 3 mm 出血参考线"
                :aria-pressed="composition.showGuides"
                @click="composition.showGuides = !composition.showGuides"
              >
                <ScanLine :size="16" />
              </button>
              <button
                class="text-control"
                @click="emit('frame', true)"
              >
                100%
              </button>
              <button
                class="text-control"
                @click="emit('frame')"
              >
                适配
              </button>
              <label
                >格距
                <input
                  type="number"
                  min="0"
                  max="100"
                  aria-label="切格间距"
                  :value="composition.splitGap"
                  @change="
                    composition.splitGap = Math.max(
                      0,
                      Math.min(100, Number(($event.target as HTMLInputElement).value)),
                    )
                  "
              /></label>
            </template></div
        ></BoardPopover>
        <button
          type="button"
          class="finish-composition"
          aria-label="结束构图编辑"
          data-tooltip="完成编辑"
          data-shortcut="Esc"
          @click="emit('close')"
        >
          <CircleCheck :size="16" />
        </button>
      </div>
    </Teleport>
  </section>
</template>

<style scoped lang="less">
.value-check {
  position: fixed;
  right: 18px;
  bottom: 64px;
  width: 106px;
  z-index: 30;
  pointer-events: none;
}

.value-check svg {
  display: block;
  width: 100%;
  height: auto;
  max-height: 152px;
  filter: grayscale(1) contrast(1.5);
}

.value-check button {
  position: absolute;
  right: 0;
  top: -22px;
  height: 22px;
  min-height: 0;
  pointer-events: auto;
}

.board-composition-editor {
  position: relative;
  width: 100%;
  height: 100%;
}

.transform-confirm {
  position: absolute;
  top: calc(100% + 4px);
  display: flex;
  gap: 3px;
  padding: 4px;
  white-space: nowrap;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
}

.composition-more {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}

.composition-more label {
  grid-column: 1 / -1;
}

.composition-controls {
  position: relative;
  display: flex;
  max-width: 100%;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px;
  pointer-events: auto;
  background: var(--surface);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: var(--workspace-radius);
  box-shadow: 0 2px 8px #0002;
  cursor: default;
}

.composition-controls button {
  min-width: 0;
  width: 29px;
  min-height: 30px;
  padding: 0;
  background: transparent;
  border-color: transparent;
}

.composition-controls button:hover {
  background: var(--surface-raised);
}

.composition-controls button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-raised);
}

.composition-controls .finish-composition {
  margin-left: 3px;
  color: var(--accent);
}

.composition-controls .text-control {
  width: auto;
  padding: 0 6px;
}

.composition-controls label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--text-muted);
}

.composition-controls input {
  width: 52px;
}
</style>
