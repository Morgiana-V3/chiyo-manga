<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy } from 'lucide-vue-next'
import { cameraEdges } from '../../../shared/scene-blocking'
import { cameraAngle } from '../../../shared/camera-stage'
import { sameStage } from '../../../shared/stage-model'
import { pathCrossings } from '../../../shared/stage-section'
import CameraPreview from './CameraPreview.vue'
import { compareBlocking, motionDescription, screenChanges } from '../../../shared/scene-motion'
import AppSelect from '../components/AppSelect.vue'
import type { BlockingSequence, BlockingStep } from './blocking-sequence'
import BlockingMap from './BlockingMap.vue'
import BlockingPreview from './BlockingPreview.vue'
import { subjectColor } from './nai-v5'

const props = defineProps<{ sequences: BlockingSequence[] }>()
const emit = defineEmits<{ back: [] }>()
// Prefer a complete page over a single linked pair on that page.
const chosen = ref(
  props.sequences.find((s) => s.id !== 'chain' && s.steps.every(step=>step.layout) && s.steps.length > props.sequences[0].steps.length)
    ?.id ?? props.sequences[0].id,
)
const sequence = computed(
  () => props.sequences.find((s) => s.id === chosen.value) ?? props.sequences[0],
)
const index = ref(sequence.value.index)
const sequencesList = computed(() => props.sequences.map((s) => ({ value: s.id, label: s.name })))
function pairSuffix(a:BlockingStep,b:BlockingStep) {
  if(a.choices || b.choices) return ' · 多机位'
  return a.layout && b.layout ? '' : ' · 缺站位'
}
const unit = computed(()=>sequence.value.id==='chain'?'镜':'格')
const pairs = computed(() =>
  sequence.value.steps.slice(1).map((step, i) => ({
    value: String(i + 1),
    label:
      '第 ' +
      (i + 1) +
      ' '+unit.value+' → 第 ' +
      (i + 2) +
      ' '+unit.value +
      pairSuffix(step, sequence.value.steps[i]),
  })),
)
const selected = ref<Record<string, string>>({})
function resolveStep(i: number) {
  const step = sequence.value.steps[i]
  const key = sequence.value.id + '/' + i
  const choice =
    step?.choices?.find((c) => c.value === selected.value[key]) ??
    step?.choices?.find((c) => c.layout === step.layout)
  return { ...step, key, choice: choice?.value, layout: choice?.layout ?? step?.layout }
}
function caption(step: BlockingStep) {
  const layout = step.layout
  if (!layout) return ''
  if (!layout.lens) return cameraEdges[layout.camera].label + '机位'
  const type=layout.lens.backgroundOnly ? '空镜 · ': ''
  return (
    (step.trial ? '试拍 · ' : type) +
    cameraAngle(layout.lens.pitch) +
    ' · ' +
    layout.lens.focalMm +
    ' mm'
  )
}
const previous = computed(() => resolveStep(index.value - 1))
const current = computed(() => resolveStep(index.value))
const empty = computed(()=>!!(previous.value.layout?.lens?.backgroundOnly && current.value.layout?.lens?.backgroundOnly))
const mismatch = computed(() => {
  const a = previous.value.layout;
    const b = current.value.layout
  return !!(a && b && !sameStage(a, b))
})
const crossings = computed(() => {
  const a = previous.value.layout;
    const b = current.value.layout
  return a && b && !mismatch.value
    ? pathCrossings(a, b)
    : new Map<number, { x: number; y: number }>()
})
const title = computed(() => previous.value?.title + ' → ' + current.value?.title)
const imageChanges = computed(() => {
  const before = previous.value?.layout
  const after = current.value?.layout
  return before && after && !mismatch.value
    ? screenChanges(before, after)
    : new Map<number, string>()
})
const motion = computed(() => {
  const from = previous.value?.layout
  const to = current.value?.layout
  return from && to && !mismatch.value ? compareBlocking(from, to) : undefined
})
const angles = { before: '上一格', both: '叠加', after: '本格' } as const
const mode = ref<keyof typeof angles>('both')
const layout = computed(() =>
  mode.value === 'before' ? previous.value?.layout : current.value?.layout,
)
const active = ref<number>()
const copied = ref(false)
const textFallback = ref('')
const details = computed(() => {
  const result = motion.value
  if (!result) return []
  return [...result.actors].sort((a, b) => Number(b.changed) - Number(a.changed))
})
const hint = computed(() => {
  if (mismatch.value) return '场景、比例或摆放已变化，请分别查看两格。'
  if (!motion.value) return '两格都有关联站位时才能比较。'
  if (mode.value !== 'both') return '切换到「叠加」查看两格之间的变化。'
  if (crossings.value.size) return '橙色标记为直线与建筑截面的交点，请核对绕行或补中间动作。'
  if (empty.value)
    return '粉色为上一格，绿色为本格。范围取自离地 0.6 米的水平截面。'
  if (!motion.value.changed.length && motion.value.cameraChanged && !motion.value.propsChanged)
    return '人物位置和朝向没变，画面变化来自机位。'
  return '虚线圆代表上一格，直箭头表示位移，弧线表示转身。'
})
watch(
  sequence,
  (value, old) => {
    if (value.id !== old.id || index.value >= value.steps.length) index.value = value.index
  },
  { flush: 'sync' },
)
watch([previous, current], () => {
  active.value = undefined
  copied.value = false
  textFallback.value = ''
  mode.value = 'both'
})
function step(delta: number) {
  index.value = Math.max(1, Math.min(sequence.value.steps.length - 1, index.value + delta))
}
function key(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }
}
async function copy() {
  const a = previous.value.layout
  const b = current.value.layout
  if (!a || !b) return
  const text = [
    sequence.value.name + ' · ' + pairs.value[index.value - 1].label,
    motionDescription(a, b),
  ].join('\n')
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
  } catch {
    textFallback.value = text
  }
}
defineExpose({ key, title })
</script>
<template>
  <div class="motion-body">
    <section class="plan">
      <div class="tools">
        <AppSelect
          v-if="sequences.length > 1"
          v-model="chosen"
          aria-label="对照范围"
          :options="sequencesList"
        />
        <strong
          v-else
          :title="sequence.name"
          >{{ sequence.name }}</strong
        >
        <div
          class="segmented"
          role="group"
          aria-label="俯视图显示"
        >
          <button
            v-for="(label, value) in angles"
            :key="value"
            :aria-pressed="mode === value"
            @click="mode = value"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <div class="map-window">
        <BlockingMap
          v-if="layout"
          :layout="layout"
          :lens="layout.lens"
          :crossings="mode === 'both' ? crossings : undefined"
          :previous="mode === 'both' && !mismatch ? previous.layout : undefined"
          :active="active"
        />
        <p v-else>{{ mode === 'before' ? previous.unavailable : current.unavailable }}</p>
      </div>
      <p class="map-hint">{{ hint }}</p>
    </section>
    <section class="changes">
      <div
        v-if="pairs.length > 1"
        class="navigation"
      >
        <button
          class="icon-button"
          aria-label="往前一格"
          :disabled="index <= 1"
          title="往前一格（←）"
          @click="step(-1)"
        >
          <ChevronLeft :size="16" />
        </button>
        <AppSelect
          aria-label="对照画格"
          :model-value="String(index)"
          :options="pairs"
          @update:model-value="index = Number($event)"
        />
        <button
          class="icon-button"
          aria-label="往后一格"
          :disabled="index >= sequence.steps.length - 1"
          title="往后一格（→）"
          @click="step(1)"
        >
          <ChevronRight :size="16" />
        </button>
      </div>
      <strong
        v-else
        class="pair-label"
        >上一格 <ArrowRight :size="15" /> 本格</strong
      >
      <div class="shots">
        <template
          v-for="(shot, i) in [previous, current]"
          :key="i"
        >
          <ArrowRight
            v-if="i"
            :size="14"
          />
          <div class="shot">
            <AppSelect
              v-if="shot.choices"
              :model-value="shot.choice ?? ''"
              :aria-label="i ? '选择本格镜头' : '选择上一格镜头'"
              :options="shot.choices.map((c) => ({ label: c.label, value: c.value }))"
              @update:model-value="selected[shot.key] = $event"
            />
            <button
              :class="{ showing: mode === (i ? 'after' : 'before') }"
              type="button"
              :title="shot.title"
              :aria-label="(i ? '查看本格' : '查看上一格') + ' · ' + shot.title"
              @click="mode = i ? 'after' : 'before'"
            >
              <CameraPreview
                v-if="shot.layout?.lens"
                :scene="shot.layout"
              />
              <BlockingPreview
                v-else-if="shot.layout"
                :layout="shot.layout"
                :active="active"
              />
              <span
                v-else
                class="missing"
                >{{ shot.unavailable }}</span
              >
              <span>{{ shot.title }}</span>
              <small v-if="shot.layout">{{ caption(shot) }}</small>
            </button>
          </div>
        </template>
      </div>
      <p
        class="summary"
        aria-live="polite"
      >
        {{
          mismatch
            ? '场景基准不同，已暂停对照'
            : motion?.summary ||
              previous.unavailable ||
              current.unavailable ||
              '缺少站位，无法对照这两格'
        }}
      </p>
      <div v-if="motion && empty" class="empty-shots">
        <strong>空镜对照</strong>
        <div v-for="(shot,i) in [previous,current]" :key="i">
          <span>{{i?'本格':'上一格'}}</span>
          <span>{{shot.layout?.lens?.ratio}} · {{shot.layout?.lens?.focalMm}} mm</span>
          <span v-if="shot.layout?.lens?.fixed">机高 {{Number(shot.layout.lens.fixed.y.toFixed(2))}} m</span>
          <span v-else>自动取景</span>
        </div>
      </div>
      <template v-else-if="motion">
        <div class="list-head"><strong>人物走位</strong><span>按编号对照 · 俯视图坐标 %</span></div>
        <div
          :key="index"
          class="movement-list"
        >
          <button
            v-for="actor in details"
            :key="actor.slot"
            :data-person="actor.slot"
            :aria-pressed="actor.slot === active"
            @click="active = actor.slot === active ? undefined : actor.slot"
          >
            <b :style="{ background: subjectColor(actor.slot - 1) }">{{ actor.slot }}</b>
            <span
              class="person"
              :title="actor.name"
              >{{ actor.name }}</span
            >
            <span
              class="delta"
              :class="{ unchanged: !actor.changed }"
              >{{ actor.label }}</span
            >
            <small
              >{{ actor.position
              }}<template v-if="actor.from && actor.to">
                · {{ actor.oldHeading }}°<template v-if="actor.turn">
                  → {{ actor.heading }}°</template
                ></template
              ></small
            >
            <small
              v-if="crossings.has(actor.slot)"
              class="collision"
              >直线路径经过建筑截面</small
            >
            <small
              v-if="imageChanges.has(actor.slot)"
              class="screen-change"
              >画面 · {{ imageChanges.get(actor.slot) }}</small
            >
          </button>
        </div>
      </template>
      <p
        v-else
        class="info"
      >
        {{
          mismatch
            ? '请核对两格的场景、跨度和模型摆放。'
            : previous.choices || current.choices
              ? '请选择需要比较的镜头。'
              : '请将站位图或 3D 镜头连接到对应画格的生图节点。'
        }}
      </p>
      <textarea
        v-if="textFallback"
        aria-label="走位变化"
        readonly
        :value="textFallback"
        @focus="($event.target as HTMLTextAreaElement).select()"
      />
    </section>
  </div>
  <footer>
    <button
      :disabled="!motion"
      @click="copy"
    >
      <component
        :is="copied ? Check : Copy"
        :size="14"
      />{{ copied ? '已复制' : '复制走位变化' }}
    </button>
    <span class="review-tip">{{
      pairs.length > 1 ? '← → 切换相邻两格' : empty ? '切换上一格和本格查看取景' : '点击人物可突出显示'
    }}</span>
    <button
      class="primary"
      @click="emit('back')"
    >
      返回编辑
    </button>
  </footer>
