<template>
  <aside
    v-if="activePage"
    ref="sidebar"
    class="view--composition-inspector-panel composition-inspector"
    :style="{ flexBasis: isFolded ? 'auto' : shownPercent + '%' }"
    aria-label="构图属性"
    @focusin="rememberInput"
    @keydown.esc.stop.prevent="cancelInput"
  >
    <div
      v-if="!isFolded"
      ref="divider"
      class="property-divider"
      tabindex="0"
      role="separator"
      aria-orientation="horizontal"
      aria-label="调整属性区高度"
      :aria-valuenow="shownPercent"
      :aria-valuetext="shownPercent + '%'"
      :aria-valuemin="25"
      :aria-valuemax="maxPercent"
      data-tooltip="拖动调整高度，双击还原，Shift 微调"
      data-shortcut="↑ ↓"
      @pointerdown="resizeStart"
      @pointermove="resizeMove"
      @pointerup="resizeEnd"
      @pointercancel="cancelResize()"
      @lostpointercapture="resizeEnd"
      @dblclick="setHeight(42)"
      @keydown.up.prevent.stop="resizeInspector(1, $event)"
      @keydown.down.prevent.stop="resizeInspector(-1, $event)"
      @keydown.end.prevent.stop="setHeight(maxPercent)"
      @keydown.home.prevent.stop="setHeight(42)"
    />
    <button
      type="button"
      class="property-toggle control-btn"
      :aria-label="isFolded ? '展开属性' : '收起属性'"
      :aria-expanded="!isFolded"
      @click="toggle"
    >
      <SlidersHorizontal :size="14" />
      <strong class="emphasis-text">{{ heading }}</strong>
      <span
        v-if="isFolded && layer && !isSettings"
        class="item-text"
        >{{ layer.name }}</span
      >
      <component
        :is="isFolded ? ChevronUp : ChevronDown"
        :size="15"
      />
    </button>
    <div
      v-show="!isFolded"
      ref="body"
      class="composition-layer-properties sidebar-scroll"
    >
      <fieldset
        v-if="isSettings"
        class="field-group"
        :disabled="isDisabled"
      >
        <div class="field-grid">
          <label
            v-for="field in pageFields"
            :key="field.key"
            class="field-label"
            >{{ field.label }}
            <input
              class="field-input"
              type="number"
              :min="field.min"
              :max="field.max"
              :value="activePage[field.key]"
              @change="
                commandService.execute({
                  type: 'page.update',
                  pageId: activePage.id,
                  patch: { [field.key]: Number(valueOf($event)) },
                })
              "
            />
          </label>
        </div>
        <button
          class="control-btn"
          @click="exportPng()"
        >
          导出当前页 PNG
        </button>
      </fieldset>
      <AnnotationInspector
        v-else-if="annotation"
        :key="activePage.id + annotation.id"
        :page-id="activePage.id"
        :annotation="annotation"
      />
      <template v-else-if="layer">
        <div class="composition-property-heading">
          <strong
            class="emphasis-text"
            :title="layer.name"
            >{{ layer.name }}</strong
          >
          <button
            type="button"
            class="icon-button control-btn"
            :title="isVisible ? '隐藏图层' : '显示图层'"
            :aria-label="isVisible ? '隐藏图层' : '显示图层'"
            :aria-pressed="isVisible"
            :disabled="isDisabled || isParentLocked"
            @click="patch({ visible: !layer.visible })"
          >
            <component
              :is="isVisible ? Eye : EyeOff"
              :size="15"
            />
          </button>
          <button
            type="button"
            class="icon-button control-btn"
            :title="isLocked ? '解锁图层' : '锁定图层'"
            :aria-label="isLocked ? '解锁图层' : '锁定图层'"
            :aria-pressed="isLocked"
            :disabled="isDisabled || isParentLocked"
            @click="patch({ locked: !layer.locked })"
          >
            <component
              :is="isLocked ? LockKeyhole : UnlockKeyhole"
              :size="15"
            />
          </button>
        </div>
        <div
          v-if="inheritedDraft"
          class="draft-tip"
        >
          <span class="item-text">「{{ inheritedDraft.name }}」属于草稿，此图层也不会导出。</span>
          <button
            class="control-btn"
            :disabled="isDisabled"
            @click="commandService.execute({ type: 'selection.set', id: inheritedDraft.id })"
          >
            查看上级
          </button>
        </div>
        <template v-if="textLayer">
          <label class="composition-text-field field-label">
            {{ letteringType }}
            <input
              v-if="textLayer.soundCurve"
              :key="textLayer.id"
              class="field-input"
              type="text"
              :value="textLayer.text"
              :disabled="isDisabled || isLocked"
              @change="changeSound"
              @keydown.enter="finishSound"
            />
            <textarea
              v-else
              :key="textLayer.id"
              class="memo-input"
              :value="textLayer.text"
              rows="2"
              maxlength="10000"
              :disabled="isDisabled || isLocked"
              @change="patch({ text: ($event.target as HTMLTextAreaElement).value })"
            />
          </label>
          <div class="composition-text-controls">
            <label class="field-label"
              >字号<input
                class="field-input"
                type="number"
                min="8"
                max="300"
                :value="textLayer.fontSize"
                :disabled="isDisabled || isLocked"
                @change="changeFont"
            /></label>
            <div
              v-if="!textLayer.soundCurve"
              class="composition-text-direction"
              role="group"
              aria-label="文字排版"
            >
              <button
                class="control-btn"
                type="button"
                :aria-pressed="!textLayer.vertical"
                :disabled="isDisabled || isLocked"
                @click="patch({ vertical: false })"
              >
                横排
              </button>
              <button
                class="control-btn"
                type="button"
                :aria-pressed="textLayer.vertical"
                :disabled="isDisabled || isLocked"
                @click="patch({ vertical: true })"
              >
                竖排
              </button>
            </div>
          </div>
        </template>
        <fieldset
          v-if="layer.kind !== 'group'"
          class="field-group"
          :disabled="isDisabled || isLocked"
        >
          <FontInspector
            v-if="textLayer && !textLayer.soundCurve"
            :layer="textLayer"
            :page-id="activePage.id"
          />
          <label
            v-if="textLayer?.vertical && !textLayer.soundCurve"
            class="field-label"
            ><input
              class="field-input"
              type="checkbox"
              :checked="textLayer.compactPunctuation"
              @change="patch({ compactPunctuation: !textLayer.compactPunctuation })"
            />挤压竖排点号</label
          >
          <StoryboardShotControl
            v-if="layer.kind === 'panel' && activePage.storyboard"
            :key="layer.id"
            :panel="layer"
            :board-id="boardId"
            :disabled="
              isDisabled || isLocked || composition.transforming || !!composition.activeGesture
            "
            @patch="patch"
          />
          <PanelShotControl
            v-else-if="layer.kind === 'panel' && !drafts.has(layer.id) && isVisible"
            :key="layer.id"
            :page="activePage"
            :panel="layer"
            :board-id="boardId"
            :item-id="editing.itemId"
            :disabled="
              isDisabled || isLocked || composition.transforming || !!composition.activeGesture
            "
          />
          <label
            v-if="isLineEffect"
            class="field-label"
            >效果层<Dropdown
              :model-value="layer.effect"
              :options="effectOptions"
              @update:model-value="patch({ effect: $event })"
          /></label>
          <ArtLayerInspector
            v-else
            :key="layer.id"
            :item-id="editing?.itemId"
            :layer="layer"
            :page="activePage"
          />
          <template v-if="layer.kind === 'effect' && layer.effect === 'tone'">
            <label class="field-label"
              >纹理<Dropdown
                :model-value="layer.pattern ?? 'dots'"
                :options="patternOptions"
                @update:model-value="patch({ pattern: $event })"
            /></label>
            <label class="field-label"
              ><input
                class="field-input"
                type="checkbox"
                :checked="layer.gradient"
                @change="patch({ gradient: !layer.gradient })"
              />渐变网点</label
            >
          </template>
          <label
            v-for="field in effectSliders"
            :key="layer.id + field.key"
            class="effect-slider field-label"
          >
            <span class="item-text">{{ field.label }}</span
            ><input
              class="field-input"
              type="range"
              :min="field.min"
              :max="field.max"
              :step="field.step"
              :value="field.value"
              @input="adjustSlider({ patch: { [field.key]: Number(valueOf($event)) } })"
              @change="
                adjustSlider({
                  patch: { [field.key]: Number(valueOf($event)) },
                  isCommitRequested: true,
                })
              "
              @pointercancel="editorSelection.clearLayerPreview"
              @blur="editorSelection.clearLayerPreview"
            /><output class="result-text">{{ field.value }}</output>
          </label>
          <BalloonInspector
            v-if="layer.kind === 'balloon' && editing"
            :layer="layer"
            :item-id="editing.itemId"
          />
          <template v-if="layer.kind === 'panel'">
            <div
              v-if="layer.storyboardTechniques?.length"
              class="shot-techniques"
            >
              <span
                v-for="tag in layer.storyboardTechniques"
                :key="tag.id"
                class="item-text"
              >
                <button
                  v-if="layer.storyboardTechniques.length > 1"
                  type="button"
                  class="guide-choice control-btn"
                  :aria-pressed="tag.id === layer.storyboardTechniques.at(-1)?.id"
                  :aria-label="'选作画布指引 ' + (techniqueNames.get(tag.id) ?? tag.id)"
                  title="使用这项技法的构图示意"
                  @click="showTechniqueGuide(tag.id)"
                >
                  {{ techniqueNames.get(tag.id) ?? tag.id }} · {{ tag.title }}
                </button>
                <template v-else
                  >{{ techniqueNames.get(tag.id) ?? tag.id }} · {{ tag.title }}</template
                >
                <button
                  type="button"
                  class="remove-shot-technique control-btn"
                  :aria-label="'移除技法标记 ' + (techniqueNames.get(tag.id) ?? tag.id)"
                  title="移除标记，保留分镜说明"
                  @click="removeTechnique(tag.id)"
                >
                  ×
                </button>
              </span>
            </div>
            <label class="field-label"
              >分镜说明
              <textarea
                :key="layer.id"
                class="memo-input"
                rows="3"
                maxlength="10000"
                :value="layer.prompt"
                @change="patch({ prompt: valueOf($event) })"
              />
            </label>
            <label class="field-label"
              >格框形状<Dropdown
                :model-value="layer.shape"
                :options="shapes"
                @update:model-value="setShape"
            /></label>
            <div class="field-grid">
              <label class="field-label"
                >阅读顺序<input
                  class="field-input"
                  type="number"
                  min="1"
                  max="500"
                  :value="layer.readingOrder ?? ''"
                  @change="patch({ readingOrder: Number(valueOf($event)) || null })"
              /></label>
              <label class="field-label"
                >线宽<input
                  class="field-input"
                  type="number"
                  min="0"
                  max="40"
                  :value="layer.strokeWidth"
                  @change="patch({ strokeWidth: Number(valueOf($event)) })"
              /></label>
            </div>
            <button
              v-if="composition.pageId === activePage?.id"
              class="control-btn"
              type="button"
              :disabled="isDisabled || composition.transforming"
              title="调整本页画格读序（R）"
              @click="compositionService.startPanelOrder()"
            >
              <ListOrdered :size="14" />画格读序
            </button>
          </template>
          <details class="disclosure">
            <summary class="disclosure-title">外观与位置</summary>
            <div
              v-if="layer.kind === 'panel'"
              class="segmented panel-paper"
              role="group"
              aria-label="格底"
            >
              <button
                v-for="(title, ink) in { '#ffffff': '白底', '#000000': '黑底', none: '透明' }"
                :key="ink"
                class="control-btn"
                type="button"
                :aria-pressed="layer.fill.toLowerCase() === ink"
                @click="setLayerFill(ink)"
              >
                {{ title }}
              </button>
            </div>
            <div class="field-grid">
              <label
                v-for="field in (
                  ['x', 'y', 'width', 'height', 'rotation', 'strokeWidth'] as const
                ).filter(
                  (key) =>
                    key !== 'strokeWidth' || layer?.kind === 'balloon' || layer?.kind === 'stroke',
                )"
                :key="field"
                class="field-label"
                >{{
                  {
                    x: 'X',
                    y: 'Y',
                    width: '宽度',
                    height: '高度',
                    rotation: '旋转',
                    strokeWidth: '线宽',
                  }[field]
                }}
                <input
                  class="field-input"
                  type="number"
                  :value="layer[field]"
                  @change="patch({ [field]: Number(valueOf($event)) })"
                />
              </label>
            </div>
            <label
              v-if="layer.kind !== 'panel'"
              class="field-label"
              >裁切到漫画格<Dropdown
                :model-value="layer.parentId ?? ''"
                :options="clipOptions"
                @update:model-value="patch({ parentId: $event || null })"
            /></label>
          </details>
        </fieldset>
        <div
          v-if="layer.kind === 'panel'"
          class="button-row"
        >
          <button
            class="control-btn"
            :disabled="isDisabled"
            @click="addAnnotation('local')"
          >
            添加局部批注
          </button>
          <button
            class="control-btn"
            :disabled="isDisabled"
            @click="addAnnotation('whole-panel')"
          >
            整格重绘批注
          </button>
          <button
            class="control-btn"
            :disabled="isDisabled"
            @click="exportPng({ panel: layer })"
          >
            导出单格 PNG</button
          ><button
            v-if="
              activePage.layers.some(
                (l) => l.parentId === layer?.id && (l.breakout || l.breakoutMask),
              )
            "
            class="control-btn"
            :disabled="isDisabled"
            @click="exportPng({ panel: layer, isIncludeBreakout: true })"
          >
            导出含出格部分
          </button>
        </div>
        <label class="field-label"
          ><input
            class="field-input"
            type="checkbox"
            :checked="layer.draft"
            :disabled="isDisabled || isLocked"
            @change="patch({ draft: !layer.draft })"
          />草稿层（不导出）</label
        >
        <label class="composition-opacity field-label">
          <span class="item-text">不透明度</span>
          <input
            :key="layer.id"
            class="field-input"
            type="range"
            min="0"
            max="100"
            :value="Math.round(layer.opacity * 100)"
            :disabled="isDisabled || isLocked"
            @input="adjustOpacity({ event: $event })"
            @pointercancel="editorSelection.clearLayerPreview"
            @blur="editorSelection.clearLayerPreview"
            @change="adjustOpacity({ event: $event, isCommitRequested: true })"
          />
          <span class="item-text">{{ Math.round(layer.opacity * 100) }}%</span>
        </label>
      </template>
    </div>
  </aside>
