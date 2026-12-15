<script setup lang="ts">
import { presets, createPreset, type Preset, type PresetHit } from '../board/composition-create'
import { computed, onBeforeUnmount, ref } from 'vue'
import { MessageCircle, AudioLines, Scan } from 'lucide-vue-next'
import { balloonPreferences, saveBalloonPreferences, type Layer } from '../../../shared/model'
import { mangaFonts } from '../../../shared/manga-fonts'
import { soundPresets } from '../../../shared/sound-presets'
import { state } from '../editor'
import { composition } from '../board/composition-context'
import BoardPopover from '../board/BoardPopover.vue'
import CompositionPresetPreview from './CompositionPresetPreview.vue'

type CreationPreset = Exclude<Preset, { kind: 'template' }>
const emit = defineEmits<{ lettering: [layer: Layer] }>()
const props = defineProps<{
  hit: (event: PointerEvent, whole: boolean) => PresetHit | undefined
  clear: () => void
}>()
const preferences = ref(balloonPreferences())
function setPreferences(patch: ReturnType<typeof balloonPreferences>) {
  const updated = { ...preferences.value, ...patch }
  saveBalloonPreferences(updated)
  preferences.value = updated
}
const families = {
  balloon: { label: '气泡', icon: MessageCircle },
  sound: { label: '拟声字', icon: AudioLines },
  effect: { label: '效果层', icon: Scan },
}
const popup = ref<{ x: number; y: number; kind: CreationPreset['kind'] }>()
const inkFamily = ref(true)
const options = computed(() =>
  presets.filter(
    (preset): preset is CreationPreset =>
      preset.kind !== 'template' &&
      preset.kind === popup.value?.kind &&
      (preset.kind !== 'balloon' || preset.id === 'borderless' || !!preset.ink === inkFamily.value),
  ),
)
function choose(event: MouseEvent, kind: CreationPreset['kind']) {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  popup.value = { x: bounds.left, y: bounds.bottom, kind }
}
let held: { id: number; x: number; y: number; preset: CreationPreset; pageId?: string } | undefined
const ghost = ref<{ x: number; y: number; preset: CreationPreset }>()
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
function start(e: PointerEvent, preset: CreationPreset) {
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
  props.hit(e, false)
}
function release(e: PointerEvent) {
  if (held?.id !== e.pointerId) return
  const { preset, pageId } = held
  if (ghost.value) {
    e.preventDefault()
    e.stopPropagation()
    const hit = props.hit(e, false)
    if (hit && composition.pageId === pageId && !state.value?.busy) place(preset, hit)
  }
  cancel()
}
function place(preset: CreationPreset, hit?: PresetHit) {
  popup.value = undefined
  void createPreset(preset, hit, (layer) => emit('lettering', layer))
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
  <BoardPopover
    v-if="popup"
    :key="popup.kind"
    :x="popup.x"
    :y="popup.y"
    :label="families[popup.kind].label"
    @close="popup = undefined"
  >
    <div
      v-if="popup.kind === 'balloon'"
      class="field-grid"
    >
      <label
        >默认排向<select
          :value="preferences.vertical ? 'vertical' : 'horizontal'"
          @change="
            setPreferences({ vertical: ($event.target as HTMLSelectElement).value === 'vertical' })
          "
        >
          <option value="horizontal">横排</option>
          <option value="vertical">竖排</option>
        </select></label
      >
      <label
        >默认对白字体<select
          :value="preferences.fontFamily ?? ''"
          @change="
            setPreferences({ fontFamily: ($event.target as HTMLSelectElement).value || undefined })
          "
        >
          <option value="">默认字体</option>
          <option
            v-for="font in mangaFonts"
            :key="font.value"
            :value="font.value"
          >
            {{ font.label }}
          </option>
        </select></label
      >
    </div>
    <div
      v-if="popup.kind === 'balloon'"
      class="ink-family"
      role="group"
      aria-label="气泡轮廓"
    >
      <button
        type="button"
        :aria-pressed="inkFamily"
        @click="inkFamily = true"
      >
        V5 原稿
      </button>
      <button
        type="button"
        :aria-pressed="!inkFamily"
        @click="inkFamily = false"
      >
        基础
      </button>
    </div>
    <div class="template-grid">
      <div
        v-for="preset in options"
        :key="preset.kind === 'balloon' ? (preset.ink ?? preset.id) : preset.id"
        class="preset-option"
      >
        <button
          :title="preset.kind === 'sound' ? soundPresets[preset.id].hint : undefined"
          @pointerdown="start($event, preset)"
          @click="place(preset)"
        >
          <CompositionPresetPreview :preset="preset" /><span>{{
            preset.kind === 'balloon' && preset.id === 'borderless' ? '只排字' : preset.label
          }}</span>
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
.ink-family {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  background: var(--surface);
  padding: 3px;
  border-radius: 7px;
}

.ink-family button {
  border: 0;
  color: var(--text-muted);
  background: transparent;
  font-size: 12px;
  min-height: 28px;
}

.ink-family button[aria-pressed='true'] {
  background: var(--surface-raised);
  color: var(--text);
}

.preset-option {
  display: grid;
  align-content: start;
}

.template-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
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
