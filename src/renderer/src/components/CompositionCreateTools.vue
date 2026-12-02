<script setup lang="ts">
import { presets, createPreset, type Preset, type PresetHit } from '../board/composition-create'
import { computed, nextTick, onBeforeUnmount, ref, toRaw } from 'vue'
import { LayoutTemplate, MessageCircle, AudioLines, Scan } from 'lucide-vue-next'
import {
  templateNames,
  buildTemplatePanels,
  capturePanelTemplate,
  savedPanelTemplateSchema,
  type SavedPanelTemplate,
  type TemplateChoice,
} from '../../../shared/panel-templates'
import { execute, page, state, error } from '../editor'
import { composition } from '../board/composition-context'
import BoardPopover from '../board/BoardPopover.vue'
import CompositionPresetPreview from './CompositionPresetPreview.vue'
import type { Page } from '../../../shared/model'
import { findCanvasBoard } from '../../../shared/board'
import { applyTemplate as buildLayout, hasTemplateContent } from '../../../shared/panel-actions'
import { pasteOffset } from '../board/geometry'
const props = defineProps<{
  hit: (event: PointerEvent, whole: boolean) => PresetHit | undefined
  clear: () => void
}>()
const families = {
  template: { label: '分镜模板', icon: LayoutTemplate },
  balloon: { label: '气泡', icon: MessageCircle },
  sound: { label: '拟声字', icon: AudioLines },
  effect: { label: '效果层', icon: Scan },
}
const popup = ref<{ x: number; y: number; kind: Preset['kind'] }>()
const templateKey = 'chiyo.panel-templates'
const templateName = ref('')
const templateGutters = ref<{ gutterH?: number; gutterV?: number }>({})
function setTemplateGutter(axis: 'gutterH' | 'gutterV', event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  templateGutters.value[axis] = Number.isFinite(value)
    ? Math.max(0, Math.min(100, value))
    : undefined
}
function storedTemplates(): SavedPanelTemplate[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(templateKey) ?? '[]')
    if (Array.isArray(values)) {
      return values.slice(0, 30).flatMap((value) => {
        const parsed = savedPanelTemplateSchema.safeParse(value)
        return parsed.success ? [parsed.data] : []
      })
    }
  } catch {
    return []
  }
  return []
}
const templates = ref(storedTemplates())
const options = computed(() => {
  const kind = popup.value?.kind
  const builtIn = presets.filter((preset) => preset.kind === kind)
  if (kind === 'template') {
    return [
      ...builtIn,
      ...templates.value.map((template): Preset => ({
        kind,
        id: toRaw(template),
        label: template.name,
      })),
    ]
  }
  return builtIn
})
function saveTemplate() {
  const target = page.value
  if (!target || !templateName.value.trim()) {
    return
  }
  try {
    const template = capturePanelTemplate(target, templateName.value)
    const collection = [
      ...templates.value.filter((entry) => entry.name !== template.name),
      template,
    ]
    if (collection.length > 30) {
      throw new Error('最多保存 30 个分镜模板，请先移除一个')
    }
    localStorage.setItem(templateKey, JSON.stringify(collection))
    templates.value = collection
    templateName.value = ''
    error.value = ''
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
}
function removeTemplate(id: string) {
  const collection = templates.value.filter((template) => template.id !== id)
  localStorage.setItem(templateKey, JSON.stringify(collection))
  templates.value = collection
}
async function applyTemplate(id: TemplateChoice, previewOnly = false) {
  popup.value = undefined
  const target = page.value
  if (!target || target.id !== composition.pageId) return
  const gutters = { ...templateGutters.value }
  if (!previewOnly && !hasTemplateContent(target)) {
    await execute({
      type: 'panel.apply-template',
      pageId: target.id,
      templateId: id,
      gap: composition.splitGap,
      ...gutters,
    })
    return
  }
  try {
    buildTemplatePanels(target, id, { gap: composition.splitGap, ...gutters })
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
    return
  }
  composition.transforming = false
  composition.templatePreview = { pageId: target.id, templateId: id, mode: 'overlay', ...gutters }
  await nextTick()
  document.querySelector<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
}
async function confirm(mode: 'overlay' | 'remap' | 'new') {
  const preview = composition.templatePreview
  const source = page.value
  if (!preview || !source || preview.pageId !== source.id || !state.value) return
  const action = {
    type: 'panel.apply-template' as const,
    pageId: source.id,
    templateId: preview.templateId,
    gap: composition.splitGap,
    gutterH: preview.gutterH,
    gutterV: preview.gutterV,
  }
  if (mode === 'new') {
    const boardId = composition.boardId === 'default' ? undefined : composition.boardId
    const board = findCanvasBoard(state.value.project, boardId)
    const item = board?.items.find((i) => i.id === composition.itemId)
    if (!board || !item) return
    const { width, height, dpi, margin, printRenderer } = source
    const next: Page = {
      id: crypto.randomUUID(),
      name:
        typeof preview.templateId === 'string'
          ? templateNames[preview.templateId]
          : preview.templateId.name,
      width,
      height,
      dpi,
      margin,
      printRenderer,
      layers: [],
    }
    buildLayout(next, { ...action, pageId: next.id })
    const { offsetX, offsetY } = pasteOffset([item], board.items, item.width + 32, 0)
    composition.templatePreview = undefined
    await execute({
      type: 'page.add',
      activate: false,
      page: next,
      anchor: { id: source.id, side: 'after' },
      boardPlacement: {
        boardId,
        id: crypto.randomUUID(),
        width: item.width,
        height: item.height,
        x: item.x + offsetX,
        y: item.y + offsetY,
        z: Math.min(100000, Math.max(...board.items.map((i) => i.z)) + 1),
      },
    })
  } else {
    composition.templatePreview = undefined
    await execute({ ...action, mode })
  }
  if (error.value && composition.pageId === preview.pageId && !composition.templatePreview)
    composition.templatePreview = preview
  else if (composition.pageId === preview.pageId)
    document.querySelector<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
}
function choose(event: MouseEvent, kind: Preset['kind']) {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  popup.value = { x: bounds.left, y: bounds.bottom, kind }
}
let held: { id: number; x: number; y: number; preset: Preset; pageId?: string } | undefined
const ghost = ref<{ x: number; y: number; preset: Preset }>()
function cancel() {
  held = undefined
  ghost.value = undefined
  props.clear()
  window.removeEventListener('pointermove', move, true)
  window.removeEventListener('pointerup', release, true)
  window.removeEventListener('pointercancel', cancel, true)
  window.removeEventListener('blur', cancel)
  window.removeEventListener('keydown', escape, true)
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopImmediatePropagation()
    popup.value = undefined
    cancel()
  }
}
function start(e: PointerEvent, preset: Preset) {
  if (!e.isPrimary || e.button || held || state.value?.busy) return
  held = { id: e.pointerId, x: e.clientX, y: e.clientY, preset, pageId: composition.pageId }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', cancel, true)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', escape, true)
}
function move(e: PointerEvent) {
  if (!held || held.id !== e.pointerId) return
  if (!ghost.value && Math.hypot(e.clientX - held.x, e.clientY - held.y) <= 5) return
  e.preventDefault()
  popup.value = undefined
  ghost.value = { x: e.clientX + 12, y: e.clientY + 12, preset: held.preset }
  props.hit(e, held.preset.kind === 'template')
}
function release(e: PointerEvent) {
  if (held?.id !== e.pointerId) return
  const { preset, pageId } = held
  if (ghost.value) {
    e.preventDefault()
    e.stopPropagation()
    const hit = props.hit(e, preset.kind === 'template')
    if (hit && composition.pageId === pageId && !state.value?.busy) place(preset, hit)
  }
  cancel()
}
function place(preset: Preset, hit?: PresetHit) {
  popup.value = undefined
  if (preset.kind === 'template') void applyTemplate(preset.id, !!hit)
  else void createPreset(preset, hit)
}
onBeforeUnmount(cancel)
</script>
<template>
  <button
    v-for="(family, kind) in families"
    :key="kind"
    :aria-label="family.label"
    :data-tooltip="family.label"
    :aria-expanded="popup?.kind === kind"
    :disabled="state?.busy"
    @click="choose($event, kind)"
  >
    <component
      :is="family.icon"
      :size="16"
    />
  </button>
  <div
    v-if="composition.templatePreview"
    class="template-confirm"
    role="group"
    aria-label="确认分镜模板"
    @mouseleave="composition.templatePreview.mode = 'overlay'"
  >
    <button
      v-for="mode in ['overlay', 'remap'] as const"
      :key="mode"
      :aria-pressed="composition.templatePreview.mode === mode"
      :disabled="state?.busy"
      @mouseenter="composition.templatePreview.mode = mode"
      @focus="composition.templatePreview.mode = mode"
      @click="confirm(mode)"
    >
      {{ mode === 'overlay' ? '仅加分镜线' : '等比映射旧格' }}
    </button>
    <button
      :disabled="state?.busy"
      @click="confirm('new')"
    >
      用模板新建页
    </button>
    <button @click="composition.templatePreview = undefined">取消 (Esc)</button>
  </div>
  <BoardPopover
    v-if="popup"
    :key="popup.kind"
    :x="popup.x"
    :y="popup.y"
    :label="families[popup.kind].label"
    @close="popup = undefined"
  >
    <form
      v-if="popup.kind === 'template'"
      class="template-save"
      @submit.prevent="saveTemplate"
    >
      <input
        v-model="templateName"
        aria-label="分镜模板名称"
        placeholder="模板名称"
        maxlength="80"
      />
      <button
        :disabled="!templateName.trim() || !page?.layers.some((layer) => layer.kind === 'panel')"
      >
        保存本页格框
      </button>
    </form>
    <p
      v-if="popup.kind === 'template' && error"
      role="alert"
    >
      {{ error }}
    </p>
    <div
      v-if="popup.kind === 'template'"
      class="template-gutters"
    >
      <label
        >横向格距 · px<input
          type="number"
          min="0"
          max="100"
          :value="templateGutters.gutterH ?? composition.splitGap"
          @change="setTemplateGutter('gutterH', $event)"
      /></label>
      <label
        >纵向格距 · px<input
          type="number"
          min="0"
          max="100"
          :value="templateGutters.gutterV ?? composition.splitGap"
          @change="setTemplateGutter('gutterV', $event)"
      /></label>
    </div>
    <div
      class="template-grid"
      :class="{ templates: popup.kind === 'template' }"
    >
      <div
        v-for="preset in options"
        :key="typeof preset.id === 'object' ? preset.id.id : preset.id"
        class="preset-option"
      >
        <button
          @pointerdown="start($event, preset)"
          @click="place(preset)"
        >
          <CompositionPresetPreview :preset="preset" /><span>{{ preset.label }}</span>
        </button>
        <button
          v-if="typeof preset.id === 'object'"
          type="button"
          class="remove-template"
          @click="removeTemplate(preset.id.id)"
        >
          移除
        </button>
      </div>
    </div>
  </BoardPopover>
  <Teleport to="body"
    ><div
      v-if="ghost"
      class="preset-ghost"
      :style="{ left: ghost.x + 'px', top: ghost.y + 'px' }"
    >
      <CompositionPresetPreview :preset="ghost.preset" /></div
  ></Teleport>
</template>
<style scoped lang="less">
.template-confirm {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 3px;
  padding: 4px;
  white-space: nowrap;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
}

.template-confirm button {
  width: auto;
  padding: 0 7px;
}

.template-save {
  display: flex;
  gap: 4px;
  margin-bottom: 8px;
}

.template-gutters {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 8px;
}

.template-save input {
  min-width: 0;
  flex: 1;
}

.preset-option {
  display: grid;
  align-content: start;
}

.template-grid .remove-template {
  cursor: pointer;
}

.template-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.template-grid.templates {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.template-grid button {
  display: grid;
  justify-items: center;
  gap: 4px;
  padding: 5px 3px;
  font-size: 11px;
  touch-action: none;
  background: var(--surface);
  border-radius: 6px;
  cursor: grab;
  transition:
    background var(--motion-fast) ease,
    border-color var(--motion-fast) ease;
}

.template-grid button:hover {
  background: var(--surface-raised);
  border-color: var(--accent);
}

.preset-ghost {
  position: fixed;
  z-index: 120000;
  pointer-events: none;
  width: 76px;
  padding: 4px;
  border-radius: 6px;
  background: var(--surface-raised);
  opacity: 0.76;
}
</style>