</template>

<script lang="ts" setup>
/** 根据所选图层显示属性编辑器，支持调整属性区高度及键盘操作。 */
import { computed, ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import {
  Eye,
  EyeOff,
  LockKeyhole,
  UnlockKeyhole,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  ListOrdered,
} from 'lucide-vue-next'

import { compositionService, composition } from '@/renderer/src/store/composition-context'
import {
  draftLayerIds,
  isLayerLocked,
  isLayerVisible,
  visiblePrintLayers,
} from '@/shared/layer/layers'
import type { Layer } from '@/shared/model'
import { soundEdit } from '@/shared/lettering/sound-presets'
import { validSoundText } from '@/shared/lettering/sound-lettering'
import { lineSettings } from '@/shared/layer/motion-lines'
import { panelVertices } from '@/shared/panel/panel-geometry'
import { storyboardTechniques } from '@/shared/library/storyboard-techniques'
import type { EditingComposition } from '@/renderer/src/hook/board'
import {
  editorFeedback,
  page,
  selected,
  selectedAnnotation,
  state,
  annotationService,
  editorSelection,
  commandService,
} from '@/renderer/src/service/editor'
import { printService } from '@/renderer/src/service/export'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import AnnotationInspector from '@/renderer/src/view/review/AnnotationInspector.vue'
import StoryboardShotControl from '@/renderer/src/view/storyboard/StoryboardShotControl.vue'
import PanelShotControl from '@/renderer/src/view/storyboard/PanelShotControl.vue'
import FontInspector from '@/renderer/src/view/lettering/FontInspector.vue'
import ArtLayerInspector from '@/renderer/src/view/layer/ArtLayerInspector.vue'
import BalloonInspector from '@/renderer/src/view/lettering/BalloonInspector.vue'

const props = defineProps<{ editing: EditingComposition; cardLocked?: boolean; boardId?: string }>()
const sidebar = ref<HTMLElement>()
const activePage = computed(() =>
  props.editing?.pageId === page.value?.id ? page.value : undefined,
)
const layer = computed(() => (activePage.value ? selected.value : undefined))
const techniqueNames = new Map(
  storyboardTechniques.map((technique) => [technique.id, technique.name]),
)
const annotation = computed(() => (activePage.value ? selectedAnnotation.value : undefined))
const textLayer = computed(() =>
  ['text', 'balloon'].includes(layer.value?.kind ?? '') ? layer.value : undefined,
)
const isParentLocked = computed(() => {
  const layers = activePage.value?.layers ?? []
  const parent = layers.find((entry) => entry.id === layer.value?.folderId)
  return !!parent && isLayerLocked(layers, parent)
})
const isLocked = computed(() => !!layer.value && (layer.value.locked || isParentLocked.value))
const isVisible = computed(
  () => !!layer.value && isLayerVisible(activePage.value?.layers ?? [], layer.value),
)
const isDisabled = computed(() => !activePage.value || !!state.value?.busy || !!props.cardLocked)

const isSettings = computed(
  () => composition.settingsPage === activePage.value?.id || (!layer.value && !annotation.value),
)
const heading = computed(() => {
  if (isSettings.value) return '页面设置'
  return annotation.value ? '批注属性' : '图层属性'
})
const foldKey = 'chiyo.properties.folded'
const sizeKey = 'chiyo.properties.percent'
const isFolded = ref(false)
const percent = ref(42)
const body = ref<HTMLElement>()
const divider = ref<HTMLElement>()
const clamp = (value: number) => Math.min(62, Math.max(25, Math.round(value)))
const maxPercent = ref(62)
const shownPercent = computed(() => Math.min(percent.value, maxPercent.value))
let measure: ResizeObserver | undefined
onMounted(() => {
  const area = sidebar.value?.parentElement
  const tree = area?.querySelector('.composition-layer-tree')
  if (!area || !tree) return
  // 搜索期间仍要为页面根目录和至少一整行图层预留空间。
  measure = new ResizeObserver(() => {
    if (!area.clientHeight) return
    const top = tree.getBoundingClientRect().top - area.getBoundingClientRect().top
    maxPercent.value = clamp(Math.floor(((area.clientHeight - top - 88) * 100) / area.clientHeight))
  })
  measure.observe(area)
  measure.observe(tree)
})
onUnmounted(() => measure?.disconnect())
try {
  isFolded.value = localStorage.getItem(foldKey) === '1'
  const height = Number(localStorage.getItem(sizeKey))
  if (Number.isFinite(height) && height > 0) {
    percent.value = clamp(height)
  }
} catch {
  // 侧栏偏好无法写入时，仍允许调整当前布局。
}
const remember = () => {
  try {
    localStorage.setItem(foldKey, isFolded.value ? '1' : '0')
    localStorage.setItem(sizeKey, String(percent.value))
  } catch {
    /* 工作区偏好可选，读取失败时保留默认布局。 */
  }
}
const toggle = () => {
  isFolded.value = !isFolded.value
  if (isFolded.value) {
    compositionService.closeSettings()
  }
  remember()
}
let resize: { id: number; y: number; initial: number; saved: number; height: number } | undefined
const resizeStart = (e: PointerEvent) => {
  const height = sidebar.value?.parentElement?.clientHeight
  if (!height || e.button !== 0 || !divider.value || resize) return
  e.preventDefault()
  divider.value.focus({ preventScroll: true })
  divider.value.setPointerCapture(e.pointerId)
  resize = {
    id: e.pointerId,
    y: e.clientY,
    initial: shownPercent.value,
    saved: percent.value,
    height,
  }
}
const resizeMove = (e: PointerEvent) => {
  if (resize?.id !== e.pointerId) return
  percent.value = Math.min(
    maxPercent.value,
    clamp(resize.initial + ((resize.y - e.clientY) * 100) / resize.height),
  )
}
const resizeEnd = (e: PointerEvent) => {
  if (resize?.id !== e.pointerId) return
  resize = undefined
  remember()
}
const cancelResize = () => {
  if (!resize) return
  const { saved, id } = resize
  resize = undefined
  percent.value = saved
  if (divider.value?.hasPointerCapture(id)) {
    divider.value.releasePointerCapture(id)
  }
}
const setHeight = (value: number) => {
  percent.value = Math.min(maxPercent.value, clamp(value))
  remember()
}
watch([() => layer.value?.id, () => annotation.value?.id], () => {
  compositionService.closeSettings()
})
watch(
  () => composition.settingsPage,
  (id) => {
    if (id && id === activePage.value?.id) {
      isFolded.value = false
    }
  },
  { immediate: true },
)
watch(
  [heading, () => layer.value?.kind, () => activePage.value?.id],
  () => {
    if (body.value) {
      body.value.scrollTop = 0
    }
  },
  { flush: 'post' },
)
watch(
  [() => composition.inspectorFocus, layer, annotation],
  async ([request, target, note]) => {
    if (!request || request.id !== (request.kind === 'text' ? target?.id : note?.id)) return
    const { kind } = request
    compositionService.closeSettings()
    isFolded.value = false
    await nextTick()
    const field = sidebar.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      kind === 'text'
        ? '.composition-text-field :is(input, textarea)'
        : '.annotation-inspector textarea',
    )
    if (composition.inspectorFocus === request && field) {
      field.focus({ preventScroll: true })
      field.scrollIntoView({ block: 'nearest' })
      compositionService.focusInspector()
    }
  },
  { immediate: true, flush: 'post' },
)
let previousInput = ''
const rememberInput = (e: FocusEvent) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
    previousInput = e.target.value
  }
}
const cancelInput = (e: KeyboardEvent) => {
  if (resize) return cancelResize()
  const input = e.target
  if (input instanceof HTMLInputElement && input.type === 'range') {
    editorSelection.clearLayerPreview()
    input.blur()
    return
  }
  if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
    input.value = previousInput
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.blur()
  } else if (!isFolded.value) {
    toggle()
  }
}
const pageFields = [
  { key: 'width', label: '宽度 · px', min: 256, max: 6000 },
  { key: 'height', label: '高度 · px', min: 256, max: 6000 },
  { key: 'dpi', label: 'DPI', min: 72, max: 1200 },
  { key: 'margin', label: '安全边距 · px', min: 0, max: 300 },
] as const
const shapes = [
  { value: 'rectangle', label: '矩形' },
  { value: 'slant', label: '斜格' },
  { value: 'polygon', label: '自定义多边形' },
] as const
const drafts = computed(() => draftLayerIds(activePage.value?.layers ?? []))
const inheritedDraft = computed(() => {
  const current = layer.value
  if (!current || !drafts.value.has(current.id)) return
  return activePage.value?.layers.find(
    (item) =>
      (item.id === current.folderId || item.id === current.parentId) && drafts.value.has(item.id),
  )
})
const clipOptions = computed(() => {
  const options = [{ value: '', label: '不裁切' }]
  if (!activePage.value) return options
  const printed = new Set(visiblePrintLayers(activePage.value).map((l) => l.id))
  for (const entry of activePage.value.layers) {
    if (entry.kind !== 'panel') {
      continue
    }
    let label = entry.name
    if (drafts.value.has(entry.id)) {
      label += ' · 草稿'
    } else if (!printed.has(entry.id)) {
      label += ' · 隐藏'
    }
    options.push({ value: entry.id, label })
  }
  return options
})
const valueOf = (event: Event) => {
  return (event.target as HTMLInputElement).value
}
const setShape = (shape: Layer['shape']) => {
  if (layer.value) {
    patch(shape === 'polygon' ? { shape, vertices: panelVertices(layer.value) } : { shape })
  }
}
const addAnnotation = (mode: 'local' | 'whole-panel') => {
  const panel = layer.value
  if (panel?.kind === 'panel') {
    void annotationService.createAnnotationAt(
      panel.x + panel.width / 2,
      panel.y + panel.height / 2,
      {
        mode,
        panelId: panel.id,
      },
    )
  }
}
const exportPng = async ({
  panel,
  isIncludeBreakout = false,
}: { panel?: Layer; isIncludeBreakout?: boolean } = {}) => {
  const target = activePage.value
  if (!target) return
  await commandService.run(async () => {
    const image = await printService.renderPrintPage({
      page: target,
      panel,
      view: 'final',
      options: { includeBreakout: isIncludeBreakout },
    })
    const path = panel
      ? await window.chiyo.exportPanelPng(image, target.name + '-' + panel.name)
      : await window.chiyo.exportPng(image)
    if (path) {
      editorFeedback.notify('已导出：' + path)
    }
  })
}

