<script setup lang="ts">
import { computed, onMounted, ref, useId } from 'vue'
import { Crop, Grid3x3, Minus, Plus, Undo2, Redo2, RotateCcw, ScanEye, X } from 'lucide-vue-next'
import { paperPolygon, reframedMask } from '../../../shared/breakout'
import { alignedPatches, draftLayerIds, isLayerLocked } from '../../../shared/layers'
import { localPoint, panelVertices } from '../../../shared/panel-geometry'
import { resolveAnchor } from '../../../shared/tail-anchor'
import type { Asset, Layer, Page } from '../../../shared/model'
import { centered, placedArtwork } from '../board/image-framing'
import { useImageFraming } from '../board/use-image-framing'
import { useAnimatedDialog } from '../backdrop-close'
import { assetUrl, cloneEditorSnapshot, error, execute, notifyUndo, state } from '../editor'
import { readerCrop } from '../reader-frames'
import ReaderFrame from './ReaderFrame.vue'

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
const committing = ref(false)
const whole = ref(false)
const grid = ref(false)
const lettering = ref(true)
const paper = cloneEditorSnapshot(props.page)
const saved = JSON.stringify(paper)
const original = paper.layers.find((l) => l.id === props.layer.id)!
const frame = paper.layers.find((l) => l.id === props.panel.id)!
const source = { ...props.asset }
const linked = alignedPatches(paper.layers, original)
const placements = ['start', 'center', 'end'] as const
const horizontal = source.width / source.height < frame.width / frame.height
const fitAvailable = frame.shape === 'rectangle' && !!placedArtwork(frame, source, 'center')
const drafts = draftLayerIds(paper.layers).has(original.id)
const closeUp = readerCrop(paper, frame)
const area = computed(() =>
  whole.value ? { x: 0, y: 0, width: paper.width, height: paper.height } : closeUp,
)
const {
  box,
  current,
  crop,
  changed,
  comparing,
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
const stale = computed(
  () =>
    !committing.value &&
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
  if (!changed.value) return { layer: original }
  const next = { ...original, ...adjustment.value }
  try {
    if (linked.some((p) => isLayerLocked(paper.layers, p)))
      throw new Error('请先解锁原稿的修稿层。')
    if (original.breakoutMask) next.breakoutMask = reframedMask(original, next, source)
    const patches = new Map(
      linked.map((p) => {
        const art = { ...p, ...adjustment.value }
        if (p.breakoutMask) art.breakoutMask = reframedMask(p, art, source)
        return [p.id, art] as const
      }),
    )
    return { layer: next, patches }
  } catch (err) {
    return { layer: original, failure: err instanceof Error ? err.message : String(err) }
  }
})
const framedPaper = computed(() => {
  if (!changed.value) return paper
  return {
    ...paper,
    layers: paper.layers.map((l) =>
      l.id === original.id ? preview.value.layer : (preview.value.patches?.get(l.id) ?? l),
    ),
  }
})
const anchors = paper.layers.flatMap((balloon) =>
  (balloon.tails ?? []).flatMap(({ anchor }) =>
    anchor?.layerId === original.id && resolveAnchor(paper, props.assets, balloon, anchor).tip
      ? [{ balloon, anchor }]
      : [],
  ),
)
const displayed = computed(() => {
  let layers = comparing.value ? paper.layers : framedPaper.value.layers
  if (!lettering.value) layers = layers.filter((l) => l.kind !== 'text' && l.kind !== 'balloon')
  return { ...paper, layers }
})
const initialCrop = crop.value
const rect = computed(() => {
  const [left, top, right, bottom] = comparing.value ? initialCrop : crop.value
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
  const art = comparing.value ? original : preview.value.layer
  return outline
    .map((p) => localPoint(art, p))
    .map(([px, py]) => [x + (px / art.width) * width, y + (py / art.height) * height].join(','))
    .join(' ')
})
const warning = computed(() => {
  if (stale.value) return '原稿已变更，请关闭后重新取景。'
  if (preview.value.failure) return preview.value.failure
  if (!changed.value) return ''
  const warnings: string[] = []
  if (original.breakoutMask && !preview.value.layer.breakoutMask)
    warnings.push('破框轮廓已移出取景，应用后将清除。')
  const missing = anchors.filter(
    ({ balloon, anchor }) => !resolveAnchor(framedPaper.value, props.assets, balloon, anchor).tip,
  )
  if (missing.length) warnings.push(missing.length + ' 处气泡落点无法跟随，将保留原位置。')
  if (original.followArtVersion) warnings.push('应用后此图层将停止跟随系列版本。')
  return warnings.join(' ')
})
const allowed = computed(
  () =>
    changed.value &&
    !comparing.value &&
    !drag.value &&
    !stale.value &&
    !preview.value.failure &&
    !committing.value &&
    !state.value?.busy,
)
async function apply() {
  if (!allowed.value || !state.value) return
  committing.value = true
  try {
    await execute(
      {
        type: 'layer.update',
        pageId: paper.id,
        id: original.id,
        patch: adjustment.value,
      },
      state.value.project.revision,
    )
    if (error.value) return
    notifyUndo('已调整「' + frame.name + '」的取景')
    close()
  } finally {
    committing.value = false
  }
}
function compare(event: PointerEvent) {
  if (event.button || !event.isPrimary || drag.value) return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  comparing.value = true
}
function handleKey(event: KeyboardEvent) {
  if (event.isComposing || event.altKey || committing.value) return
  if (
    event.key === 'Enter' &&
    !(event.target instanceof HTMLElement && event.target.closest('button:focus-visible'))
  ) {
    event.preventDefault()
    void apply()
  } else if (shortcut(event)) event.preventDefault()
}
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.focus()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="framing-dialog paper-dialog"
    tabindex="-1"
    aria-label="调整取景"
    @keydown.stop="handleKey"
    @keyup.space.prevent.stop="comparing = false"
    @cancel.prevent="!committing && close()"
    @contextmenu.prevent
  >
    <header>
      <Crop :size="18" />
      <h2>调整取景</h2>
      <span>{{ paper.name }} · {{ frame.name }}</span>
      <div
        role="group"
        aria-label="预览范围"
        class="segmented"
      >
        <button
          :aria-pressed="!whole"
          @click="whole = false"
        >
          画格
        </button>
        <button
          :aria-pressed="whole"
          @click="whole = true"
        >
          整页
        </button>
      </div>
      <button
        aria-label="关闭"
        class="icon-button"
        :disabled="committing"
        @click="close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section>
        <div class="stage">
          <ReaderFrame
            :key="Number(whole)"
            :page="displayed"
            :frame="frame"
            :assets="assets"
            :area="area"
            :include-drafts="drafts"
            :fit-width="false"
          />
          <svg
            class="pan-surface"
            :viewBox="[area.x, area.y, area.width, area.height].join(' ')"
            aria-label="拖动画稿，滚轮缩放"
            @wheel.prevent.stop="wheel"
            @pointerdown.prevent="begin($event)"
            @pointermove="move($event)"
            @pointerup="move($event, true)"
            @pointercancel="cancel"
            @lostpointercapture="cancel"
          >
            <g
              v-if="grid && !comparing"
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
                      :x1="(frame.width * i) / 3"
                      :x2="(frame.width * i) / 3"
                      :y2="frame.height"
                    />
                    <line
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
            v-if="comparing"
            class="before"
            >调整前</span
          >
        </div>
        <p>拖动画稿平移 · 滚轮或 Shift 拖动缩放 · 方向键微调</p>
      </section>
      <aside>
        <div class="caption">
          <strong>原图</strong><span>{{ source.width }} × {{ source.height }} px</span>
        </div>
        <svg
          class="source"
          :viewBox="'0 0 ' + source.width + ' ' + source.height"
          aria-label="拖动取景框"
          @pointerdown.prevent="begin($event, true)"
          @pointermove="move($event)"
          @pointerup="move($event, true)"
          @pointercancel="cancel"
          @lostpointercapture="cancel"
        >
          <image
            :href="assetUrl(source.id)"
            :width="source.width"
            :height="source.height"
          />
          <svg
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
        <p>在原图上拖动取景框，或点选新的中心。</p>
        <div class="caption">
          <strong>缩放</strong
          ><output>{{ Math.round((comparing ? initial : current).zoom * 100) }}%</output>
        </div>
        <div class="zoom-controls">
          <button
            class="icon-button"
            aria-label="缩小"
            :disabled="current.zoom <= 1"
            @click="zoom(current.zoom / 1.1)"
          >
            <Minus :size="16" />
          </button>
          <input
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
            class="icon-button"
            aria-label="放大"
            :disabled="current.zoom >= maxZoom"
            @click="zoom(current.zoom * 1.1)"
          >
            <Plus :size="16" />
          </button>
        </div>
        <div class="row">
          <button @click="set({ ...centered, placement: 'cover' })">居中铺满</button>
          <button @click="set({ ...current, cx: 0.5, cy: 0.5 })">仅居中</button>
        </div>
        <div
          v-if="fitAvailable"
          class="row fit-row"
          role="group"
          aria-label="完整入格"
        >
          <span>完整入格</span>
          <button
            v-for="(placement, i) in placements"
            :key="placement"
            :aria-pressed="current.placement === placement && current.zoom === 1"
            @click="set({ ...centered, placement })"
          >
            {{ (horizontal ? ['靠左', '居中', '靠右'] : ['靠上', '居中', '靠下'])[i] }}
          </button>
        </div>
        <p v-if="linked.length">同步调整 {{ linked.length }} 个修稿层。</p>
        <div class="row toggles">
          <button
            :aria-pressed="grid"
            @click="grid = !grid"
          >
            <Grid3x3 :size="14" />九宫格
          </button>
          <button
            :aria-pressed="lettering"
            @click="lettering = !lettering"
          >
            显示台词
          </button>
        </div>
        <p v-if="drafts">预览包含草稿图层。</p>
        <p
          v-if="warning"
          class="warning"
          role="alert"
        >
          {{ warning }}
        </p>
      </aside>
    </div>
    <footer>
      <button
        aria-label="撤销取景"
        class="icon-button"
        title="撤销取景 (Ctrl+Z)"
        :disabled="!undo.length"
        @click="step(true)"
      >
        <Undo2 :size="16" />
      </button>
      <button
        aria-label="重做取景"
        class="icon-button"
        title="重做取景 (Ctrl+Shift+Z)"
        :disabled="!redo.length"
        @click="step(false)"
      >
        <Redo2 :size="16" />
      </button>
      <button
        :disabled="!changed"
        @click="set(initial)"
      >
        <RotateCcw :size="15" />还原
      </button>
      <button
        :aria-pressed="comparing"
        :disabled="!changed"
        @pointerdown.prevent="compare"
        @lostpointercapture="comparing = false"
      >
        <ScanEye :size="16" />按住对比 <kbd>空格</kbd>
      </button>
      <span></span>
      <button
        :disabled="committing"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary"
        :disabled="!allowed"
        @click="apply"
      >
        应用取景
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.framing-dialog {
  width: min(1140px, 94vw);
  height: min(800px, 90vh);
}

