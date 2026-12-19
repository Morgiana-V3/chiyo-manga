<script setup lang="ts">
import { computed, ref, watch, nextTick, onUnmounted } from 'vue'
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
import {
  draftLayerIds,
  isLayerLocked,
  isLayerVisible,
  visiblePrintLayers,
} from '../../../shared/layers'
import type { Layer } from '../../../shared/model'
import { soundEdit } from '../../../shared/sound-presets'
import { validSoundText } from '../../../shared/sound-lettering'
import { lineSettings } from '../../../shared/motion-lines'
import { panelVertices } from '../../../shared/panel-geometry'
import { storyboardTechniques } from '../../../shared/storyboard-techniques'
import { composition } from '../board/composition-context'
import type { EditingComposition } from '../board/board-items'
import {
  createAnnotationAt,
  previewLayer,
  commitLayerPreview,
  clearLayerPreview,
  notice,
  run,
  execute,
  page,
  selected,
  selectedAnnotation,
  state,
} from '../editor'
import { renderPrintPage } from '../print-page'
import AppSelect from './AppSelect.vue'
import AnnotationInspector from './AnnotationInspector.vue'
import StoryboardShotControl from './StoryboardShotControl.vue'
import PanelShotControl from './PanelShotControl.vue'
import FontInspector from './FontInspector.vue'
import ArtLayerInspector from './ArtLayerInspector.vue'
import BalloonInspector from './BalloonInspector.vue'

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
const parentLocked = computed(() => {
  const layers = activePage.value?.layers ?? []
  const parent = layers.find((entry) => entry.id === layer.value?.folderId)
  return !!parent && isLayerLocked(layers, parent)
})
const locked = computed(() => !!layer.value && (layer.value.locked || parentLocked.value))
const visible = computed(
  () => !!layer.value && isLayerVisible(activePage.value?.layers ?? [], layer.value),
)
const disabled = computed(() => !activePage.value || !!state.value?.busy || !!props.cardLocked)

const settings = computed(
  () => composition.settingsPage === activePage.value?.id || (!layer.value && !annotation.value),
)
const heading = computed(() => {
  if (settings.value) return '页面设置'
  return annotation.value ? '批注属性' : '图层属性'
})
const foldKey = 'chiyo.properties.folded'
const sizeKey = 'chiyo.properties.percent'
const folded = ref(false)
const percent = ref(42)
const body = ref<HTMLElement>()
const divider = ref<HTMLElement>()
const clamp = (value: number) => Math.min(62, Math.max(25, Math.round(value)))
try {
  folded.value = localStorage.getItem(foldKey) === '1'
  const height = Number(localStorage.getItem(sizeKey))
  if (Number.isFinite(height) && height > 0) percent.value = clamp(height)
} catch {
  // Docking remains usable when preferences aren't writable.
}
function remember() {
  try {
    localStorage.setItem(foldKey, folded.value ? '1' : '0')
    localStorage.setItem(sizeKey, String(percent.value))
  } catch {
    /* Optional workspace preferences. */
  }
}
function toggle() {
  folded.value = !folded.value
  if (folded.value) composition.settingsPage = undefined
  remember()
}
let resize: { id: number; y: number; initial: number; height: number } | undefined
function resizeStart(e: PointerEvent) {
  const height = sidebar.value?.parentElement?.clientHeight
  if (!height || e.button !== 0 || !divider.value || resize) return
  e.preventDefault()
  divider.value.setPointerCapture(e.pointerId)
  resize = { id: e.pointerId, y: e.clientY, initial: percent.value, height }
}
function resizeMove(e: PointerEvent) {
  if (resize?.id !== e.pointerId) return
  percent.value = clamp(resize.initial + ((resize.y - e.clientY) * 100) / resize.height)
}
function resizeEnd(e: PointerEvent) {
  if (resize?.id !== e.pointerId) return
  resize = undefined
  remember()
}
function setHeight(value: number) {
  percent.value = clamp(value)
  remember()
}
watch([() => layer.value?.id, () => annotation.value?.id], () => {
  composition.settingsPage = undefined
})
watch(
  () => composition.settingsPage,
  (id) => {
    if (id && id === activePage.value?.id) folded.value = false
  },
  { immediate: true },
)
watch(
  [heading, () => layer.value?.kind, () => activePage.value?.id],
  () => {
    if (body.value) body.value.scrollTop = 0
  },
  { flush: 'post' },
)
watch(
  [() => composition.inspectorFocus, layer, annotation],
  async ([request, target, note]) => {
    if (!request || request.id !== (request.kind === 'text' ? target?.id : note?.id)) return
    const { kind } = request
    composition.settingsPage = undefined
    folded.value = false
    await nextTick()
    const field = sidebar.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      kind === 'text'
        ? '.composition-text-field :is(input, textarea)'
        : '.annotation-inspector textarea',
    )
    if (composition.inspectorFocus === request && field) {
      field.focus({ preventScroll: true })
      field.scrollIntoView({ block: 'nearest' })
      composition.inspectorFocus = undefined
    }
  },
  { immediate: true, flush: 'post' },
)
let previousInput = ''
function rememberInput(e: FocusEvent) {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
    previousInput = e.target.value
}
function cancelInput(e: KeyboardEvent) {
  const input = e.target
  if (input instanceof HTMLInputElement && input.type === 'range') {
    clearLayerPreview()
    input.blur()
    return
  }
  if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
    input.value = previousInput
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.blur()
  } else if (!folded.value) toggle()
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
    if (entry.kind !== 'panel') continue
    let label = entry.name
    if (drafts.value.has(entry.id)) label += ' · 草稿'
    else if (!printed.has(entry.id)) label += ' · 隐藏'
    options.push({ value: entry.id, label })
  }
  return options
})
function valueOf(event: Event) {
  return (event.target as HTMLInputElement).value
}
function setShape(shape: Layer['shape']) {
  if (layer.value)
    patch(shape === 'polygon' ? { shape, vertices: panelVertices(layer.value) } : { shape })
}
function addAnnotation(mode: 'local' | 'whole-panel') {
  const panel = layer.value
  if (panel?.kind === 'panel')
    void createAnnotationAt(panel.x + panel.width / 2, panel.y + panel.height / 2, {
      mode,
      panelId: panel.id,
    })
}
async function exportPng(panel?: Layer, includeBreakout = false) {
  const target = activePage.value
  if (!target) return
  await run(async () => {
    const image = await renderPrintPage(target, panel, 'final', { includeBreakout })
    const path = panel
      ? await window.chiyo.exportPanelPng(image, target.name + '-' + panel.name)
      : await window.chiyo.exportPng(image)
    if (path) notice.value = '已导出：' + path
  })
}

