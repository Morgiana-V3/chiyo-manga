<template>
  <div class="view--sound-inspector sound-inspector">
    <div class="sample">
      <svg
        class="vector-img"
        :viewBox="preview"
        :style="{ background: curve.border }"
        aria-hidden="true"
      >
        <SoundVisual
          :layer="layer"
          :curve="curve"
        />
      </svg>
      <label class="field-label"
        >声源
        <Dropdown
          :model-value="preset ?? ''"
          :options="preset ? options : [{ value: '' as const, label: '自定' }, ...options]"
          @update:model-value="choose"
        />
      </label>
    </div>
    <p
      v-if="preset"
      class="muted desc-text"
    >
      {{ soundPresets[preset].hint }}
    </p>
    <div class="field-grid">
      <label
        v-for="f in dimensions"
        :key="f.id"
        class="field-label"
        >{{ f.label }}
        <input
          class="field-input"
          type="number"
          :min="f.min"
          :max="f.max"
          :step="f.step"
          :value="value(f)"
          @change="setField($event, f)"
        />
      </label>
      <LetteringInk
        :layer="layer"
        @patch="emit('patch', $event)"
      />
    </div>
    <p
      v-if="(curve.ink ?? 0) < 0"
      class="muted desc-text"
    >
      负值让笔画变细。缩小检查细横和点画是否清楚。
    </p>
    <label class="follow field-label">
      <input
        class="field-input"
        type="checkbox"
        :checked="!!curve.autoSpace"
        @change="edit({ autoSpace: !curve.autoSpace })"
      />
      随字数重排
    </label>
    <p
      v-if="!curve.autoSpace"
      class="muted desc-text"
    >
      已保留手调轨迹。重新勾选会重排三个控制点。
    </p>
    <details class="disclosure">
      <summary class="disclosure-title">字体、描边与收尾</summary>
      <FontInspector
        :layer="layer"
        :page-id="pageId"
      />
      <div class="field-grid">
        <label
          v-for="f in detail"
          :key="f.id"
          class="field-label"
          >{{ f.label }}
          <input
            class="field-input"
            type="number"
            :min="f.min"
            :max="f.max"
            :step="f.step"
            :value="value(f)"
            @change="setField($event, f)"
          />
        </label>
        <label class="follow field-label">
          <input
            class="field-input"
            type="checkbox"
            :checked="curve.tangent"
            @change="edit({ tangent: !curve.tangent })"
          />
          沿曲线转动
        </label>
      </div>
    </details>
  </div>
</template>

<script lang="ts" setup>
/** 编辑拟声文字的走向、形状和笔画效果，展示可用的排版参数。 */
import { computed } from 'vue'

import type { Layer } from '@/shared/model'
import { soundCorners, soundGlyphs, type SoundCurve } from '@/shared/lettering/sound-lettering'
import {
  soundPresetIds,
  soundPresets,
  currentSound,
  soundType,
  soundEdit,
  type SoundPreset,
} from '@/shared/lettering/sound-presets'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

import SoundVisual from './SoundVisual.vue'
import FontInspector from './FontInspector.vue'
import LetteringInk from './LetteringInk.vue'

const props = defineProps<{ layer: Layer; curve: SoundCurve; pageId: string }>()
const emit = defineEmits<{ patch: [patch: Partial<Layer>] }>()
const preset = computed(() => currentSound(props.layer))
const options = soundPresetIds.map((id) => ({
  value: id,
  label: soundPresets[id].label + ' · ' + soundPresets[id].sample,
}))
const preview = computed(() => {
  const corners = soundGlyphs(props.layer, props.curve).flatMap((g) => soundCorners(g, props.curve))
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const padding = props.layer.fontSize * 0.08
  return [
    x - padding,
    y - padding,
    Math.max(...xs) - x + padding * 2,
    Math.max(...ys) - y + padding * 2,
  ].join(' ')
})
const choose = (id: SoundPreset | '') => {
  if (id) {
    emit('patch', soundEdit(props.layer, soundType(id, props.curve)))
  }
}
const edit = (changes: Partial<SoundCurve>) => {
  emit('patch', soundEdit(props.layer, { soundCurve: { ...props.curve, ...changes } }))
}
const dimensions = [
  { id: 'stretchX', label: '字宽 %', min: 35, max: 300, step: 1, factor: 100, fallback: 1 },
  { id: 'stretchY', label: '字高 %', min: 35, max: 300, step: 1, factor: 100, fallback: 1 },
  { id: 'skew', label: '倾斜 °', min: -40, max: 40, step: 1, factor: 1, fallback: 0 },
  { id: 'ink', label: '笔画增减 %', min: -2.5, max: 10, step: 0.1, factor: 100, fallback: 0 },
] as const
const detail = [
  { id: 'outline', label: '描边 px', min: 0, max: 16, step: 0.05, factor: 1, fallback: 0 },
  { id: 'endSize', label: '末字大小 %', min: 25, max: 250, step: 1, factor: 100, fallback: 1 },
  {
    id: 'endOpacity',
    label: '末字不透明度 %',
    min: 10,
    max: 100,
    step: 1,
    factor: 100,
    fallback: 1,
  },
] as const
type Field = (typeof dimensions | typeof detail)[number]
const value = (field: Field) => {
  return Number(((props.curve[field.id] ?? field.fallback) * field.factor).toFixed(2))
}
const setField = (event: Event, field: Field) => {
  const input = event.target as HTMLInputElement
  const next = input.valueAsNumber
  if (!Number.isFinite(next)) {
    input.value = String(value(field))
    return
  }
  const limited = Math.min(field.max, Math.max(field.min, next))
  input.value = String(limited)
  if (limited !== value(field)) {
    edit({ [field.id]: limited / field.factor })
  }
}
</script>

<style lang="less" scoped>
:where(.view--sound-inspector) {
  &.sound-inspector {
    grid-column: 1 / -1;
    margin: 4px 0 8px;
  }

  .sample {
    display: grid;
    align-items: center;
    gap: 10px;
    grid-template-columns: 35% minmax(0, 1fr);
  }

  .sample :where(.vector-img, .lucide) {
    width: 100%;
    height: 54px;
    padding: 4px;
    border-radius: 5px;
  }

  .sample .field-label {
    margin: 0;
  }

  .follow {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }

  .muted {
    margin: 5px 0;
    font-size: 12px;
    line-height: 1.55;
  }

  .disclosure {
    padding-top: 7px;
    border-top: 1px solid var(--line);
  }

  .disclosure-title {
    cursor: pointer;
  }
}
</style>
