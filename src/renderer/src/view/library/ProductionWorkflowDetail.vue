<template>
  <section
    v-for="step in entries"
    :key="step.id"
    :data-step="step.id"
    class="view--production-workflow-detail workflow-step content-section"
    tabindex="-1"
  >
    <AgentMarkdown :blocks="step.blocks" />
    <div class="actions">
      <button
        class="control-btn"
        type="button"
        draggable="true"
        @dragstart="$emit('drag', $event, step.reference)"
        @click="$emit('quote', step.reference)"
      >
        <MessageSquarePlus :size="14" />引用这一步
      </button>
      <button
        class="control-btn"
        type="button"
        @click="copy(step)"
      >
        <Check
          v-if="copied === step.id"
          :size="14"
        />
        <Copy
          v-else
          :size="14"
        />
        {{ copied === step.id ? '已复制' : '复制提问' }}
      </button>
      <small
        v-if="failed === step.id"
        class="tip-text"
        role="status"
        >请选中上方提问文字复制</small
      >
    </div>
    <details
      v-if="step.illustration"
      class="disclosure"
    >
      <summary class="disclosure-title">前后对照 · {{ step.illustration.name }}</summary>
      <GuideComparison :guide="step.illustration" />
    </details>
  </section>
</template>

<script lang="ts" setup>
/** 展示制作流程的步骤、工具与具体操作，按阅读顺序呈现说明。 */
import { ref } from 'vue'
import { Check, Copy, MessageSquarePlus } from 'lucide-vue-next'

import type { WorkflowArticle } from '@/renderer/src/service/library'
import { parseBoardMarkdown } from '@/renderer/src/tool/board-markdown'
import AgentMarkdown from '@/renderer/src/view/agent/AgentMarkdown.vue'

import GuideComparison from './GuideComparison.vue'

type Step = WorkflowArticle['steps'][number]
const props = defineProps<{ steps: Step[] }>()
defineEmits<{ quote: [id: string]; drag: [event: DragEvent, id: string] }>()
const entries = props.steps.map((step) => ({ ...step, blocks: parseBoardMarkdown(step.body) }))
const copied = ref('')
const failed = ref('')

const copy = async (step: Step) => {
  try {
    await navigator.clipboard.writeText(step.question)
    copied.value = step.id
    failed.value = ''
  } catch {
    copied.value = ''
    failed.value = step.id
  }
}
</script>

<style lang="less" scoped>
:where(.view--production-workflow-detail) {
  &.workflow-step {
    margin-top: 28px;
    scroll-margin-top: 8px;
    border-top: 1px solid var(--line);
  }

  &.workflow-step:focus {
    outline: none;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .actions .control-btn {
    padding: 6px 10px;
    font-size: 13px;
  }

  .disclosure {
    margin-top: 12px;
    font-size: 14px;
  }

  .disclosure-title {
    padding: 6px 0;
    font-weight: 600;
    cursor: pointer;
  }
}
</style>