const isLineEffect = computed(
  () => layer.value?.kind === 'effect' && ['speed', 'focus'].includes(layer.value.effect),
)
const effectOptions = [
  { value: 'tone', label: '网点' },
  { value: 'speed', label: '速度线' },
  { value: 'focus', label: '集中线' },
  { value: 'action', label: '动作线' },
] as const
const patternOptions = [
  { value: 'dots', label: '圆点' },
  { value: 'lines', label: '排线' },
  { value: 'sand', label: '砂目' },
] as const
const effectSliders = computed(() => {
  const target = layer.value
  if (!target || target.kind !== 'effect') {
    return []
  }
  if (target.effect === 'tone' && target.gradient) {
    return [
      {
        key: 'gradientAngle',
        label: '渐变角度',
        min: -180,
        max: 180,
        step: 1,
        value: target.gradientAngle ?? 0,
      },
      {
        key: 'gradientStart',
        label: '起点浓度',
        min: 0,
        max: 1,
        step: 0.01,
        value: target.gradientStart ?? 1,
      },
      {
        key: 'gradientEnd',
        label: '终点浓度',
        min: 0,
        max: 1,
        step: 0.01,
        value: target.gradientEnd ?? 0,
      },
    ] as const
  }
  if (!isLineEffect.value) {
    return []
  }
  const settings = lineSettings(target)
  const direction =
    target.effect === 'speed'
      ? [{ key: 'angle', label: '角度', min: -180, max: 180, step: 1, value: settings.angle }]
      : [
          { key: 'centerX', label: '中心 X', min: 0, max: 1, step: 0.01, value: settings.centerX },
          { key: 'centerY', label: '中心 Y', min: 0, max: 1, step: 0.01, value: settings.centerY },
          {
            key: 'innerRadius',
            label: '中心留白',
            min: 0,
            max: 0.49,
            step: 0.01,
            value: settings.innerRadius,
          },
        ]
  return [
    ...direction,
    { key: 'density', label: '条数', min: 2, max: 240, step: 1, value: settings.density },
    { key: 'strokeWidth', label: '线宽', min: 0, max: 40, step: 0.25, value: target.strokeWidth },
    { key: 'variance', label: '参差', min: 0, max: 1, step: 0.01, value: settings.variance },
    { key: 'taper', label: '锥度', min: 0, max: 1, step: 0.01, value: settings.taper },
  ]
})