.stage {
  position: relative;
  min-height: 0;
  min-width: 0;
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
  user-select: none;
  touch-action: none;
  cursor: grab;
  width: 100%;
}

.pan-surface {
  position: absolute;
  inset: 0;
  height: 100%;
}

.thirds line {
  stroke: #fffd;
  vector-effect: non-scaling-stroke;
  filter: drop-shadow(0 0 1px #000);
}

.framing-dialog aside {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
  padding: 20px;
}

.source {
  display: block;
  min-height: 124px;
  max-height: 280px;
  flex: 1 1 260px;
  background: #141518;
}

.source:active,
.pan-surface:active {
  cursor: grabbing;
}

footer button {
  user-select: none;
}

.caption,
.zoom-controls,
.row {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  font-variant-numeric: tabular-nums;
}

.caption span {
  font-size: 12px;
  color: var(--text-muted);
}

p + .caption {
  margin-top: 10px;
}

.zoom-controls input,
.row button {
  flex: 1;
  min-width: 0;
}

.toggles {
  margin-top: 6px;
  border-top: 1px solid var(--line);
  padding-top: 16px;
}

.fit-row {
  color: var(--text-muted);
  font-size: 12px;
  gap: 4px;
}

.fit-row button {
  padding-inline: 5px;
}

.fit-row button[aria-pressed='true'] {
  background: var(--surface-raised);
  color: var(--text);
  border-color: var(--text-muted);
}

.toggles button:not([aria-pressed='true']) {
  background: transparent;
  color: var(--text-muted);
}
</style>
