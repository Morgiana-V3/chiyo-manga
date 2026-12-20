<template>
  <section
    v-if="isPageActive"
    ref="root"
    class="view--board-composition-editor board-composition-editor content-section"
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
      :tool="composition.tool"
      class="composition-artwork"
      :zoom="zoom"
      :board-zoom="boardZoom"
      :toolbar-host="toolbarHost"
      :show-guides="composition.showGuides"
      :storyboard-guides="isStoryboardGuides"
      :split-gap="composition.splitGap"
      :division="splitBar?.division"
      @update:tool="compositionService.selectTool"
      @inspect="inspect"
    />

    <Teleport to="body">
      <InkRepairDialog
        v-if="isRepairing && repairAsset && activeRegion && layer"
        :key="activeRegion.id"
        :page-id="pageId"
        :layer="layer"
        :asset="repairAsset"
        :region="activeRegion"
        @close="isRepairing = false" />
      <ImageFramingDialog
        v-if="framing && page && state"
        :key="framing.layer.id"
        v-bind="framing"
        :page="page"
        :assets="state.project.assets"
        @close="closeFraming" />
      <PanelOrderDialog
        v-if="composition.orderingPanels && page && state"
        :page="page"
        :direction="readDirection"
        :assets="state.project.assets"
        :initial-id="activePanel?.id"
        @close="closeOrder" />
      <aside
        v-if="composition.focusMode && isValueChecked && page"
        class="view--board-composition-editor value-check"
      >
        <button
          class="control-btn"
          title="关闭黑白缩略检查"
          @click="isValueChecked = false"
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
      <RegionBar
        v-if="isRegionMode && isRegionReady"
        @repair="isRepairing = true"
        @close="chooseTool('select')"
        @keydown="handleKey"
      />
      <PanelSplitBar
        v-if="composition.tool === 'knife' && page && activePanel"
        ref="splitBar"
        :page="page"
        :panel="activePanel"
        @close="chooseTool('select')"
        @focus-paper="root?.focus({ preventScroll: true })"
        @keydown="handleKey"
      />
      <div
        v-if="composition.tool === 'layout'"
        class="view--board-composition-editor composition-controls frame-bar layout-bar"
        role="toolbar"
        aria-label="版式调整工具"
        @keydown="handleKey"
        @wheel.stop
      >
        <LayoutDashboard :size="16" />
        <span
          class="item-text"
          :class="{ 'is-limit': canvas?.layoutAtLimit }"
          >{{
            canvas?.layoutStatus || '拖中点平移 · 拖端点倾斜 · Alt 单格 · 点选后方向键微调'
          }}</span
        >
        <button
          type="button"
          class="text-control control-btn"
          aria-label="返回选择"
          data-tooltip="返回选择"
          data-shortcut="Esc"
          @click="chooseTool('select')"
        >
          <CircleCheck :size="16" /> 返回选择
        </button>
      </div>
      <div
        v-if="composition.tool === 'panel'"
        class="view--board-composition-editor composition-controls frame-bar"
        role="toolbar"
        aria-label="绘制画格"
        @keydown="handleKey"
        @wheel.stop
      >
        <PanelsTopLeft :size="16" />
        <span
          v-if="canvas?.drawingFrame"
          class="item-text"
          >{{ Math.round(canvas.drawingFrame.width) }} ×
          {{ Math.round(canvas.drawingFrame.height) }} px</span
        >
        <span
          v-else
          class="item-text"
          >拖动画格 · 按住 Alt 暂停吸附</span
        >
        <button
          v-if="canFramePage"
          class="text-control control-btn"
          :disabled="state?.busy || !!canvas?.drawingFrame"
          data-tooltip="沿安全边距创建整页画格"
          data-shortcut="Enter"
          @click="framePage"
        >
          按安全框建格
        </button>
        <button
          class="control-btn"
          aria-label="取消绘制画格"
          data-tooltip="取消"
          data-shortcut="Esc"
          @click="chooseTool('select')"
        >
          <X :size="16" />
        </button>
      </div>
      <div
        v-show="
          !canvas?.editingText &&
          !isRegionMode &&
          !['knife', 'panel', 'layout'].includes(composition.tool)
        "
        class="view--board-composition-editor composition-controls"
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
          :busy="isTechniqueBusy || state.busy"
          :failure="techniqueFailure"
          @clear-error="techniqueFailure = ''"
          @apply="applyTechnique"
        />
        <ScriptPlacement :panel="activePanel" />
        <CompositionCreateTools
          :hit="(e, whole) => canvas?.presetHit({ event: e, isWhole: whole })"
          :clear="() => canvas?.clearPreset()"
          @lettering="canvas?.editLettering({ layer: $event, isCreating: true })"
        />
        <button
          class="control-btn"
          data-tooltip="自由变换"
          data-shortcut="Ctrl+T"
          aria-label="自由变换"
          aria-keyshortcuts="Control+t"
          :aria-pressed="composition.transforming"
          :disabled="state?.busy || !layer || isLocked"
          @click="canvas?.beginTransform()"
        >
          <Scaling :size="16" />
        </button>
        <div
          v-if="composition.transforming"
          class="transform-confirm"
        >
          <button
            class="text-control control-btn"
            @click="canvas?.endTransform({ isCommitRequested: true })"
          >
            确认 <kbd class="shortcut-key">Enter</kbd>
          </button>
          <button
            class="text-control control-btn"
            @click="canvas?.endTransform()"
          >
            取消 <kbd class="shortcut-key">Esc</kbd>
          </button>
        </div>
        <button
          v-for="entry in tools.filter(
            (t) =>
              t.id !== 'balloon' &&
              (t.id !== 'region' || isRegionReady) &&
              (t.id !== 'layout' || page?.storyboard),
          )"
          :key="entry.id"
          class="control-btn"
          type="button"
          :class="{ 'is-text-control': entry.id === 'layout' }"
          :aria-label="entry.label"
          :data-tooltip="
            entry.id === 'layout' && !visiblePanels.length ? '先绘制画格' : entry.label
          "
          :data-shortcut="entry.key.toUpperCase()"
          :aria-pressed="composition.tool === entry.id"
          :disabled="state?.busy || !availableTools.includes(entry)"
          @click="chooseTool(entry.id)"
        >
          <component
            :is="entry.icon"
            :size="16"
          />
          <span
            v-if="entry.id === 'layout'"
            class="item-text"
            >{{ entry.label }}</span
          >
        </button>
        <button
          class="control-btn"
          type="button"
          :aria-pressed="layersOpen"
          :aria-label="layersOpen ? '收起图层' : '展开图层'"
          :title="layersOpen ? '收起图层' : '展开图层'"
          @click="emit('toggleLayers')"
        >
          <Layers3 :size="16" />
        </button>
        <button
          class="control-btn"
          :disabled="isCapturing || state?.busy || composition.transforming"
          :title="isCapturing ? '正在捕获…' : '捕获构图到画布'"
          aria-label="捕获构图到画布"
          @click="capture"
        >
          <Camera :size="16" />
        </button>
        <button
          class="control-btn"
          aria-label="聚焦精修"
          data-tooltip="聚焦精修"
          :aria-pressed="composition.focusMode"
          @click="emit('focusMode')"
        >
          <Focus :size="16" />
        </button>
        <button
          class="control-btn"
          title="更多操作"
          aria-label="更多操作"
          @click="showMore"
        >
          <Ellipsis :size="16" />
        </button>
        <Popover
          v-if="more"
          v-bind="more"
          label="更多操作"
          @close="more = undefined"
          ><div class="view--board-composition-editor composition-more">
            <button
              v-if="page?.layers.some((item) => item.storyboardTechniques?.length)"
              class="control-btn"
              type="button"
              :aria-pressed="isStoryboardGuides"
              @click="toggleStoryboardGuides"
            >
              <PanelsTopLeft :size="14" />分镜指引
            </button>
            <button
              class="control-btn"
              :disabled="state?.busy"
              @click="chooseTool('balloon')"
            >
              <MessageCircle :size="14" />绘制气泡 <kbd class="shortcut-key">B</kbd>
            </button>
            <button
              class="control-btn"
              :disabled="!canOrder"
              @click="orderPanels"
            >
              <ListOrdered :size="14" />画格读序 <kbd class="shortcut-key">R</kbd>
            </button>
            <button
              class="control-btn"
              :disabled="state?.busy"
              @click="emit('lock')"
            >
              <LockKeyhole :size="14" />锁定漫画页
            </button>
            <template v-if="composition.focusMode"
              ><button
                class="control-btn"
                aria-label="黑白缩略检查"
                title="黑白缩略检查"
                :aria-pressed="isValueChecked"
                @click="isValueChecked = !isValueChecked"
              >
                <Contrast :size="16" />
              </button>
              <button
                class="control-btn"
                aria-label="安全框与出血线"
                data-tooltip="安全框与 3 mm 出血参考线"
                :aria-pressed="composition.showGuides"
                @click="compositionService.toggleGuides()"
              >
                <ScanLine :size="16" />
              </button>
              <button
                class="text-control control-btn"
                @click="emit('frame', true)"
              >
                100%
              </button>
              <button
                class="text-control control-btn"
                @click="emit('frame')"
              >
                适配
              </button>
            </template>
          </div></Popover
        >
        <button
          type="button"
          class="finish-composition control-btn"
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

