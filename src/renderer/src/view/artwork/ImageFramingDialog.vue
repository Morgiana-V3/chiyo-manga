<template>
  <dialog
    ref="dialog"
    class="view--image-framing-dialog framing-dialog paper-dialog dialog-panel"
    tabindex="-1"
    aria-label="调整取景"
    @keydown.stop="handleKey"
    @keyup.space.prevent.stop="isComparing = false"
    @cancel.prevent="dismiss"
    @contextmenu.prevent
  >
    <header class="section-heading-row">
      <Crop :size="18" />
      <h2 class="section-title">调整取景</h2>
      <span class="item-text">{{ paper.name }} · {{ frame.name }}</span>
      <div
        role="group"
        aria-label="预览范围"
        class="segmented"
      >
        <button
          class="control-btn"
          :aria-pressed="!isWhole"
          @click="isWhole = false"
        >
          画格
        </button>
        <button
          class="control-btn"
          :aria-pressed="isWhole"
          @click="isWhole = true"
        >
          整页
        </button>
      </div>
      <button
        aria-label="关闭"
        class="icon-button control-btn"
        :disabled="isCommitting"
        @click="dismiss"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section class="content-section">
        <div class="stage">
          <ReaderFrame
            :key="Number(isWhole)"
            :page="displayed"
            :frame="frame"
            :assets="assets"
            :area="area"
            :include-drafts="isDrafts"
            :fit-width="false"
          />
          <svg
            class="pan-surface vector-img"
            :viewBox="[area.x, area.y, area.width, area.height].join(' ')"
            aria-label="拖动画稿，滚轮缩放"
            @wheel.prevent.stop="wheel"
            @pointerdown.prevent="begin({ event: $event })"
            @pointermove="move({ event: $event })"
            @pointerup="move({ event: $event, isFinished: true })"
            @pointercancel="cancel"
            @lostpointercapture="cancel"
          >
            <g
              v-if="isGrid && !isComparing"
              class="thirds"
              pointer-events="none"
            >
              <clipPath :id="gridId">
                <polygon :points="outline.map((p) => p.join(',')).join(' ')" />
              </clipPath>
              <g :clip-path="'url(#' + gridId + ')'">
                <g
                  :transform="
                    'translate(' +
                    frame.x +
                    ' ' +
                    frame.y +
                    ') rotate(' +
                    frame.rotation +
                    ' ' +
                    frame.width / 2 +
                    ' ' +
                    frame.height / 2 +
                    ')'
                  "
                >
                  <template
                    v-for="i in [1, 2]"
                    :key="i"
                  >
                    <line
                      class="shape-line"
                      :x1="(frame.width * i) / 3"
                      :x2="(frame.width * i) / 3"
                      :y2="frame.height"
                    />
                    <line
                      class="shape-line"
                      :y1="(frame.height * i) / 3"
                      :y2="(frame.height * i) / 3"
                      :x2="frame.width"
                    />
                  </template>
                </g>
              </g>
            </g>
          </svg>
          <span
            v-if="isComparing"
            class="before item-text"
            >调整前</span
          >
        </div>
        <p class="desc-text">拖动画稿平移 · 滚轮或 Shift 拖动缩放 · 方向键微调</p>
      </section>
      <aside class="side-content">
        <div class="caption">
          <strong class="emphasis-text">原图</strong
          ><span class="item-text">{{ source.width }} × {{ source.height }} px</span>
        </div>
        <svg
          class="source vector-img"
          :viewBox="'0 0 ' + source.width + ' ' + source.height"
          aria-label="拖动取景框"
          @pointerdown.prevent="begin({ event: $event, isSource: true })"
          @pointermove="move({ event: $event })"
          @pointerup="move({ event: $event, isFinished: true })"
          @pointercancel="cancel"
          @lostpointercapture="cancel"
        >
          <image
            :href="assetUrl(source.id)"
            :width="source.width"
            :height="source.height"
          />
          <svg
            class="vector-img"
            :width="source.width"
            :height="source.height"
            overflow="hidden"
          >
            <path
              :d="maskPath"
              fill="#090a0ec9"
              fill-rule="evenodd"
            />
            <clipPath :id="gridId + '-crop'"><rect v-bind="rect" /></clipPath>
            <polygon
              v-if="!original.breakout"
              :points="clipped"
              :clip-path="'url(#' + gridId + '-crop)'"
              fill="none"
              stroke="#fffc"
              vector-effect="non-scaling-stroke"
              stroke-dasharray="4 3"
            />
            <rect
              v-bind="rect"
              stroke="white"
              vector-effect="non-scaling-stroke"
              stroke-width="2"
              fill="none"
            />
          </svg>
        </svg>
        <p class="desc-text">在原图上拖动取景框，或点选新的中心。</p>
        <div class="caption">
          <strong class="emphasis-text">缩放</strong
          ><output class="result-text"
            >{{ Math.round((isComparing ? initial : current).zoom * 100) }}%</output
          >
        </div>
        <div class="zoom-controls">
          <button
            class="icon-button control-btn"
            aria-label="缩小"
            :disabled="current.zoom <= 1"
            @click="zoom(current.zoom / 1.1)"
          >
            <Minus :size="16" />
          </button>
          <input
            class="field-input"
            aria-label="取景缩放"
            type="range"
            min="0"
            :max="Math.log(maxZoom)"
            step="any"
            :value="Math.log(current.zoom)"
            :aria-valuetext="Math.round(current.zoom * 100) + '%'"
            @input="zoom(Math.exp(($event.target as HTMLInputElement).valueAsNumber), 'range')"
          />
          <button
            class="icon-button control-btn"
            aria-label="放大"
            :disabled="current.zoom >= maxZoom"
            @click="zoom(current.zoom * 1.1)"
          >
            <Plus :size="16" />
          </button>
        </div>
        <div class="row">
          <button
            class="control-btn"
            @click="set({ ...centered, placement: 'cover' })"
          >
            居中铺满
          </button>
          <button
            class="control-btn"
            @click="set({ ...current, cx: 0.5, cy: 0.5 })"
          >
            仅居中
          </button>
        </div>
        <div
          v-if="isFitAvailable"
          class="row fit-row"
          role="group"
          aria-label="完整入格"
        >
          <span class="item-text">完整入格</span>
          <button
            v-for="(placement, i) in placements"
            :key="placement"
            class="control-btn"
            :aria-pressed="current.placement === placement && current.zoom === 1"
            @click="set({ ...centered, placement })"
          >
            {{ (isHorizontal ? ['靠左', '居中', '靠右'] : ['靠上', '居中', '靠下'])[i] }}
          </button>
        </div>
        <p
          v-if="linked.length"
          class="desc-text"
        >
          同步调整 {{ linked.length }} 个修稿层。
        </p>
        <div class="row toggles">
          <button
            class="control-btn"
            :aria-pressed="isGrid"
            @click="isGrid = !isGrid"
          >
            <Grid3x3 :size="14" />九宫格
          </button>
          <button
            class="control-btn"
            :aria-pressed="isLettering"
            @click="isLettering = !isLettering"
          >
            显示台词
          </button>
        </div>
        <p
          v-if="isDrafts"
          class="desc-text"
        >
          预览包含草稿图层。
        </p>
        <p
          v-if="warning"
          class="warning desc-text"
          role="alert"
        >
          {{ warning }}
        </p>
      </aside>
    </div>
    <footer class="section-footer">
      <button
        aria-label="撤销取景"
        class="icon-button control-btn"
        title="撤销取景 (Ctrl+Z)"
        :disabled="!undo.length"
        @click="step({ isBack: true })"
      >
        <Undo2 :size="16" />
      </button>
      <button
        aria-label="重做取景"
        class="icon-button control-btn"
        title="重做取景 (Ctrl+Shift+Z)"
        :disabled="!redo.length"
        @click="step({ isBack: false })"
      >
        <Redo2 :size="16" />
      </button>
      <button
        class="control-btn"
        :disabled="!hasChanged"
        @click="set(initial)"
      >
        <RotateCcw :size="15" />还原
      </button>
      <button
        class="control-btn"
        :aria-pressed="isComparing"
        :disabled="!hasChanged"
        @pointerdown.prevent="compare"
        @lostpointercapture="isComparing = false"
      >
        <ScanEye :size="16" />按住对比 <kbd class="shortcut-key">空格</kbd>
      </button>
      <span class="item-text"></span>
      <button
        class="control-btn"
        :disabled="isCommitting"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary control-btn"
        :disabled="!isAllowed"
        @click="apply"
      >
        应用取景
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 预览原图在目标框内的构图，支持平移、缩放和确认取景。 */
import { computed, onMounted, ref, useId } from 'vue'
import { Crop, Grid3x3, Minus, Plus, Undo2, Redo2, RotateCcw, ScanEye, X } from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import { paperPolygon, reframedMask } from '@/shared/artwork/breakout'
import { alignedPatches, draftLayerIds, isLayerLocked } from '@/shared/layer/layers'
import { localPoint, panelVertices } from '@/shared/panel/panel-geometry'
import { resolveAnchor } from '@/shared/lettering/tail-anchor'
import type { Asset, Layer, Page } from '@/shared/model'
import { centered, placedArtwork } from '@/renderer/src/service/artwork'
import { useImageFraming } from '@/renderer/src/hook/artwork'
import {
  editorFeedback,
  assetUrl,
  cloneEditorSnapshot,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { readerCrop } from '@/shared/book/reader-frames'
import ReaderFrame from '@/renderer/src/view/book/ReaderFrame.vue'

const props = defineProps<{
  page: Page
  layer: Layer
  panel: Layer
  asset: Asset
  assets: Asset[]
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const isCommitting = ref(false)
const isWhole = ref(false)
const isGrid = ref(false)
const isLettering = ref(true)
const paper = cloneEditorSnapshot(props.page)
const saved = JSON.stringify(paper)
const original = paper.layers.find((l) => l.id === props.layer.id)!
const frame = paper.layers.find((l) => l.id === props.panel.id)!
const source = { ...props.asset }
const linked = alignedPatches(paper.layers, original)
const placements = ['start', 'center', 'end'] as const
const isHorizontal = source.width / source.height < frame.width / frame.height
const isFitAvailable = frame.shape === 'rectangle' && !!placedArtwork(frame, source, 'center')
const isDrafts = draftLayerIds(paper.layers).has(original.id)
const closeUp = readerCrop(paper, frame)
const area = computed(() =>
  isWhole.value ? { x: 0, y: 0, width: paper.width, height: paper.height } : closeUp,
)
const {
  box,
  current,
  crop,
  changed: hasChanged,
  comparing: isComparing,
  drag,
  undo,
  redo,
  step,
  set,
  zoom,
  wheel,
  begin,
  move,
  cancel,
  shortcut,
  initial,
  maxZoom,
} = useImageFraming(original, source, frame)
const isStale = computed(
  () =>
    !isCommitting.value &&
    (JSON.stringify(props.page) !== saved ||
      isLayerLocked(props.page.layers, props.layer) ||
      props.asset.width !== source.width ||
      props.asset.height !== source.height),
)
const gridId = 'grid-' + useId().replaceAll(':', '')
const outline = paperPolygon(frame, panelVertices(frame))
const adjustment = computed(() => ({
  ...box.value,
  sourceCrop: crop.value,
  followArtVersion: false,
}))
const preview = computed(() => {
  if (!hasChanged.value) return { layer: original }
  const next = { ...original, ...adjustment.value }
  try {
    if (linked.some((p) => isLayerLocked(paper.layers, p))) {
      throw new UserIssue('请先解锁原稿的修稿层。')
    }
    if (original.breakoutMask) {
      next.breakoutMask = reframedMask(original, next, source)
    }
    const patches = new Map(
      linked.map((p) => {
        const art = { ...p, ...adjustment.value }
        if (p.breakoutMask) {
          art.breakoutMask = reframedMask(p, art, source)
        }
        return [p.id, art] as const
      }),
    )
    return { layer: next, patches }
  } catch (err) {
    return {
      layer: original,
      failure: outcome.fromIssue(err, '无法调整取景，请检查原图与裁切范围。').message,
    }
  }
})
const framedPaper = computed(() => {
  if (!hasChanged.value) return paper
  return {
    ...paper,
    layers: paper.layers.map((l) =>
      l.id === original.id ? preview.value.layer : (preview.value.patches?.get(l.id) ?? l),
    ),
  }
})
const anchors = paper.layers.flatMap((balloon) =>
  (balloon.tails ?? []).flatMap(({ anchor }) =>
    anchor?.layerId === original.id &&
    resolveAnchor({ page: paper, assets: props.assets, balloon, anchor }).tip
      ? [{ balloon, anchor }]
      : [],
  ),
)
const displayed = computed(() => {
  let layers = isComparing.value ? paper.layers : framedPaper.value.layers
  if (!isLettering.value) {
    layers = layers.filter((l) => l.kind !== 'text' && l.kind !== 'balloon')
  }
  return { ...paper, layers }
})
const initialCrop = crop.value
const rect = computed(() => {
  const [left, top, right, bottom] = isComparing.value ? initialCrop : crop.value
  return {
    x: left * source.width,
    y: top * source.height,
    width: (right - left) * source.width,
    height: (bottom - top) * source.height,
  }
})
const maskPath = computed(() => {
  const { x, y, width, height } = rect.value
  return `M0 0H${source.width}V${source.height}H0Z M${x} ${y}h${width}v${height}h-${width}Z`
})
const clipped = computed(() => {
  const { x, y, width, height } = rect.value
  const art = isComparing.value ? original : preview.value.layer
  return outline
    .map((p) => localPoint(art, p))
    .map(([px, py]) => [x + (px / art.width) * width, y + (py / art.height) * height].join(','))
    .join(' ')
})
const warning = computed(() => {
  if (isStale.value) return '原稿已变更，请关闭后重新取景。'
  if (preview.value.failure) return preview.value.failure
  if (!hasChanged.value) return ''
  const warnings: string[] = []
  if (original.breakoutMask && !preview.value.layer.breakoutMask) {
    warnings.push('破框轮廓已移出取景，应用后将清除。')
  }
  const missing = anchors.filter(
    ({ balloon, anchor }) =>
      !resolveAnchor({ page: framedPaper.value, assets: props.assets, balloon, anchor }).tip,
  )
  if (missing.length) {
    warnings.push(missing.length + ' 处气泡落点无法跟随，将保留原位置。')
  }
  if (original.followArtVersion) {
    warnings.push('应用后此图层将停止跟随系列版本。')
  }
  return warnings.join(' ')
})
const isAllowed = computed(
  () =>
    hasChanged.value &&
    !isComparing.value &&
    !drag.value &&
    !isStale.value &&
    !preview.value.failure &&
    !isCommitting.value &&
    !state.value?.busy,
)
const apply = async () => {
  if (!isAllowed.value || !state.value) return
  isCommitting.value = true
  try {
    const operationResult = await commandService.execute(
      {
        type: 'layer.update',
        pageId: paper.id,
        id: original.id,
        patch: adjustment.value,
      },
      state.value.project.revision,
    )
    if (!operationResult.success) return
    editorFeedback.notifyUndo('已调整「' + frame.name + '」的取景')
    close()
  } finally {
    isCommitting.value = false
  }
}
const dismiss = () => {
  if (isCommitting.value) return
  if (hasChanged.value) {
    editorFeedback.confirmDiscard('画稿取景', close)
  } else {
    close()
  }
}
const compare = (event: PointerEvent) => {
  if (event.button || !event.isPrimary || drag.value) return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  isComparing.value = true
}
const handleKey = (event: KeyboardEvent) => {
  if (event.isComposing || event.altKey || isCommitting.value) return
  if (
    event.key === 'Enter' &&
    !(event.target instanceof HTMLElement && event.target.closest('button:focus-visible'))
  ) {
    event.preventDefault()
    void apply()
  } else if (shortcut(event)) {
    event.preventDefault()
  }
}
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.focus()
})
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--image-framing-dialog) {
  &.framing-dialog {
    width: min(1140px, 94vw);
    height: min(800px, 90vh);
  }

  .stage {
    position: relative;
    min-width: 0;
    min-height: 0;
  }

  .before {
    position: absolute;
    inset: 12px auto auto 12px;
    padding: 5px 10px;
    border-radius: 5px;
    background: #141518e6;
    color: white;
    pointer-events: none;
  }

  .source,
  .pan-surface {
    width: 100%;
    cursor: grab;
    user-select: none;
    touch-action: none;
  }

  .pan-surface {
    position: absolute;
    inset: 0;
    height: 100%;
  }

  .thirds .shape-line {
    stroke: #fffd;
    vector-effect: non-scaling-stroke;
    filter: drop-shadow(0 0 1px #000);
  }

  &.framing-dialog .side-content {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 20px;
    overflow: auto;
  }

  .source {
    display: block;
    flex: 1 1 260px;
    min-height: 124px;
    max-height: 280px;
    background: #141518;
  }

  .source:active,
  .pan-surface:active {
    cursor: grabbing;
  }

  .section-footer .control-btn {
    user-select: none;
  }

  .caption,
  .zoom-controls,
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-variant-numeric: tabular-nums;
  }

  .caption .item-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .desc-text + .caption {
    margin-top: 10px;
  }

  .zoom-controls .field-input,
  .row .control-btn {
    flex: 1;
    min-width: 0;
  }

  .toggles {
    padding-top: 16px;
    margin-top: 6px;
    border-top: 1px solid var(--line);
  }

  .fit-row {
    gap: 4px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .fit-row .control-btn {
    padding-inline: 5px;
  }

  .fit-row .control-btn[aria-pressed='true'] {
    border-color: var(--text-muted);
    background: var(--surface-raised);
    color: var(--text);
  }

  .toggles .control-btn:not([aria-pressed='true']) {
    background: transparent;
    color: var(--text-muted);
  }
}
</style>