const adjustSlider = ({
  patch,
  isCommitRequested = false,
}: {
  patch: Partial<Layer>
  isCommitRequested?: boolean
}) => {
  if (!layer.value || !activePage.value || isDisabled.value || isLocked.value) {
    return
  }
  if (isCommitRequested) {
    void editorSelection.commitLayerPreview(activePage.value.id, layer.value.id, patch)
  } else {
    editorSelection.previewLayer(layer.value.id, patch)
  }
}
const adjustOpacity = ({
  event,
  isCommitRequested = false,
}: {
  event: Event
  isCommitRequested?: boolean
}) => {
  adjustSlider({
    patch: { opacity: Number(valueOf(event)) / 100 },
    isCommitRequested: isCommitRequested,
  })
}
onUnmounted(editorSelection.clearLayerPreview)
const patch = (patch: Partial<Layer>): void => {
  const target = layer.value
  if (!props.editing || !target || isDisabled.value || isParentLocked.value) {
    return
  }
  if (target.soundCurve && (patch.text !== undefined || patch.fontSize !== undefined)) {
    patch = soundEdit(target, patch)
  }
  void commandService.execute({
    type: 'layer.update',
    pageId: props.editing.pageId,
    id: target.id,
    patch,
  })
}

const showTechniqueGuide = (id: string) => {
  const tags = layer.value?.storyboardTechniques ?? []
  const tag = tags.find((item) => item.id === id)
  if (tag && tag !== tags.at(-1)) {
    patch({ storyboardTechniques: [...tags.filter((item) => item.id !== id), tag] })
  }
}