<script lang="ts" setup>
/** 在画布节点内编辑构图和分镜，协调分格、排字、参考素材以及返回画布的操作。 */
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
  Layers3,
  LayoutDashboard,
  Lasso,
  ListOrdered,
  MapPin,
  MessageCircle,
  MousePointer2,
  PanelsTopLeft,
  Scissors,
  Spline,
  Type,
  X,
} from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import { menuService, contextMenu } from '@/renderer/src/store/context-menu'
import {
  compositionService,
  composition,
  openCompositionEditor,
  type CompositionTool,
} from '@/renderer/src/store/composition-context'
import {
  isLayerLocked,
  isLayerVisible,
  linkedOriginal,
  visiblePrintLayers,
} from '@/shared/layer/layers'
import { defaultBinding } from '@/shared/book/book-spreads'
import { findCanvasBoard } from '@/shared/board/element'
import type { Page } from '@/shared/model'
import { buildTechniqueLayers, planTechniqueEdits } from '@/shared/storyboard'
import type { StoryboardTechnique } from '@/shared/library/storyboard-techniques'
import {
  imageSize,
  limitCoordinate,
  pagePixelScale,
  pasteOffset,
} from '@/renderer/src/service/board'
import { createFrameAction, newFrame } from '@/renderer/src/service/storyboard'
import { isRegionMode, isRegionReady, regionService } from '@/renderer/src/hook/artwork'
import {
  editorFeedback,
  editorSelection,
  activeRegion,
  selectedAnnotation,
  page,
  selected,
  state,
  annotationService,
  commandService,
  assetService,
} from '@/renderer/src/service/editor'
import { clipboardService } from '@/renderer/src/store/layer-clipboard'
import Popover from '@/renderer/src/component/Popover.vue'
import { placeScriptLine, scriptLineMime } from '@/renderer/src/service/script'
import StoryboardTechniquePicker from '@/renderer/src/view/storyboard/StoryboardTechniquePicker.vue'
import ScriptPlacement from '@/renderer/src/view/script/ScriptPlacement.vue'
import PanelSplitBar from '@/renderer/src/view/storyboard/PanelSplitBar.vue'
import PanelOrderDialog from '@/renderer/src/view/storyboard/PanelOrderDialog.vue'
import ImageFramingDialog from '@/renderer/src/view/artwork/ImageFramingDialog.vue'
import InkRepairDialog from '@/renderer/src/view/artwork/InkRepairDialog.vue'
import RegionBar from '@/renderer/src/view/artwork/RegionBar.vue'
import PrintPage from '@/renderer/src/view/export/PrintPage.vue'

