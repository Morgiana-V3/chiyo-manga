<template>
  <div class="view--blocking-compare motion-body content-wrap">
    <section class="plan content-section">
      <div class="tools content-wrap">
        <Dropdown
          v-if="sequences.length > 1"
          v-model="chosen"
          aria-label="对照范围"
          :options="sequencesList"
        />
        <strong
          v-else
          class="emphasis-text"
          :title="sequence.name"
          >{{ sequence.name }}</strong
        >
        <div
          class="segmented content-wrap"
          role="group"
          aria-label="俯视图显示"
        >
          <button
            v-for="(label, value) in angles"
            :key="value"
            class="control-btn"
            :aria-pressed="mode === value"
            @click="mode = value"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <div class="map-window content-wrap">
        <BlockingMap
          v-if="layout"
          :layout="layout"
          :lens="layout.lens"
          :crossings="mode === 'both' ? crossings : undefined"
          :previous="mode === 'both' && !hasMismatch ? previous.layout : undefined"
          :active="active"
        />
        <p
          v-else
          class="desc-text"
        >
          {{ mode === 'before' ? previous.unavailable : current.unavailable }}
        </p>
      </div>
      <p class="map-hint desc-text">{{ hint }}</p>
    </section>
    <section class="changes content-section">
      <div
        v-if="pairs.length > 1"
        class="navigation content-wrap"
      >
        <button
          class="icon-button control-btn"
          aria-label="往前一格"
          :disabled="index <= 1"
          title="往前一格（←）"
          @click="step(-1)"
        >
          <ChevronLeft :size="16" />
        </button>
        <Dropdown
          aria-label="对照画格"
          :model-value="String(index)"
          :options="pairs"
          @update:model-value="index = Number($event)"
        />
        <button
          class="icon-button control-btn"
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
        class="pair-label emphasis-text"
        >上一格 <ArrowRight :size="15" /> 本格</strong
      >
      <div class="shots content-wrap">
        <template
          v-for="(shot, i) in [previous, current]"
          :key="i"
        >
          <ArrowRight
            v-if="i"
            :size="14"
          />
          <div class="shot content-wrap">
            <Dropdown
              v-if="shot.choices"
              :model-value="shot.choice ?? ''"
              :aria-label="i ? '选择本格镜头' : '选择上一格镜头'"
              :options="shot.choices.map((c) => ({ label: c.label, value: c.value }))"
              @update:model-value="selected[shot.key] = $event"
            />
            <button
              class="control-btn"
              :class="{ 'is-showing': mode === (i ? 'after' : 'before') }"
              type="button"
              :title="shot.title"
              :aria-label="(i ? '查看本格' : '查看上一格') + ' · ' + shot.title"
              @click="showAngle(i)"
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
                class="missing item-text"
                >{{ shot.unavailable }}</span
              >
              <span class="item-text">{{ shot.title }}</span>
              <small
                v-if="shot.layout"
                class="tip-text"
                >{{ caption(shot) }}</small
              >
            </button>
          </div>
        </template>
      </div>
      <p
        class="summary desc-text"
        aria-live="polite"
      >
        {{
          hasMismatch
            ? '场景基准不同，已暂停对照'
            : motion?.summary ||
              previous.unavailable ||
              current.unavailable ||
              '缺少站位，无法对照这两格'
        }}
      </p>
      <div
        v-if="motion && isEmpty"
        class="empty-shots content-wrap"
      >
        <strong class="emphasis-text">空镜对照</strong>
        <div
          v-for="(shot, i) in [previous, current]"
          :key="i"
          class="content-wrap"
        >
          <span class="item-text">{{ i ? '本格' : '上一格' }}</span>
          <span class="item-text"
            >{{ shot.layout?.lens?.ratio }} · {{ shot.layout?.lens?.focalMm }} mm</span
          >
          <span
            v-if="shot.layout?.lens?.fixed"
            class="item-text"
            >机高 {{ Number(shot.layout.lens.fixed.y.toFixed(2)) }} m</span
          >
          <span
            v-else
            class="item-text"
            >自动取景</span
          >
        </div>
      </div>
      <template v-else-if="motion">
        <div class="list-head content-wrap">
          <strong class="emphasis-text">人物走位</strong
          ><span class="item-text">按编号对照 · 俯视图坐标 %</span>
        </div>
        <div
          :key="index"
          class="movement-list content-wrap"
        >
          <button
            v-for="actor in details"
            :key="actor.slot"
            class="control-btn"
            :data-person="actor.slot"
            :aria-pressed="actor.slot === active"
            @click="toggleActor(actor.slot)"
          >
            <b
              class="key-text"
              :style="{ background: subjectColor(actor.slot - 1) }"
              >{{ actor.slot }}</b
            >
            <span
              class="person item-text"
              :title="actor.name"
              >{{ actor.name }}</span
            >
            <span
              class="delta item-text"
              :class="{ 'is-unchanged': !actor.changed }"
              >{{ actor.label }}</span
            >
            <small class="tip-text"
              >{{ actor.position
              }}<template v-if="actor.from && actor.to">
                · {{ actor.oldHeading }}°<template v-if="actor.turn">
                  → {{ actor.heading }}°</template
                ></template
              ></small
            >
            <small
              v-if="crossings.has(actor.slot)"
              class="collision tip-text"
              >直线路径经过建筑截面</small
            >
            <small
              v-if="imageChanges.has(actor.slot)"
              class="screen-change tip-text"
              >画面 · {{ imageChanges.get(actor.slot) }}</small
            >
          </button>
        </div>
      </template>
      <p
        v-else
        class="info desc-text"
      >
        {{ comparisonIssue }}
      </p>
      <textarea
        v-if="textFallback"
        class="memo-input"
        aria-label="走位变化"
        readonly
        :value="textFallback"
        @focus="($event.target as HTMLTextAreaElement).select()"
      />
    </section>
  </div>
  <footer class="view--blocking-compare section-footer">
    <button
      class="control-btn"
      :disabled="!motion"
      @click="copy"
    >
      <component
        :is="isCopied ? Check : Copy"
        :size="14"
      />{{ isCopied ? '已复制' : '复制走位变化' }}
    </button>
    <span class="review-tip item-text">{{ comparisonHint }}</span>
    <button
      class="primary control-btn"
      @click="emit('back')"
    >
      返回编辑
    </button>
  </footer>