const changeSound = (event: Event) => {
  const field = event.target as HTMLInputElement
  if (!validSoundText(field.value)) {
    editorFeedback.notify('拟声字需要 1 至 96 个单行字符')
    field.value = textLayer.value?.text ?? ''
    return
  }
  patch({ text: field.value })
}
const finishSound = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  ;(event.currentTarget as HTMLInputElement).blur()
}
const changeFont = (event: Event): void => {
  const field = event.target as HTMLInputElement
  const size = field.valueAsNumber
  if (Number.isFinite(size)) {
    const fontSize = Math.max(8, Math.min(300, size))
    field.value = String(fontSize)
    patch({ fontSize })
  } else {
    field.value = String(textLayer.value?.fontSize ?? 28)
  }
}

const letteringType = computed(() => {
  if (textLayer.value?.soundCurve) return '拟声字'
  return textLayer.value?.kind === 'balloon' ? '对白' : '文字'
})

const setLayerFill = (ink: string) => {
  if (!layer.value || layer.value.fill.toLowerCase() === ink) return
  patch({ fill: ink })
}

const removeTechnique = (id: string) => {
  const tags = layer.value?.storyboardTechniques
  if (!tags) return
  patch({ storyboardTechniques: tags.filter((item) => item.id !== id) })
}