import CompositionCreateTools from './CompositionCreateTools.vue'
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
const showMore = (event: MouseEvent) => {
  const bounds = (event.currentTarget as Element).getBoundingClientRect()
  more.value = { x: bounds.left, y: bounds.bottom }
}
const isCapturing = ref(false)
const capture = async () => {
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
    isCapturing.value
  ) {
    return
  }
  isCapturing.value = true
  try {
    await commandService.run(async () => {
      const asset = await window.chiyo.captureComposition({
        pageId: card.pageId,
        revision: project.revision,
        view: 'visible',
      })
      if (state.value?.project.id !== project.id) {
        return
      }
      const target = findCanvasBoard(state.value.project, boardId)
      if (!target) {
        throw new UserIssue('构图已存为工作图，原画布已关闭')
      }
      const operationResult = await commandService.execute({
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
      if (!operationResult.success) {
        editorFeedback.reportError('构图已存为工作图，放入画布失败：' + operationResult.message)
      } else {
        editorFeedback.notify('已将「' + asset.name + '」放入当前画布')
      }
    })
  } finally {
    isCapturing.value = false
  }
}
const isValueChecked = ref(false)
const isStoryboardGuides = ref(true)
const toggleStoryboardGuides = () => {
  isStoryboardGuides.value = !isStoryboardGuides.value
  more.value = undefined
}
const visiblePanels = computed(() =>
  page.value ? visiblePrintLayers(page.value).filter((l) => l.kind === 'panel') : [],
)
const canOrder = computed(
  () =>
    !state.value?.busy &&
    !composition.transforming &&
    !splitBar.value?.division &&
    visiblePanels.value.length > 0,
)
const orderPanels = () => {
  if (!canOrder.value) return
  more.value = undefined
  compositionService.startPanelOrder()
}
const closeOrder = () => {
  compositionService.endPanelOrder()
  root.value?.focus({ preventScroll: true })
}
const framing = computed(() => {
  if (!composition.framingId || page.value?.id !== props.pageId) return
  const hit = page.value.layers.find((entry) => entry.id === composition.framingId)
  if (hit?.kind !== 'image' || !hit.parentId) return
  const target = linkedOriginal(page.value.layers, hit) ?? hit
  const panel = page.value.layers.find(
    (entry) => entry.id === target.parentId && entry.kind === 'panel',
  )
  const asset = state.value?.project.assets.find((entry) => entry.id === target.assetId)
  return panel && asset ? { layer: target, panel, asset } : undefined
})
const closeFraming = () => {
  compositionService.frameLayer()
  root.value?.focus({ preventScroll: true })
}
watch(framing, (value, previous) => {
  if (!value && previous && composition.framingId) {
    closeFraming()
  }
})
const root = ref<HTMLElement>()
const canvas = ref<InstanceType<typeof PageCanvas>>()
const splitBar = ref<InstanceType<typeof PanelSplitBar>>()
const isPageActive = computed(() => page.value?.id === props.pageId)
watch(
  () => !!canvas.value?.activeGesture || !!splitBar.value?.division,
  (active) => {
    if (composition.pageId === props.pageId) {
      compositionService.changeGesture({ isActive: active })
    }
  },
)
const layer = computed(() => (isPageActive.value ? selected.value : undefined))
const isLocked = computed(
  () => !!(layer.value && page.value && isLayerLocked(page.value.layers, layer.value)),
)
const activePanel = computed(() =>
  visiblePanels.value.find(
    (item) => item.id === layer.value?.id || item.id === layer.value?.parentId,
  ),
)
const techniquePicker = ref<InstanceType<typeof StoryboardTechniquePicker>>()
const isTechniqueBusy = ref(false)
const techniqueFailure = ref('')
const readDirection = computed(() => (state.value?.project.binding ?? defaultBinding).direction)
const openComposition = inject(openCompositionEditor)
watch(
  [techniquePicker, () => composition.openTechniques],
  ([picker, requested]) => {
    if (picker && requested && composition.pageId === props.pageId) {
      compositionService.finishTechniqueRequest()
      void picker.open()
    }
  },
  { flush: 'post' },
)
const applyTechnique = async (request: {
  technique: StoryboardTechnique
  beats: StoryboardTechnique['beats']
  mode: 'create' | 'apply' | 'new'
  startId?: string
  step?: number
  pageId: string
  revision: number
}) => {
  if (isTechniqueBusy.value) return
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
  isTechniqueBusy.value = true
  techniqueFailure.value = ''
  try {
    let newItemId: string | undefined
    let operationResult: Awaited<ReturnType<typeof commandService.execute>>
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
      next.layers = buildTechniqueLayers({
        page: next,
        technique: request.technique,
        direction: readDirection.value,
        beats: request.beats,
      })
      newItemId = crypto.randomUUID()
      const { offsetX, offsetY } = pasteOffset({
        entries: [item],
        existing: board.items,
        dx: item.width + 32,
        dy: 0,
      })
      operationResult = await commandService.execute(
        {
          type: 'page.add',
          draftOf: source.adopted === false && !source.variantGroupId ? 'standalone' : source.id,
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
      const edit = planTechniqueEdits({
        page: source,
        technique: request.technique,
        direction: readDirection.value,
        beats: request.beats,
        mode: request.mode,
        startId: request.startId,
        step: request.step,
      })
      operationResult = await commandService.execute({ ...edit, boardId }, request.revision)
    }
    if (!operationResult.success) {
      techniqueFailure.value = operationResult.message
      return
    }
    techniquePicker.value?.close()
    if (newItemId) {
      await nextTick()
      await openComposition?.(newItemId)
    }
    editorFeedback.notifyUndo('已应用「' + request.technique.name + '」')
  } catch (failure) {
    techniqueFailure.value = outcome.fromIssue(
      failure,
      '未能应用分镜方案，请核对目标画格。',
    ).message
  } finally {
    isTechniqueBusy.value = false
  }
}
const zoom = computed(() => {
  if (!page.value) {
    return 1
  }
  return pagePixelScale(props, page.value)
})

const tools = [
  { id: 'select', key: 'v', label: '选择', icon: MousePointer2 },
  { id: 'panel', key: 'f', label: '画格', icon: PanelsTopLeft },
  { id: 'knife', key: 'k', label: '切分画格', icon: Scissors },
  { id: 'layout', key: 'g', label: '调整版式', icon: LayoutDashboard },
  { id: 'nodes', key: 'n', label: '调整节点', icon: Spline },
  { id: 'balloon', key: 'b', label: '气泡', icon: MessageCircle },
  { id: 'text', key: 't', label: '文字', icon: Type },
  { id: 'region', key: 'l', label: '圈选修稿', icon: Lasso },
  { id: 'annotate', key: 'a', label: '批注', icon: MapPin },
] as const

const availableTools = computed(() =>
  tools.filter((entry) => {
    if (entry.id === 'region') return isRegionReady.value
    if (entry.id === 'layout') return page.value?.storyboard && visiblePanels.value.length > 0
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

watch([availableTools, () => composition.tool, activeRegion], ([entries]) => {
  if (isRegionMode.value && isRegionReady.value) {
    if (
      composition.tool === 'region-erase' &&
      (!activeRegion.value || activeRegion.value.inverted)
    ) {
      compositionService.selectTool('region')
    }
    return
  }
  if (
    (composition.tool === 'breakout' && layer.value?.kind === 'image' && layer.value.parentId) ||
    (composition.tool === 'tone-mask' &&
      layer.value?.kind === 'effect' &&
      layer.value.effect === 'tone')
  ) {
    return
  }
  if (!entries.some((entry) => entry.id === composition.tool)) {
    compositionService.selectTool('select')
  }
})

watch(isRegionMode, (on) => {
  if (!isPageActive.value) return
  if (on) {
    void nextTick(() => root.value?.focus({ preventScroll: true }))
  } else {
    editorSelection.clearRegion()
  }
})

watch(
  () => composition.focusMode,
  (focused, previous) => {
    if (previous && !focused) {
      root.value?.focus({ preventScroll: true })
    }
  },
  { flush: 'post' },
)

const chooseTool = (id: CompositionTool): void => {
  if (state.value?.busy || !isPageActive.value) {
    return
  }
  more.value = undefined
  canvas.value?.endTransform()
  canvas.value?.cancelGesture()
  if (id === 'region') {
    regionService.startRegion()
  } else {
    compositionService.selectTool(id)
  }
  root.value?.focus({ preventScroll: true })
}

const repairAsset = computed(() =>
  isRegionReady.value && isRegionMode.value && activeRegion.value && !activeRegion.value.inverted
    ? state.value?.project.assets.find((a) => a.id === layer.value?.assetId)
    : undefined,
)
const isRepairing = ref(false)
watch([() => repairAsset.value?.id, () => activeRegion.value?.id, () => layer.value?.id], () => {
  isRepairing.value = false
})
const canFramePage = computed(
  () =>
    page.value &&
    !page.value.layers.some((entry) => entry.kind === 'panel') &&
    Math.min(page.value.width, page.value.height) - 2 * page.value.margin >= 8,
)
const framePage = async () => {
  const paper = page.value
  if (
    !canFramePage.value ||
    !paper ||
    !state.value ||
    state.value.busy ||
    canvas.value?.drawingFrame
  )
    return
  const { margin, width, height } = paper
  const frame = newFrame({
    page: paper,
    start: [margin, margin],
    width: width - margin * 2,
    height: height - margin * 2,
  })
  frame.readingOrder = 1
  const operationResult = await commandService.execute(
    createFrameAction(paper, frame, state.value.project.assets),
    state.value.project.revision,
  )
  if (operationResult.success && paper.id === composition.pageId) {
    chooseTool('select')
  }
}

const handleKey = (event: KeyboardEvent): void => {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  const target = event.target as HTMLElement
  const isTyping =
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (composition.transforming) {
      canvas.value?.endTransform()
    } else if (canvas.value?.cancelGesture()) {
      return
    } else if (!isTyping && composition.tool !== 'select') {
      chooseTool('select')
    } else if (isTyping) {
      if (target instanceof HTMLInputElement && target.type === 'number') {
        target.value = String(composition.splitGap)
      }
      target.blur()
      root.value?.focus({ preventScroll: true })
    } else {
      if (composition.focusMode) {
        emit('focusMode')
      } else {
        emit('close')
      }
    }
    return
  }
  if (isTyping || event.altKey || (state.value?.busy && !selectedAnnotation.value)) {
    return
  }
  const key = event.key.toLowerCase()
  if (isRegionMode.value && key === 'l' && !event.ctrlKey && !event.metaKey) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat && !canvas.value?.activeGesture) {
      chooseTool('select')
    }
    return
  }
  if (isRegionMode.value && (event.key === 'Delete' || event.key === 'Backspace')) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) {
      void regionService.removeRegion()
    }
    return
  }
  if ((isRegionMode.value || composition.tool === 'layout') && canvas.value?.activeGesture) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (
    repairAsset.value &&
    key === 'enter' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !target.closest('button, [role="combobox"]')
  ) {
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat && !composition.activeGesture) {
      isRepairing.value = true
    }
    return
  }
  if (composition.tool === 'panel' && key === 'enter' && !target.closest('button')) {
    event.preventDefault()
    event.stopPropagation()
    void framePage()
    return
  }
  if (composition.tool === 'knife' && key === 'enter' && !target.closest('button')) {
    event.preventDefault()
    event.stopPropagation()
    void splitBar.value?.confirm()
    return
  }
  if (splitBar.value?.division && !['v', 'k'].includes(key)) return
  if (composition.transforming && key === 'enter') {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.endTransform({ isCommitRequested: true })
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
        clipboardService.copyLayer(layer.value.id)
      } else if (key === 'v') {
        void clipboardService.pasteLayers()
      } else if (key === 'd' && layer.value) {
        void clipboardService.duplicateLayer(layer.value.id)
      }
    }
    return
  }
  if (
    key === 'c' &&
    !event.repeat &&
    !composition.transforming &&
    page.value &&
    layer.value?.kind === 'image' &&
    layer.value.parentId &&
    layer.value.assetId &&
    !isLocked.value &&
    isLayerVisible(page.value.layers, layer.value)
  ) {
    event.preventDefault()
    event.stopPropagation()
    compositionService.frameLayer(layer.value.id)
    return
  }
  if (key === 'r' && canOrder.value && !event.repeat) {
    event.preventDefault()
    event.stopPropagation()
    orderPanels()
    return
  }
  if (
    composition.tool === 'select' &&
    layer.value &&
    /^Arrow(Left|Right|Up|Down)$/u.test(event.key)
  ) {
    event.preventDefault()
    event.stopPropagation()
    const step = event.shiftKey ? 10 : 1
    canvas.value?.nudge(
      (Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')) * step,
      (Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')) * step,
    )
    return
  }
  if (event.key === 'F2' && layer.value && !isLocked.value) {
    event.preventDefault()
    event.stopPropagation()
    if (!props.layersOpen) {
      emit('toggleLayers')
    }
    menuService.requestRename(layer.value.id)
    return
  }
  if (
    event.key === 'Enter' &&
    !target.closest('button') &&
    layer.value &&
    ['balloon', 'text'].includes(layer.value.kind) &&
    !isLocked.value
  ) {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.editLettering({ layer: layer.value })
    return
  }
  if (['Delete', 'Backspace'].includes(event.key) && (layer.value || selectedAnnotation.value)) {
    event.preventDefault()
    event.stopPropagation()
    void annotationService.deleteSelection(props.pageId)
    return
  }
  const active = availableTools.value.find((entry) => entry.key === key)
  if (active) {
    event.preventDefault()
    event.stopPropagation()
    chooseTool(active.id)
  }
}

const inspect = (kind: 'text' | 'annotation', id: string) => {
  compositionService.focusInspector({ kind, id })
}
// 侧栏与传送到外层的工具栏共享同一次画布编辑。
const sessionKey = (e: KeyboardEvent) => {
  if (
    !isPageActive.value ||
    e.defaultPrevented ||
    e.isComposing ||
    e.keyCode === 229 ||
    contextMenu.value
  )
    return
  const el = e.target as HTMLElement
  if (el.closest('dialog, [role="combobox"][aria-expanded="true"]')) return
  const isOutsidePaper = el === document.body || !!el.closest('.composition-sidebar')
  if (!isOutsidePaper && !el.closest('.board-composition-editor, .composition-controls')) return
  const key = e.key.toLowerCase()
  // 采用修补会移除打开弹窗的按钮。保存编辑后也可能只剩页面主体持有焦点，需要主动恢复。
  if (isOutsidePaper) {
    if (!root.value?.getClientRects().length || document.querySelector('dialog[open]')) return
    if (
      !e.altKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      (key === 'c' || key === 'r' || tools.some((entry) => entry.key === key))
    ) {
      handleKey(e)
      return
    }
  }
  const escape = e.key === 'Escape' && (composition.transforming || composition.tool !== 'select')
  const isShortcut = (e.ctrlKey || e.metaKey) && key === 't'
  if (escape || isShortcut || (composition.transforming && e.key === 'Enter')) {
    handleKey(e)
  }
}
const dragOver = (event: DragEvent): void => {
  if (event.dataTransfer?.types.some((type) => type === assetMime || type === scriptLineMime)) {
    event.preventDefault()
    event.stopPropagation()
    canvas.value?.hoverAsset(event.clientX, event.clientY)
    event.dataTransfer.dropEffect = 'copy'
  }
}

const dropAsset = (event: DragEvent): void => {
  const script = event.dataTransfer?.getData(scriptLineMime)
  if (script && isPageActive.value) {
    event.preventDefault()
    event.stopPropagation()
    const hit = canvas.value?.hoverAsset(event.clientX, event.clientY)
    canvas.value?.hoverAsset()
    try {
      const data: unknown = JSON.parse(script)
      if (
        !Array.isArray(data) ||
        data[0] !== props.pageId ||
        typeof data[1] !== 'number' ||
        data[2] !== state.value?.project.revision ||
        !hit
      ) {
        editorFeedback.notify(!hit ? '请将台词拖到画格内' : '剧本已变更，请重新选择台词')
        return
      }
      void placeScriptLine(data[1], hit, canvas.value?.point(event))
    } catch {
      return
    }
    return
  }
  const id = event.dataTransfer?.getData(assetMime)
  if (!id || !isPageActive.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  void placeAsset({ id, clientX: event.clientX, clientY: event.clientY })
}

const placeAsset = async ({
  id,
  clientX,
  clientY,
  viewId,
}: {
  id: string
  clientX: number
  clientY: number
  viewId?: string
}): Promise<boolean> => {
  if (!isPageActive.value) {
    return false
  }
  const asset = state.value?.project.assets.find((entry) => entry.id === id)
  const panel = canvas.value?.hoverAsset(clientX, clientY)
  canvas.value?.hoverAsset()
  return asset
    ? assetService.placeAsset({
        asset,
        destination: panel ?? null,
        view: asset.referenceViews?.find((v) => v.id === viewId),
        isGrayscale: undefined,
        drop: canvas.value?.point({ clientX, clientY }),
      })
    : false
}

const hoverAsset = (x?: number, y?: number) => {
  canvas.value?.hoverAsset(x, y)
}
defineExpose({ placeAsset, hoverAsset })

onMounted(() => {
  root.value?.focus({ preventScroll: true })
  window.addEventListener('keydown', sessionKey, true)
})
onUnmounted(() => window.removeEventListener('keydown', sessionKey, true))
</script>

<style lang="less" scoped>
:where(.view--board-composition-editor) {
  &.value-check {
    position: fixed;
    z-index: 30;
    right: 18px;
    bottom: 64px;
    width: 106px;
    pointer-events: none;
  }

  &.value-check :where(.vector-img, .lucide) {
    display: block;
    width: 100%;
    height: auto;
    max-height: 152px;
    filter: grayscale(1) contrast(1.5);
  }

  &.value-check .control-btn {
    position: absolute;
    top: -22px;
    right: 0;
    height: 22px;
    min-height: 0;
    pointer-events: auto;
  }

  &.board-composition-editor {
    position: relative;
    width: 100%;
    height: 100%;
  }

  &.frame-bar {
    padding-left: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  &.frame-bar .item-text {
    margin-inline: 6px;
  }

  &.layout-bar .item-text.is-limit {
    color: var(--warn);
  }

  &.layout-bar .item-text {
    min-width: min(280px, 42vw);
    font-size: 12px;
    text-align: center;
  }

  &.frame-bar :is(.text-control, .is-text-control) {
    background: var(--surface-raised);
  }

  .transform-confirm {
    position: absolute;
    top: calc(100% + 4px);
    display: flex;
    gap: 3px;
    padding: 4px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    white-space: nowrap;
  }

  &.composition-more {
    display: grid;
    gap: 4px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  &.composition-more .field-label {
    grid-column: 1 / -1;
  }
}
</style>