</template>

<script lang="ts" setup>
/** 对照同一场景的相邻站位，按动作步骤检查人物移动和镜头衔接。 */
import { computed, ref, watch } from 'vue'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy } from 'lucide-vue-next'

import { cameraEdges } from '@/shared/blocking/scene-blocking'
import { cameraAngle } from '@/shared/camera/camera-stage'
import { sameStage } from '@/shared/stage/stage-model'
import { pathCrossings } from '@/shared/stage/stage-section'
import { compareBlocking, motionDescription, screenChanges } from '@/shared/blocking/scene-motion'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import type { BlockingSequence, BlockingStep } from '@/renderer/src/service/camera'
import { subjectColor } from '@/renderer/src/service/agent'
import CameraPreview from '@/renderer/src/view/camera/CameraPreview.vue'

import BlockingMap from './BlockingMap.vue'
import BlockingPreview from './BlockingPreview.vue'

const props = defineProps<{ sequences: BlockingSequence[] }>()
const emit = defineEmits<{ back: [] }>()
// 同一页存在多个候选时，完整画页优先于单独的一对连线节点。
const chosen = ref(
  props.sequences.find(
    (s) =>
      s.id !== 'chain' &&
      s.steps.every((step) => step.layout) &&
      s.steps.length > props.sequences[0].steps.length,
  )?.id ?? props.sequences[0].id,
)
const sequence = computed(
  () => props.sequences.find((s) => s.id === chosen.value) ?? props.sequences[0],
)
const index = ref(sequence.value.index)
const sequencesList = computed(() => props.sequences.map((s) => ({ value: s.id, label: s.name })))
const pairSuffix = (a: BlockingStep, b: BlockingStep) => {
  if (a.choices || b.choices) return ' · 多机位'
  return a.layout && b.layout ? '' : ' · 缺站位'
}
const unit = computed(() => (sequence.value.id === 'chain' ? '镜' : '格'))
const pairs = computed(() =>
  sequence.value.steps.slice(1).map((step, i) => ({
    value: String(i + 1),
    label:
      '第 ' +
      (i + 1) +
      ' ' +
      unit.value +
      ' → 第 ' +
      (i + 2) +
      ' ' +
      unit.value +
      pairSuffix(step, sequence.value.steps[i]),
  })),
)
const selected = ref<Record<string, string>>({})
const resolveStep = (i: number) => {
  const step = sequence.value.steps[i]
  const key = sequence.value.id + '/' + i
  const choice =
    step?.choices?.find((c) => c.value === selected.value[key]) ??
    step?.choices?.find((c) => c.layout === step.layout)
  return { ...step, key, choice: choice?.value, layout: choice?.layout ?? step?.layout }
}
const caption = (step: BlockingStep) => {
  const layout = step.layout
  if (!layout) return ''
  if (!layout.lens) return cameraEdges[layout.camera].label + '机位'
  const type = layout.lens.backgroundOnly ? '空镜 · ' : ''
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
const isEmpty = computed(
  () =>
    !!(previous.value.layout?.lens?.backgroundOnly && current.value.layout?.lens?.backgroundOnly),
)
const hasMismatch = computed(() => {
  const a = previous.value.layout
  const b = current.value.layout
  return !!(a && b && !sameStage(a, b))
})
const crossings = computed(() => {
  const a = previous.value.layout
  const b = current.value.layout
  return a && b && !hasMismatch.value
    ? pathCrossings(a, b)
    : new Map<number, { x: number; y: number }>()
})
const title = computed(() => previous.value?.title + ' → ' + current.value?.title)
const imageChanges = computed(() => {
  const before = previous.value?.layout
  const after = current.value?.layout
  return before && after && !hasMismatch.value
    ? screenChanges(before, after)
    : new Map<number, string>()
})
const motion = computed(() => {
  const from = previous.value?.layout
  const to = current.value?.layout
  return from && to && !hasMismatch.value ? compareBlocking(from, to) : undefined
})
const angles = { before: '上一格', both: '叠加', after: '本格' } as const
const mode = ref<keyof typeof angles>('both')
const layout = computed(() =>
  mode.value === 'before' ? previous.value?.layout : current.value?.layout,
)
const active = ref<number>()
const isCopied = ref(false)
const textFallback = ref('')
const details = computed(() => {
  const result = motion.value
  if (!result) return []
  return [...result.actors].sort((a, b) => Number(b.changed) - Number(a.changed))
})
const hint = computed(() => {
  if (hasMismatch.value) return '场景、比例或摆放已变化，请分别查看两格。'
  if (!motion.value) return '两格都有关联站位时才能比较。'
  if (mode.value !== 'both') return '切换到「叠加」查看两格之间的变化。'
  if (crossings.value.size) return '橙色标记为直线与建筑截面的交点，请核对绕行或补中间动作。'
  if (isEmpty.value) return '粉色为上一格，绿色为本格。范围取自离地 0.6 米的水平截面。'
  if (!motion.value.changed.length && motion.value.cameraChanged && !motion.value.propsChanged)
    return '人物位置和朝向没变，画面变化来自机位。'
  return '虚线圆代表上一格，直箭头表示位移，弧线表示转身。'
})
watch(
  sequence,
  (value, old) => {
    if (value.id !== old.id || index.value >= value.steps.length) {
      index.value = value.index
    }
  },
  { flush: 'sync' },
)
watch([previous, current], () => {
  active.value = undefined
  isCopied.value = false
  textFallback.value = ''
  mode.value = 'both'
})
const step = (delta: number) => {
  index.value = Math.max(1, Math.min(sequence.value.steps.length - 1, index.value + delta))
}
const key = (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
    return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }
}
const copy = async () => {
  const a = previous.value.layout
  const b = current.value.layout
  if (!a || !b) return
  const text = [
    sequence.value.name + ' · ' + pairs.value[index.value - 1].label,
    motionDescription(a, b),
  ].join('\n')
  try {
    await navigator.clipboard.writeText(text)
    isCopied.value = true
  } catch {
    textFallback.value = text
  }
}
defineExpose({ key, title })

