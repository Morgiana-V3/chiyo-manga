<template>
  <button
    v-for="(family, kind) in families"
    :key="kind"
    class="view--composition-create-tools control-btn"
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
  <Popover
    v-if="popup"
    :key="popup.kind"
    :x="popup.x"
    :y="popup.y"
    :label="families[popup.kind].label"
    @close="popup = undefined"
  >
    <div
      v-if="popup.kind === 'balloon'"
      class="view--composition-create-tools field-grid"
    >
      <label class="field-label"
        >默认排向<select
          class="choice-input"
          :value="preferences.vertical ? 'vertical' : 'horizontal'"
          @change="
            setPreferences({ vertical: ($event.target as HTMLSelectElement).value === 'vertical' })
          "
        >
          <option
            class="choice-item"
            value="horizontal"
          >
            横排
          </option>
          <option
            class="choice-item"
            value="vertical"
          >
            竖排
          </option>
        </select></label
      >
      <label class="field-label"
        >默认对白字体<select
          class="choice-input"
          :value="preferences.fontFamily ?? ''"
          @change="
            setPreferences({ fontFamily: ($event.target as HTMLSelectElement).value || undefined })
          "
        >
          <option
            class="choice-item"
            value=""
          >
            默认字体
          </option>
          <option
            v-for="font in mangaFonts"
            :key="font.value"
            class="choice-item"
            :value="font.value"
          >
            {{ font.label }}
          </option>
        </select></label
      >
    </div>
    <div
      v-if="popup.kind === 'balloon'"
      class="view--composition-create-tools ink-family"
      role="group"
      aria-label="气泡轮廓"
    >
      <button
        class="control-btn"
        type="button"
        :aria-pressed="isInkFamily"
        @click="isInkFamily = true"
      >
        V5 原稿
      </button>
      <button
        class="control-btn"
        type="button"
        :aria-pressed="!isInkFamily"
        @click="isInkFamily = false"
      >
        基础
      </button>
    </div>
    <div class="view--composition-create-tools template-grid">
      <div
        v-for="preset in options"
        :key="preset.kind === 'balloon' ? (preset.ink ?? preset.id) : preset.id"
        class="preset-option"
      >
        <button
          class="control-btn"
          :title="preset.kind === 'sound' ? soundPresets[preset.id].hint : undefined"
          @pointerdown="start($event, preset)"
          @click="place(preset)"
        >
          <CompositionPresetPreview :preset="preset" /><span class="item-text">{{
            preset.kind === 'balloon' && preset.id === 'borderless' ? '只排字' : preset.label
          }}</span>
        </button>
      </div>
    </div>
  </Popover>
  <Teleport to="body"
    ><div
      v-if="ghost"
      class="view--composition-create-tools preset-ghost"
      :style="{ left: ghost.x + 'px', top: ghost.y + 'px' }"
    >
      <CompositionPresetPreview :preset="ghost.preset" /></div
  ></Teleport>
</template>

