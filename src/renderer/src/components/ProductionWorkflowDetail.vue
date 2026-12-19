<script setup lang="ts">
import { ref } from 'vue'
import { Check, Copy, MessageSquarePlus } from 'lucide-vue-next'
import type { WorkflowArticle } from '../workflow-article'
import { parseBoardMarkdown } from '../board-markdown'
import AgentMarkdown from './AgentMarkdown.vue'
import GuideComparison from './GuideComparison.vue'

type Step = WorkflowArticle['steps'][number]
const props = defineProps<{ steps: Step[] }>()
defineEmits<{ quote: [id: string]; drag: [event: DragEvent, id: string] }>()
const entries = props.steps.map((step) => ({ ...step, blocks: parseBoardMarkdown(step.body) }))
const copied = ref('')
const failed = ref('')

async function copy(step: Step) {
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

<template>
  <section
    v-for="step in entries"
    :key="step.id"
    :data-step="step.id"
    class="workflow-step"
    tabindex="-1"
  >
    <AgentMarkdown :blocks="step.blocks" />
    <div class="actions">
      <button
        type="button"
        draggable="true"
        @dragstart="$emit('drag', $event, step.reference)"
        @click="$emit('quote', step.reference)"
      >
        <MessageSquarePlus :size="14" />引用这一步
      </button>
      <button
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
        role="status"
        >请选中上方提问文字复制</small
      >
    </div>
    <details v-if="step.illustration">
      <summary>前后对照 · {{ step.illustration.name }}</summary>
      <GuideComparison :guide="step.illustration" />
    </details>
  </section>
</template>

<style scoped lang="less">
.workflow-step {
  border-top: 1px solid var(--line);
  margin-top: 28px;
  scroll-margin-top: 8px;
}

.workflow-step:focus {
  outline: none;
}

.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.actions button {
  font-size: 13px;
  padding: 6px 10px;
}

details {
  font-size: 14px;
  margin-top: 12px;
}

summary {
  cursor: pointer;
  font-weight: 600;
  padding: 6px 0;
}
</style>