const comparisonIssue = computed(() => {
  if (hasMismatch.value) return '请核对两格的场景、跨度和模型摆放。'
  if (previous.value.choices || current.value.choices) return '请选择需要比较的镜头。'
  return '请将站位图或 3D 镜头连接到对应画格的生图节点。'
})

const comparisonHint = computed(() => {
  if (pairs.value.length > 1) return '← → 切换相邻两格'
  return isEmpty.value ? '切换上一格和本格查看取景' : '点击人物可突出显示'
})

const showAngle = (index: number) => {
  mode.value = index ? 'after' : 'before'
}

const toggleActor = (slot: number) => {
  active.value = active.value === slot ? undefined : slot
}
</script>

<style lang="less" scoped>
:where(.view--blocking-compare) {
  &.motion-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 378px;
    min-height: 0;
  }

  .plan {
    display: grid;
    gap: 10px;
    grid-template-rows: auto minmax(0, 1fr) auto;
    min-height: 0;
    padding: 14px 18px;
    border-right: 1px solid var(--line);
  }

  .tools,
  .navigation,
  .list-head,
  &.section-footer {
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

  .tools > .emphasis-text,
  .tools > :first-child,
  .navigation > :nth-child(2) {
    flex: 1;
    min-width: 0;
  }

  .tools > .emphasis-text,
  .person,
  .shots .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .map-window {
    display: grid;
    place-items: center;
    container-type: size;
    min-height: 0;
  }

  .map-window .blocking-map {
    width: min(100cqw, 100cqh);
    height: min(100cqw, 100cqh);
    border: 1px solid var(--line);
    border-radius: 10px;
  }

  .map-hint,
  .info,
  .map-window .desc-text {
    margin: 0;
    color: var(--text-muted);
    line-height: 1.6;
    text-align: center;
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
    align-items: center;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr) 14px minmax(0, 1fr);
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
    border-radius: 4px;
    background: #16171c;
  }

  .movement-list .collision {
    color: #ffcb7c;
  }

  .shot > .control-btn {
    display: grid;
    gap: 5px;
    grid-template-columns: minmax(0, 1fr);
    height: 100%;
    padding: 5px;
    text-align: center;
  }

  .shots :where(.control-btn).is-showing,
  .movement-list .control-btn[aria-pressed='true'] {
    border-color: var(--accent);
    background: #392d36;
  }

  .shots .missing {
    display: grid;
    place-items: center;
    min-height: 72px;
    color: var(--text-muted);
    line-height: 1.6;
    white-space: normal;
  }

  .summary {
    padding: 9px 11px;
    margin: 0;
    border: 1px solid #34514b;
    border-radius: 8px;
    background: #233331;
    color: #a7dcca;
    line-height: 1.5;
  }

  .empty-shots {
    display: grid;
    gap: 12px;
  }

  .empty-shots .content-wrap {
    display: grid;
    grid-template-columns: 1fr 1.6fr 1.4fr;
    color: var(--text-muted);
  }

  .list-head .item-text,
  .tip-text,
  .review-tip,
  :where(.delta).is-unchanged {
    font-size: 12px;
    color: var(--text-muted);
  }

  .empty-shots .content-wrap:first-of-type .item-text:first-child {
    color: var(--accent);
  }

  .empty-shots .content-wrap:last-of-type .item-text:first-child {
    color: var(--success-text);
  }

  .movement-list {
    min-height: 96px;
    overflow: auto;
  }

  .movement-list .control-btn {
    display: grid;
    gap: 4px 9px;
    grid-template-columns: 21px minmax(0, 1fr) auto;
    width: 100%;
    padding: 8px;
    border: 1px solid transparent;
    background: transparent;
    text-align: left;
  }

  .movement-list .control-btn:hover {
    background: #303139;
  }

  .movement-list .key-text {
    width: 21px;
    border-radius: 50%;
    color: #15171c;
    line-height: 21px;
    text-align: center;
  }

  .movement-list .tip-text {
    grid-column: 2/-1;
  }

  .movement-list .screen-change {
    color: #a7dcca;
    line-height: 1.45;
    white-space: normal;
  }

  .delta {
    max-width: 158px;
    text-align: right;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  &.section-footer {
    padding: 12px 18px;
    border-top: 1px solid var(--line);
    background: #24252b;
  }
}
</style>
