<script setup lang="ts">
import { computed } from 'vue'
import type { GenerationInput } from '../../../shared/model'
import { formats, samplers, samplerNames, schedules } from '../../../shared/nai-controls'
const props = defineProps<{
  input: GenerationInput
  direct: boolean
  inpaint: boolean
  sourceSize?: string
  count: number
}>()
const emit = defineEmits<{ patch: [Partial<GenerationInput>]; count: [number] }>()
function field<K extends keyof GenerationInput>(key: K, fallback: GenerationInput[K]) {
  return computed({
    get: () => props.input[key] ?? fallback,
    set: (value: GenerationInput[K]) => emit('patch', { [key]: value }),
  })
}
const version = field('version', 'v5')
const width = field('width', 832)
const height = field('height', 1216)
const steps = field('steps', 23)
const scale = field('scale', 5)
const rescale = field('cfgRescale', 0)
const sampler = field('sampler', 'k_euler_ancestral')
const quality = field('qualityTags', false)
const uc = field('ucPreset', 'none')
const seed = computed({
  get: () => props.input.seed ?? '',
  set: (v: string | number) => emit('patch', { seed: v === '' ? undefined : Number(v) }),
})
const schedule = computed({
  get: () =>
    props.inpaint && (!props.direct || props.input.noiseSchedule === 'native')
      ? 'karras'
      : (props.input.noiseSchedule ?? (props.direct ? 'karras' : 'native')),
  set: (v) => emit('patch', { noiseSchedule: v }),
})
const size = computed(
  () => formats.find(([, w, h]) => w === width.value && h === height.value)?.[0] ?? '',
)
function preset(name: string) {
  const f = formats.find(([n]) => n === name)
  if (f) emit('patch', { width: f[1], height: f[2] })
}
const maxSteps = computed(() => (props.inpaint && !props.direct ? 28 : 50))
</script>
<template>
  <div class="nai-params">
    <h3>模型与画幅</h3>
    <label v-if="!direct"
      >模型<select
        v-model="version"
        aria-label="模型"
      >
        <option value="v4.5">NovelAI V4.5 Full</option>
        <option value="v5">NovelAI V5 Full</option>
      </select></label
    >
    <p v-else>NovelAI V4.5 Full</p>
    <template v-if="!inpaint">
      <label
        >画幅预设<select
          :value="size"
          aria-label="画幅预设"
          @change="preset(($event.target as HTMLSelectElement).value)"
        >
          <option value="">自定义</option>
          <option
            v-for="[name, w, h] in formats"
            :key="name"
            :value="name"
          >
            {{ name }} · {{ w }} × {{ h }}
          </option>
        </select></label
      >
      <div class="field-grid">
        <label
          >宽度<input
            v-model.number="width"
            type="number"
            min="64"
            max="2048"
            step="64" /></label
        ><label
          >高度<input
            v-model.number="height"
            type="number"
            min="64"
            max="2048"
            step="64"
        /></label>
      </div>
    </template>
    <p v-else>重绘画幅 · {{ sourceSize || '请选择原图' }}</p>
    <h3>采样</h3>
    <label
      >步数 · {{ steps
      }}<input
        v-model.number="steps"
        aria-label="步数"
        type="range"
        min="1"
        :max="maxSteps"
    /></label>
    <label
      >提示词引导 · {{ scale
      }}<input
        v-model.number="scale"
        aria-label="提示词引导"
        type="range"
        min="0"
        max="10"
        step="0.1"
    /></label>
    <label
      >种子<input
        v-model="seed"
        type="number"
        min="0"
        max="4294967295"
        step="1"
        placeholder="留空随机"
    /></label>
    <div class="count-row">
      <span>生成张数</span
      ><button
        v-for="n in [1, 2, 4]"
        :key="n"
        type="button"
        :aria-label="'生成张数 ' + n"
        :aria-pressed="count === n"
        @click="emit('count', n)"
      >
        {{ n }}
      </button>
    </div>
    <small v-if="count > 1">逐张提交。指定种子时，每张递增 1。</small>
    <details>
      <summary>高级采样</summary>
      <label
        >采样器<select
          v-model="sampler"
          aria-label="采样器"
        >
          <option
            v-for="(v, i) in samplers"
            :key="v"
            :value="v"
          >
            {{ samplerNames[i] }}
          </option>
        </select></label
      >
      <label
        >噪声调度<select
          v-model="schedule"
          aria-label="噪声调度"
          :disabled="inpaint && !direct"
        >
          <option
            v-for="v in schedules"
            :key="v"
            :value="v"
            :disabled="inpaint && v === 'native'"
          >
            {{ v }}
          </option>
        </select></label
      >
      <label
        >引导重缩放 · {{ rescale
        }}<input
          v-model.number="rescale"
          aria-label="引导重缩放"
          type="range"
          min="0"
          max="1"
          step=".01"
      /></label>
    </details>
    <details>
      <summary>质量词与负面预设</summary>
      <label class="checkbox-label"
        ><input
          v-model="quality"
          type="checkbox"
        />追加模型质量词</label
      >
      <label
        >负面预设<select
          v-model="uc"
          aria-label="负面预设"
        >
          <option value="none">无</option>
          <option value="light">轻度</option>
          <option value="heavy">重度</option>
          <option value="human">人物</option>
        </select></label
      >
      <small v-if="uc === 'heavy' || uc === 'human'"
        >该预设包含 halftone 和 screentone，会抑制漫画网点。</small
      >
    </details>
  </div>
</template>
<style scoped>
.nai-params {
  display: grid;
  gap: 8px;
}

.nai-params h3 {
  margin: 6px 0 0;
  font-size: 13px;
}

.nai-params p {
  margin: 0;
}

.count-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.count-row span {
  margin-right: auto;
}

.count-row button[aria-pressed='true'] {
  border-color: var(--accent);
  color: var(--accent);
}
</style>