const resizeInspector = (direction: 1 | -1, event: KeyboardEvent) =>
  setHeight(shownPercent.value + direction * (event.shiftKey ? 1 : 3))
</script>

<style lang="less" scoped>
:where(.view--composition-inspector-panel) {
  .panel-paper {
    display: flex;
    margin-block: 6px;
  }

  .shot-techniques {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .shot-techniques .remove-shot-technique {
    min-height: 20px;
    padding: 0 4px;
    border: 0;
    background: transparent;
    color: inherit;
  }

  .shot-techniques .guide-choice {
    min-height: 22px;
    padding: 0 4px;
    font: inherit;
  }

  .shot-techniques .guide-choice[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--text);
  }

  &.composition-inspector {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    min-height: 0;
    max-height: 62%;
    border-top: 1px solid var(--line);
    background: var(--surface);
  }

  .property-divider {
    position: absolute;
    z-index: 2;
    top: -6px;
    right: 0;
    left: 0;
    height: 12px;
    cursor: ns-resize;
    touch-action: none;

    &::before {
      content: '';
      position: absolute;
      inset: 5px 44%;
      border-radius: 3px;
      background: var(--text-muted);
      opacity: 0.5;
      transition:
        opacity var(--motion-fast),
        background-color var(--motion-fast);
    }

    &:focus-visible {
      outline: none;
    }

    &:hover::before,
    &:active::before,
    &:focus-visible::before {
      inset: 4px 41%;
      background: var(--accent);
      opacity: 1;
    }
  }

  .property-toggle {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 8px;
    flex: none;
    width: 100%;
    height: 36px;
    padding: 0 13px;
    border: none;
    border-radius: 0;
    background: var(--surface);
    font-size: 13px;
    color: var(--text);

    &[aria-expanded='true'] {
      border-bottom: 1px solid var(--line);
    }

    :where(.vector-img, .lucide),
    .emphasis-text {
      flex: none;
    }

    :where(.vector-img, .lucide):last-child {
      margin-left: auto;
    }

    .item-text {
      overflow: hidden;
      font-size: 12px;
      color: var(--text-muted);
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  }

  .composition-property-heading,
  .composition-text-controls,
  .composition-text-controls .field-label,
  .composition-text-direction {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .composition-property-heading .emphasis-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .composition-layer-properties {
    flex: 1;
    min-height: 0;
    padding: 8px 12px 12px;
    overflow: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
  }

  .composition-property-heading {
    min-height: 32px;
  }

  .draft-tip {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 6px 0 10px;
    color: #ebc896;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .draft-tip .control-btn {
    flex: none;
    padding: 3px 6px;
  }

  .composition-text-field {
    display: grid;
    gap: 4px;
    margin: 0 0 6px;
  }

  .composition-text-field :is(.memo-input, .field-input) {
    width: 100%;
    min-width: 0;
  }

  .composition-text-field .memo-input {
    min-height: 54px;
    max-height: 40vh;
    resize: vertical;
  }

  .composition-text-controls {
    justify-content: space-between;
  }

  .composition-text-controls .field-label {
    flex-direction: row;
    margin: 0;
  }

  .composition-text-controls .field-input {
    width: 66px;
  }

  .composition-text-direction .control-btn[aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--accent);
  }

  .field-label.effect-slider {
    display: grid;
    align-items: center;
    gap: 5px;
    grid-template-columns: 4em minmax(0, 1fr) 3em;
    font-variant-numeric: tabular-nums;
  }

  .effect-slider .field-input {
    width: 100%;
  }

  .effect-slider .result-text {
    text-align: right;
  }

  .composition-opacity {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 7px;
    margin: 6px 0 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .composition-opacity .field-input {
    flex: 1;
    min-width: 0;
  }
}
</style>