</template>
<style scoped lang="less">
.motion-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 378px;
  min-height: 0;
}

.plan {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  min-height: 0;
  gap: 10px;
  padding: 14px 18px;
  border-right: 1px solid var(--line);
}

.tools,
.navigation,
.list-head,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pair-label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 32px;
}

.tools > strong,
.tools > :first-child,
.navigation > :nth-child(2) {
  min-width: 0;
  flex: 1;
}

.tools > strong,
.person,
.shots span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-window {
  display: grid;
  place-items: center;
  min-height: 0;
  container-type: size;
}

.map-window .blocking-map {
  width: min(100cqw, 100cqh);
  height: min(100cqw, 100cqh);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.map-hint,
.info,
.map-window p {
  margin: 0;
  text-align: center;
  line-height: 1.6;
  color: var(--text-muted);
}

.changes {
  display: flex;
  flex-direction: column;
  gap: 13px;
  min-height: 0;
  padding: 14px 18px;
  overflow: auto;
}

.shots {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 14px minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
}

.shot {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.shot .camera-preview {
  height: 74px;
  background: #16171c;
  border-radius: 4px;
}
.movement-list .collision {
  color: #ffcb7c;
}

.shot > button {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 5px;
  padding: 5px;
  height: 100%;
  text-align: center;
}

.shots .showing,
.movement-list button[aria-pressed='true'] {
  border-color: var(--accent);
  background: #392d36;
}

.shots .missing {
  display: grid;
  place-items: center;
  min-height: 72px;
  color: var(--text-muted);
  white-space: normal;
  line-height: 1.6;
}

.summary {
  padding: 9px 11px;
  margin: 0;
  color: #a7dcca;
  background: #233331;
  border: 1px solid #34514b;
  border-radius: 8px;
  line-height: 1.5;
}

.empty-shots {
  display: grid;
  gap: 12px;
}
.empty-shots div {
  display: grid;
  grid-template-columns: 1fr 1.6fr 1.4fr;
  color: var(--text-muted);
}
.empty-shots div:first-of-type span:first-child {color: var(--accent);}
.empty-shots div:last-of-type span:first-child {color: #a7dcca;}

.list-head span,
small,
.review-tip,
.unchanged {
  color: var(--text-muted);
  font-size: 12px;
}

.movement-list {
  min-height: 96px;
  overflow: auto;
}

.movement-list button {
  display: grid;
  grid-template-columns: 21px minmax(0, 1fr) auto;
  gap: 4px 9px;
  width: 100%;
  border: 1px solid transparent;
  padding: 8px;
  text-align: left;
  background: transparent;
}

.movement-list button:hover {
  background: #303139;
}

.movement-list b {
  width: 21px;
  line-height: 21px;
  text-align: center;
  color: #15171c;
  border-radius: 50%;
}

.movement-list small {
  grid-column: 2/-1;
}

.movement-list .screen-change {
  white-space: normal;
  color: #a7dcca;
  line-height: 1.45;
}

.delta {
  max-width: 158px;
  overflow-wrap: anywhere;
  white-space: normal;
  text-align: right;
}

footer {
  padding: 12px 18px;
  background: #24252b;
  border-top: 1px solid var(--line);
}
</style>
