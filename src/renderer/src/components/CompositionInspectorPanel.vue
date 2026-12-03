<script setup lang="ts">
import { computed, ref, watch, nextTick, onUnmounted } from 'vue'
import { Eye, EyeOff, LockKeyhole, UnlockKeyhole, PanelRightClose } from 'lucide-vue-next'
import { isLayerLocked, isLayerVisible } from '../../../shared/layers'
import type { Layer } from '../../../shared/model'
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
import FontInspector from './FontInspector.vue'
import ArtLayerInspector from './ArtLayerInspector.vue'
import BalloonInspector from './BalloonInspector.vue'

const props = defineProps<{ editing?: EditingComposition; right: number; cardLocked?: boolean }>()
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
  () => !!activePage.value && composition.settingsPage === activePage.value.id,
)
const show = computed(
  () =>
    activePage.value &&
    (settings.value ||
      (!composition.inspectorHidden &&
        (composition.itemId === props.editing?.itemId ||
          composition.inspectPage === activePage.value.id) &&
        (layer.value || annotation.value))),
)
function close() {
  composition.settingsPage = undefined
  composition.inspectorHidden = true
}
watch([() => layer.value?.id, () => annotation.value?.id], ([id, note]) => {
  if (id || note) composition.inspectPage = activePage.value?.id
  composition.inspectorHidden = false
  composition.settingsPage = undefined
})
watch(
  [() => composition.inspectorFocus, layer, annotation],
  async ([request, target, note]) => {
    if (!request || request.id !== (request.kind === 'text' ? target?.id : note?.id)) return
    const { kind } = request
    composition.settingsPage = undefined
    composition.inspectorHidden = false
    await nextTick()
    const field = sidebar.value?.querySelector<HTMLTextAreaElement>(
      kind === 'text' ? '.composition-text-field textarea' : '.annotation-inspector textarea',
    )
    if (composition.inspectorFocus === request && field) {
      field.focus({ preventScroll: true })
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
  } else close()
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
const clipOptions = computed(() => [
  { value: '', label: '不裁切' },
  ...(activePage.value?.layers
    .filter((l) => l.kind === 'panel')
    .map((l) => ({ value: l.id, label: l.name })) ?? []),
])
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
  void execute({ type: 'layer.update', pageId: props.editing.pageId, id: target.id, patch })
}

function showTechniqueGuide(id: string) {
  const tags = layer.value?.storyboardTechniques ?? []
  const tag = tags.find((item) => item.id === id)
  if (tag && tag !== tags.at(-1)) {
    patch({ storyboardTechniques: [...tags.filter((item) => item.id !== id), tag] })
  }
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
  <Transition name="inspector">
    <aside
      v-if="show && activePage"
      ref="sidebar"
      class="composition-inspector"
      :style="{ translate: -right + 'px 0' }"
      aria-label="构图属性"
      @focusin="rememberInput"
      @keydown.esc.stop.prevent="cancelInput"
    >
      <header>
        <strong>{{ settings ? '页面设置' : annotation ? '批注属性' : '图层属性' }}</strong>
        <button
          class="icon-button"
          aria-label="收起属性"
          title="收起属性"
          @click="close"
        >
          <PanelRightClose :size="15" />
        </button>
      </header>
      <div class="composition-layer-properties">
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
          <template v-if="textLayer">
            <label class="composition-text-field">
              {{ textLayer.kind === 'balloon' ? '对白' : '文字' }}
              <textarea
                :key="textLayer.id"
                :value="textLayer.text"
                rows="2"
                maxlength="4000"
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
              v-if="textLayer"
              :layer="textLayer"
              :page-id="activePage.id"
            />
            <label v-if="textLayer?.vertical"
              ><input
                type="checkbox"
                :checked="textLayer.compactPunctuation"
                @change="patch({ compactPunctuation: !textLayer.compactPunctuation })"
              />挤压竖排点号</label
            >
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
                <label
                  >填充色<input
                    type="color"
                    :value="layer.fill"
                    @change="patch({ fill: valueOf($event) })"
                /></label>
              </div>
            </template>
            <details>
              <summary>外观与位置</summary>
              <div class="field-grid">
                <label
                  v-for="field in ['x', 'y', 'width', 'height', 'rotation', 'strokeWidth'] as const"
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
  </Transition>
</template>
<style scoped lang="less">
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
  position: absolute;
  z-index: 8;
  top: 62px;
  right: 0;
  width: min(282px, 44%);
  max-height: calc(100% - 126px);
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 26px #0005;
  transition:
    translate var(--inspector-position-duration, 200ms) cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity var(--motion-fast) var(--ease-standard),
    transform var(--motion-panel) var(--ease-out);
}

.inspector-enter-from,
.inspector-leave-to {
  opacity: 0;
  transform: translateX(10px);
}

.composition-inspector header,
.composition-property-heading,
.composition-text-controls,
.composition-text-controls label,
.composition-text-direction {
  display: flex;
  align-items: center;
  gap: 5px;
}

.composition-inspector header {
  justify-content: space-between;
  padding: 4px 8px 4px 12px;
  border-bottom: 1px solid var(--line);
}

.composition-property-heading strong {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composition-layer-properties {
  padding: 8px 12px 12px;
  overflow: auto;
}

.composition-property-heading {
  min-height: 32px;
}

.composition-text-field {
  display: grid;
  gap: 4px;
  margin: 0 0 6px;
}

.composition-text-field textarea {
  width: 100%;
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