<script lang="ts" setup>
/** 提供画格、文字和效果等创建工具，按当前构图的编辑条件启用操作。 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { MessageCircle, AudioLines, Scan } from 'lucide-vue-next'

import {
  presets,
  createPreset,
  type Preset,
  type PresetHit,
} from '@/renderer/src/service/storyboard'
import { balloonPreferences, saveBalloonPreferences, type Layer } from '@/shared/model'
import { mangaFonts } from '@/shared/lettering/manga-fonts'
import { soundPresets } from '@/shared/lettering/sound-presets'
import { state } from '@/renderer/src/service/editor'
import { composition } from '@/renderer/src/store/composition-context'
import Popover from '@/renderer/src/component/Popover.vue'

import CompositionPresetPreview from './CompositionPresetPreview.vue'

type CreationPreset = Exclude<Preset, { kind: 'template' }>
const emit = defineEmits<{ lettering: [layer: Layer] }>()
const props = defineProps<{
  hit: (event: PointerEvent, whole: boolean) => PresetHit | undefined
  clear: () => void
}>()
const preferences = ref(balloonPreferences())
const setPreferences = (patch: ReturnType<typeof balloonPreferences>) => {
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
const isInkFamily = ref(true)
const options = computed(() =>
  presets.filter(
    (preset): preset is CreationPreset =>
      preset.kind !== 'template' &&
      preset.kind === popup.value?.kind &&
      (preset.kind !== 'balloon' ||
        preset.id === 'borderless' ||
        !!preset.ink === isInkFamily.value),
  ),
)
const choose = (event: MouseEvent, kind: CreationPreset['kind']) => {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  popup.value = { x: bounds.left, y: bounds.bottom, kind }
}
let held: { id: number; x: number; y: number; preset: CreationPreset; pageId?: string } | undefined
const ghost = ref<{ x: number; y: number; preset: CreationPreset }>()
const cancel = () => {
  held = undefined
  ghost.value = undefined
  props.clear()
  window.removeEventListener('pointermove', move, true)
  window.removeEventListener('pointerup', release, true)
  window.removeEventListener('pointercancel', cancel, true)
  window.removeEventListener('blur', cancel)
  window.removeEventListener('keydown', escape, true)
}
const escape = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopImmediatePropagation()
    popup.value = undefined
    cancel()
  }
}
const start = (e: PointerEvent, preset: CreationPreset) => {
  if (!e.isPrimary || e.button || held || state.value?.busy) return
  held = { id: e.pointerId, x: e.clientX, y: e.clientY, preset, pageId: composition.pageId }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', cancel, true)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', escape, true)
}
const move = (e: PointerEvent) => {
  if (!held || held.id !== e.pointerId) return
  if (!ghost.value && Math.hypot(e.clientX - held.x, e.clientY - held.y) <= 5) return
  e.preventDefault()
  popup.value = undefined
  ghost.value = { x: e.clientX + 12, y: e.clientY + 12, preset: held.preset }
  props.hit(e, false)
}
const release = (e: PointerEvent) => {
  if (held?.id !== e.pointerId) return
  const { preset, pageId } = held
  if (ghost.value) {
    e.preventDefault()
    e.stopPropagation()
    const hit = props.hit(e, false)
    if (hit && composition.pageId === pageId && !state.value?.busy) {
      place(preset, hit)
    }
  }
  cancel()
}
const place = (preset: CreationPreset, hit?: PresetHit) => {
  popup.value = undefined
  void createPreset(preset, hit, (layer) => emit('lettering', layer))
}
onBeforeUnmount(cancel)
</script>

<style lang="less" scoped>
:where(.view--composition-create-tools) {
  &.ink-family {
    display: grid;
    gap: 3px;
    grid-template-columns: 1fr 1fr;
    padding: 3px;
    border-radius: 7px;
    background: var(--surface);
  }

  &.ink-family .control-btn {
    min-height: 28px;
    border: 0;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
  }

  &.ink-family .control-btn[aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--text);
  }

  .preset-option {
    display: grid;
    align-content: start;
  }

  &.template-grid {
    display: grid;
    gap: 5px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  &.template-grid .control-btn {
    display: grid;
    gap: 4px;
    justify-items: center;
    padding: 5px 3px;
    border-radius: 6px;
    background: var(--surface);
    font-size: 11px;
    cursor: grab;
    touch-action: none;
    transition:
      background var(--motion-fast) ease,
      border-color var(--motion-fast) ease;
  }

  &.template-grid .control-btn:hover {
    border-color: var(--accent);
    background: var(--surface-raised);
  }

  &.preset-ghost {
    position: fixed;
    z-index: 120000;
    width: 76px;
    padding: 4px;
    border-radius: 6px;
    background: var(--surface-raised);
    opacity: 0.76;
    pointer-events: none;
  }
}
</style>