const lineEffect = computed(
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
  if (!lineEffect.value) {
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

function adjustSlider(patch: Partial<Layer>, commit = false) {
  if (!layer.value || !activePage.value || disabled.value || locked.value) {
    return
  }
  if (commit) {
    void commitLayerPreview(activePage.value.id, layer.value.id, patch)
  } else {
    previewLayer(layer.value.id, patch)
  }
}
function adjustOpacity(event: Event, commit = false) {
  adjustSlider({ opacity: Number(valueOf(event)) / 100 }, commit)
}
onUnmounted(clearLayerPreview)
function patch(patch: Partial<Layer>): void {
  const target = layer.value
  if (!props.editing || !target || disabled.value || parentLocked.value) {
    return
  }
  if (target.soundCurve && (patch.text !== undefined || patch.fontSize !== undefined)) {
    patch = soundEdit(target, patch)
  }
  void execute({ type: 'layer.update', pageId: props.editing.pageId, id: target.id, patch })
}

function showTechniqueGuide(id: string) {
  const tags = layer.value?.storyboardTechniques ?? []
  const tag = tags.find((item) => item.id === id)
  if (tag && tag !== tags.at(-1)) {
    patch({ storyboardTechniques: [...tags.filter((item) => item.id !== id), tag] })
  }
}

function changeSound(event: Event) {
  const field = event.target as HTMLInputElement
  if (!validSoundText(field.value)) {
    notice.value = '拟声字需要 1 至 96 个单行字符'
    field.value = textLayer.value?.text ?? ''
    return
  }
  patch({ text: field.value })
}
function finishSound(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopPropagation()
  ;(event.currentTarget as HTMLInputElement).blur()
}
function changeFont(event: Event): void {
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
</script>

<template>
  <aside
    v-if="activePage"
    ref="sidebar"
    class="composition-inspector"
    :style="{ flexBasis: folded ? 'auto' : percent + '%' }"
    aria-label="构图属性"
    @focusin="rememberInput"
    @keydown.esc.stop.prevent="cancelInput"
  >
    <div
      v-if="!folded"
      ref="divider"
      class="property-divider"
      tabindex="0"
      role="separator"
      aria-orientation="horizontal"
      aria-label="调整属性区高度"
      :aria-valuenow="percent"
      :aria-valuemin="25"
      :aria-valuemax="62"
      data-tooltip="拖动调整高度，双击还原"
      @pointerdown="resizeStart"
      @pointermove="resizeMove"
      @lostpointercapture="resizeEnd"
      @dblclick="setHeight(42)"
      @keydown.up.prevent.stop="setHeight(percent + 3)"
      @keydown.down.prevent.stop="setHeight(percent - 3)"
      @keydown.home.prevent.stop="setHeight(42)"
    />
    <button
      type="button"
      class="property-toggle"
      :aria-label="folded ? '展开属性' : '收起属性'"
      :aria-expanded="!folded"
      @click="toggle"
    >
      <SlidersHorizontal :size="14" />
      <strong>{{ heading }}</strong>
      <span v-if="folded && layer && !settings">{{ layer.name }}</span>
      <component
        :is="folded ? ChevronUp : ChevronDown"
        :size="15"
      />
    </button>
    <div
      v-show="!folded"
      ref="body"
      class="composition-layer-properties sidebar-scroll"
    >
      <fieldset
        v-if="settings"
        :disabled="disabled"
      >
        <div class="field-grid">
          <label
            v-for="field in pageFields"
            :key="field.key"
            >{{ field.label }}
            <input
              type="number"
              :min="field.min"
              :max="field.max"
              :value="activePage[field.key]"
              @change="
                execute({
                  type: 'page.update',
                  pageId: activePage.id,
                  patch: { [field.key]: Number(valueOf($event)) },
                })
              "
            />
          </label>
        </div>
        <button @click="exportPng()">导出当前页 PNG</button>
      </fieldset>
      <AnnotationInspector
        v-else-if="annotation"
        :key="activePage.id + annotation.id"
        :page-id="activePage.id"
        :annotation="annotation"
      />
      <template v-else-if="layer">
        <div class="composition-property-heading">
          <strong :title="layer.name">{{ layer.name }}</strong>
          <button
            type="button"
            class="icon-button"
            :title="visible ? '隐藏图层' : '显示图层'"
            :aria-label="visible ? '隐藏图层' : '显示图层'"
            :aria-pressed="visible"
            :disabled="disabled || parentLocked"
            @click="patch({ visible: !layer.visible })"
          >
            <component
              :is="visible ? Eye : EyeOff"
              :size="15"
            />
          </button>
          <button
            type="button"
            class="icon-button"
            :title="locked ? '解锁图层' : '锁定图层'"
            :aria-label="locked ? '解锁图层' : '锁定图层'"
            :aria-pressed="locked"
            :disabled="disabled || parentLocked"
            @click="patch({ locked: !layer.locked })"
          >
            <component
              :is="locked ? LockKeyhole : UnlockKeyhole"
              :size="15"
            />
          </button>
        </div>
        <div
          v-if="inheritedDraft"
          class="draft-tip"
        >
          <span>「{{ inheritedDraft.name }}」属于草稿，此图层也不会导出。</span>
          <button
            :disabled="disabled"
            @click="execute({ type: 'selection.set', id: inheritedDraft.id })"
          >
            查看上级
          </button>
        </div>
        <template v-if="textLayer">
          <label class="composition-text-field">
            {{ textLayer.soundCurve ? '拟声字' : textLayer.kind === 'balloon' ? '对白' : '文字' }}
            <input
              v-if="textLayer.soundCurve"
              :key="textLayer.id"
              type="text"
              :value="textLayer.text"
              :disabled="disabled || locked"
              @change="changeSound"
              @keydown.enter="finishSound"
            />
            <textarea
              v-else
              :key="textLayer.id"
              :value="textLayer.text"
              rows="2"
              maxlength="10000"
              :disabled="disabled || locked"
              @change="patch({ text: ($event.target as HTMLTextAreaElement).value })"
            />
          </label>
          <div class="composition-text-controls">
            <label
              >字号<input
                type="number"
                min="8"
                max="300"
                :value="textLayer.fontSize"
                :disabled="disabled || locked"
                @change="changeFont"
            /></label>
            <div
              v-if="!textLayer.soundCurve"
              class="composition-text-direction"
              role="group"
              aria-label="文字排版"
            >
              <button
                type="button"
                :aria-pressed="!textLayer.vertical"
                :disabled="disabled || locked"
                @click="patch({ vertical: false })"
              >
                横排
              </button>
              <button
                type="button"
                :aria-pressed="textLayer.vertical"
                :disabled="disabled || locked"
                @click="patch({ vertical: true })"
              >
                竖排
              </button>
            </div>
          </div>
        </template>
        <fieldset
          v-if="layer.kind !== 'group'"
          :disabled="disabled || locked"
        >
          <FontInspector
            v-if="textLayer && !textLayer.soundCurve"
            :layer="textLayer"
            :page-id="activePage.id"
          />
          <label v-if="textLayer?.vertical && !textLayer.soundCurve"
            ><input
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
              disabled ||
              locked ||
              composition.transforming ||
              !!composition.templatePreview ||
              !!composition.activeGesture
            "
            @patch="patch"
          />
          <PanelShotControl
            v-else-if="layer.kind === 'panel' && !drafts.has(layer.id) && visible"
            :key="layer.id"
            :page="activePage"
            :panel="layer"
            :board-id="boardId"
            :item-id="editing.itemId"
            :disabled="
              disabled ||
              locked ||
              composition.transforming ||
              !!composition.templatePreview ||
              !!composition.activeGesture
            "
          />
          <label v-if="lineEffect"
            >效果层<AppSelect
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
            <label
              >纹理<AppSelect
                :model-value="layer.pattern ?? 'dots'"
                :options="patternOptions"
                @update:model-value="patch({ pattern: $event })"
            /></label>
            <label
              ><input
                type="checkbox"
                :checked="layer.gradient"
                @change="patch({ gradient: !layer.gradient })"
              />渐变网点</label
            >
          </template>
          <label
            v-for="field in effectSliders"
            :key="layer.id + field.key"
            class="effect-slider"
          >
            <span>{{ field.label }}</span
            ><input
              type="range"
              :min="field.min"
              :max="field.max"
              :step="field.step"
              :value="field.value"
              @input="adjustSlider({ [field.key]: Number(valueOf($event)) })"
              @change="adjustSlider({ [field.key]: Number(valueOf($event)) }, true)"
              @pointercancel="clearLayerPreview"
              @blur="clearLayerPreview"
            /><output>{{ field.value }}</output>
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
              >
                <button
                  v-if="layer.storyboardTechniques.length > 1"
                  type="button"
                  class="guide-choice"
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
                  class="remove-shot-technique"
                  :aria-label="'移除技法标记 ' + (techniqueNames.get(tag.id) ?? tag.id)"
                  title="移除标记，保留分镜说明"
                  @click="
                    patch({
                      storyboardTechniques: layer.storyboardTechniques?.filter(
                        (item) => item.id !== tag.id,
                      ),
                    })
                  "
                >
                  ×
                </button>
              </span>
            </div>
            <label
              >分镜说明
              <textarea
                :key="layer.id"
                rows="3"
                maxlength="10000"
                :value="layer.prompt"
                @change="patch({ prompt: valueOf($event) })"
              />
            </label>
            <label
              >格框形状<AppSelect
                :model-value="layer.shape"
                :options="shapes"
                @update:model-value="setShape"
            /></label>
            <div class="field-grid">
              <label
                >阅读顺序<input
                  type="number"
                  min="1"
                  max="500"
                  :value="layer.readingOrder ?? ''"
                  @change="patch({ readingOrder: Number(valueOf($event)) || null })"
              /></label>
              <label
                >线宽<input
                  type="number"
                  min="0"
                  max="40"
                  :value="layer.strokeWidth"
                  @change="patch({ strokeWidth: Number(valueOf($event)) })"
              /></label>
            </div>
            <button
              v-if="composition.pageId === activePage?.id"
              type="button"
              :disabled="disabled || composition.transforming || !!composition.templatePreview"
              title="调整本页画格读序（R）"
              @click="composition.orderingPanels = true"
            >
              <ListOrdered :size="14" />画格读序
            </button>
          </template>
          <details>
            <summary>外观与位置</summary>
            <div
              v-if="layer.kind === 'panel'"
              class="segmented panel-paper"
              role="group"
              aria-label="格底"
            >
              <button
                v-for="(title, ink) in { '#ffffff': '白底', '#000000': '黑底', none: '透明' }"
                :key="ink"
                type="button"
                :aria-pressed="layer.fill.toLowerCase() === ink"
                @click="layer.fill.toLowerCase() !== ink && patch({ fill: ink })"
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
                  type="number"
                  :value="layer[field]"
                  @change="patch({ [field]: Number(valueOf($event)) })"
                />
              </label>
            </div>
            <label v-if="layer.kind !== 'panel'"
              >裁切到漫画格<AppSelect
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
            :disabled="disabled"
            @click="addAnnotation('local')"
          >
            添加局部批注
          </button>
          <button
            :disabled="disabled"
            @click="addAnnotation('whole-panel')"
          >
            整格重绘批注
          </button>
          <button
            :disabled="disabled"
            @click="exportPng(layer)"
          >
            导出单格 PNG</button
          ><button
            v-if="
              activePage.layers.some(
                (l) => l.parentId === layer?.id && (l.breakout || l.breakoutMask),
              )
            "
            :disabled="disabled"
            @click="exportPng(layer, true)"
          >
            导出含出格部分
          </button>
        </div>
        <label
          ><input
            type="checkbox"
            :checked="layer.draft"
            :disabled="disabled || locked"
            @change="patch({ draft: !layer.draft })"
          />草稿层（不导出）</label
        >
        <label class="composition-opacity">
          <span>不透明度</span>
          <input
            :key="layer.id"
            type="range"
            min="0"
            max="100"
            :value="Math.round(layer.opacity * 100)"
            :disabled="disabled || locked"
            @input="adjustOpacity($event)"
            @pointercancel="clearLayerPreview"
            @blur="clearLayerPreview"
            @change="adjustOpacity($event, true)"
          />
          <span>{{ Math.round(layer.opacity * 100) }}%</span>
        </label>
      </template>
    </div>
  </aside>
</template>
<style scoped lang="less">
.panel-paper {
  display: flex;
  margin-block: 6px;
}

.shot-techniques {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: var(--text-muted);
  font-size: 12px;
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
  color: var(--text);
  border-color: var(--accent);
}

.composition-inspector {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  min-height: 0;
  max-height: calc(100% - 266px);
  background: var(--surface);
  border-top: 1px solid var(--line);
}

.property-divider {
  position: absolute;
  top: -4px;
  left: 0;
  right: 0;
  height: 8px;
  cursor: ns-resize;
  touch-action: none;
  z-index: 2;

  &::before {
    content: '';
    position: absolute;
    inset: 3px 44%;
    border-radius: 3px;
    background: var(--text-muted);
    opacity: 0.5;
  }

  &:hover::before,
  &:active::before,
  &:focus-visible::before {
    opacity: 1;
    background: var(--accent);
  }
}

.property-toggle {
  flex: none;
  width: 100%;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  background: var(--surface);
  border: none;
  border-radius: 0;
  padding: 0 13px;
  color: var(--text);
  font-size: 13px;
  gap: 8px;

  &[aria-expanded='true'] {
    border-bottom: 1px solid var(--line);
  }

  svg,
  strong {
    flex: none;
  }

  svg:last-child {
    margin-left: auto;
  }

  span {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
    color: var(--text-muted);
    font-size: 12px;
  }
}

.composition-property-heading,
.composition-text-controls,
.composition-text-controls label,
.composition-text-direction {
  display: flex;
  align-items: center;
  gap: 5px;
}

.composition-property-heading strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composition-layer-properties {
  flex: 1;
  min-height: 0;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  padding: 8px 12px 12px;
  overflow: auto;
}

.composition-property-heading {
  min-height: 32px;
}

.draft-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  line-height: 1.5;
  color: #ebc896;
  overflow-wrap: anywhere;
  margin: 6px 0 10px;
}

.draft-tip button {
  flex: none;
  padding: 3px 6px;
}

.composition-text-field {
  display: grid;
  gap: 4px;
  margin: 0 0 6px;
}

.composition-text-field :is(textarea, input) {
  width: 100%;
  min-width: 0;
}

.composition-text-field textarea {
  resize: vertical;
}

.composition-text-controls {
  justify-content: space-between;
}

.composition-text-controls label {
  flex-direction: row;
  margin: 0;
}

.composition-text-controls input {
  width: 66px;
}

.composition-text-direction button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-raised);
}

label.effect-slider {
  display: grid;
  grid-template-columns: 4em minmax(0, 1fr) 3em;
  align-items: center;
  gap: 5px;
  font-variant-numeric: tabular-nums;
}

.effect-slider input {
  width: 100%;
}

.effect-slider output {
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

.composition-opacity input {
  min-width: 0;
  flex: 1;
}
</style>

<style lang="less">
.composition-layer-properties label:has(> input[type='checkbox']) {
  flex-direction: row;
  align-items: center;
  gap: 8px;
  line-height: 1.5;
}
</style>
