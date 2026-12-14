<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { Check, ChevronDown, Copy, MessageSquarePlus } from 'lucide-vue-next'
import type { ProductionWorkflow, WorkflowStep } from '../../../shared/production-workflows'
import { guideById } from '../../../shared/comic-guides'
import { techniqueDragType } from '../../../shared/technique-reference'
import GuideComparison from './GuideComparison.vue'

const props = defineProps<{ flow: ProductionWorkflow; start?: string }>()
defineEmits<{ quote: [id: string] }>()
const active = ref(props.start ?? props.flow.steps[0].id)
const copied = ref('')
const notice = ref('')
async function toggleStep(event: MouseEvent, id: string) {
  const button = event.currentTarget as HTMLButtonElement
  active.value = active.value === id ? '' : id
  await nextTick()
  button.scrollIntoView({ block: 'nearest' })
}
function stepKey(s: WorkflowStep) {
  return props.flow.id + '/' + s.id
}
async function copy(step: WorkflowStep) {
  try {
    await navigator.clipboard.writeText(step.prompt)
    copied.value = step.id
    notice.value = ''
  } catch {
    copied.value = ''
    notice.value = '请选中上方提问文字复制'
  }
}
function drag(e: DragEvent, step: WorkflowStep) {
  if (!e.dataTransfer) return
  e.dataTransfer.effectAllowed = 'copy'
  e.dataTransfer.setData(techniqueDragType, stepKey(step))
}
const steps = props.flow.steps.map((s) => ({
  ...s,
  illustration: s.guide ? guideById.get(s.guide) : undefined,
}))
</script>
<template>
  <article class="route">
    <header>
      <small>AI 制作流程　/　{{ flow.steps.length }} 步</small>
      <h2>{{ flow.name }}</h2>
      <p>{{ flow.summary }}</p>
    </header>
    <details class="model-list">
      <summary>模型与工具分工</summary>
      <div class="models">
        <section
          v-for="model in flow.models"
          :key="model.name"
        >
          <strong>{{ model.name }}</strong>
          <p>{{ model.job }}</p>
          <p class="note">{{ model.limit }}</p>
        </section>
      </div>
    </details>
    <section
      v-for="(s, index) in steps"
      :key="s.id"
      class="step"
    >
      <button
        type="button"
        class="step-toggle"
        :aria-expanded="active === s.id"
        @click="toggleStep($event, s.id)"
      >
        <b>{{ String(index + 1).padStart(2, '0') }}</b
        ><span
          >{{ s.name }}<small>{{ s.tool }}</small></span
        ><ChevronDown :size="15" />
      </button>
      <div
        v-if="active === s.id"
        class="body"
      >
        <p>{{ s.action }}</p>
        <div class="practice">
          <h3>试一试</h3>
          <p>{{ s.practice }}</p>
        </div>
        <details v-if="s.illustration">
          <summary>前后对照 · {{ s.illustration.name }}</summary>
          <GuideComparison :guide="s.illustration" />
        </details>
        <h3>验收方法</h3>
        <p>{{ s.check }}</p>
        <h3>可以这样问 AI</h3>
        <p class="question">{{ s.prompt }}</p>
        <div class="actions">
          <button
            type="button"
            draggable="true"
            @dragstart="drag($event, s)"
            @click="$emit('quote', stepKey(s))"
          >
            <MessageSquarePlus :size="14" />引用这一步
          </button>
          <button
            type="button"
            @click="copy(s)"
          >
            <Check
              v-if="copied === s.id"
              :size="14"
            /><Copy
              v-else
              :size="14"
            />{{ copied === s.id ? '已复制' : '复制提问' }}
          </button>
          <small
            v-if="notice"
            role="status"
            >{{ notice }}</small
          >
        </div>
      </div>
    </section>
  </article>
</template>
<style scoped lang="less">
.route {
  max-width: 820px;
  margin: 18px auto;
  container-type: inline-size;
  font-size: 13px;
  line-height: 1.75;
  user-select: text;
}

h2 {
  font-size: 19px;
  line-height: 1.4;
  margin: 6px 0;
}

p {
  margin: 4px 0 8px;
}

h3 {
  font-size: 13px;
  margin: 16px 0 4px;
}

small,
.note {
  color: var(--text-muted);
  font-size: 12px;
  display: block;
  font-weight: 400;
}

summary {
  cursor: pointer;
  font-weight: 600;
  padding: 8px 0;
}

.model-list {
  background: var(--surface-sunken);
  border-radius: 8px;
  padding: 4px 12px;
  margin: 16px 0 10px;
}

.models {
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 225px), 1fr));
}

.models section {
  border-top: 1px solid var(--line);
  padding-top: 10px;
}

.step {
  border-bottom: 1px solid var(--line);
}

.step-toggle {
  scroll-margin-block: 64px 140px;
  background: transparent;
  border: 0;
  width: 100%;
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  gap: 10px;
  text-align: left;
  font-size: 14px;
  font-weight: 600;
  padding: 12px 6px;
  align-items: center;
  line-height: 1.6;
}

.step-toggle b {
  font-weight: 500;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.step-toggle:hover {
  background: var(--control-hover);
}

.step-toggle[aria-expanded='true'] svg {
  transform: rotate(180deg);
}

.step-toggle[aria-expanded='true'] b {
  color: var(--accent);
}

.body {
  margin: 0 6px 18px 40px;
}

.practice {
  background: var(--surface-sunken);
  border-radius: 8px;
  margin-block: 12px;
  padding: 10px 12px;
}

.practice h3,
.practice p {
  margin: 0;
}

.practice h3 {
  font-size: 12px;
  margin-bottom: 4px;
  color: var(--text-muted);
}

.question {
  padding: 12px;
  border-radius: 8px;
  background: var(--surface-sunken);
}

.actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.actions button {
  font-size: 12px;
  padding: 6px 10px;
  white-space: nowrap;
}

@container (width < 430px) {
  .body {
    margin-left: 6px;
  }

  .step-toggle {
    font-size: 13px;
  }
}

@container (width < 255px) {
  .step-toggle {
    grid-template-columns: 20px minmax(0, 1fr) auto;
    gap: 6px;
    scroll-margin-block-start: 94px;
  }

  .actions button {
    padding-inline: 6px;
    gap: 4px;
  }
}
</style>
