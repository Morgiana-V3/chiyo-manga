<script setup lang="ts">
import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  type PropType,
  type VNodeChild,
} from 'vue'
import { Check, Copy } from 'lucide-vue-next'
import { parseBoardMarkdown, type MarkdownBlock, type MarkdownInline } from '../board-markdown'

const props = defineProps<{ content?: string; blocks?: MarkdownBlock[] }>()
const blocks = computed(() => props.blocks ?? parseBoardMarkdown(props.content ?? ''))
const copied = ref<string>()
const copyError = ref('')
let resetCopy: ReturnType<typeof setTimeout> | undefined
let copyAttempt = 0

function renderInline(token: MarkdownInline): VNodeChild {
  if ('text' in token) {
    return token.type === 'text'
      ? token.text
      : h('code', { class: 'markdown-inline-code' }, token.text)
  }
  return h(token.type, token.children.map(renderInline))
}

const InlineText = defineComponent({
  props: { tokens: { type: Array as PropType<MarkdownInline[]>, required: true } },
  setup(props) {
    return () => props.tokens.map(renderInline)
  },
})

async function copy(value: string, key: string): Promise<void> {
  clearTimeout(resetCopy)
  copied.value = undefined
  copyError.value = ''
  const attempt = ++copyAttempt
  try {
    await navigator.clipboard.writeText(value)
    if (attempt !== copyAttempt) {
      return
    }
    clearTimeout(resetCopy)
    copyError.value = ''
    copied.value = key
    resetCopy = setTimeout(() => {
      copied.value = undefined
    }, 1500)
  } catch {
    if (attempt === copyAttempt) {
      copyError.value = '复制失败，可选中文字后复制'
    }
  }
}

onBeforeUnmount(() => {
  copyAttempt++
  clearTimeout(resetCopy)
})
</script>

<template>
  <div class="agent-markdown">
    <template
      v-for="(block, index) in blocks"
      :key="index"
    >
      <component
        :is="`h${block.level}`"
        v-if="block.type === 'heading'"
      >
        <InlineText :tokens="block.content" />
      </component>
      <p v-else-if="block.type === 'paragraph'"><InlineText :tokens="block.content" /></p>
      <div
        v-else-if="block.type === 'code'"
        class="markdown-code"
      >
        <div class="markdown-code-header">
          <span>{{ block.language || '代码' }}</span>
          <button
            type="button"
            class="icon-button"
            :aria-label="copied === String(index) ? '已复制代码' : '复制代码'"
            title="复制代码"
            @click="copy(block.text, String(index))"
          >
            <component
              :is="copied === String(index) ? Check : Copy"
              :size="13"
            />
          </button>
        </div>
        <pre><code>{{ block.text }}</code></pre>
      </div>
      <component
        :is="block.ordered ? 'ol' : 'ul'"
        v-else-if="block.type === 'list'"
        :start="block.ordered ? block.start : undefined"
      >
        <li
          v-for="(item, itemIndex) in block.items"
          :key="itemIndex"
        >
          <InlineText :tokens="item" />
        </li>
      </component>
      <blockquote v-else-if="block.type === 'quote'">
        <AgentMarkdown :blocks="block.blocks" />
      </blockquote>
      <hr v-else />
    </template>
    <div
      v-if="content !== undefined"
      class="markdown-actions"
    >
      <button
        type="button"
        class="icon-button markdown-copy"
        :aria-label="copied === 'source' ? '已复制原文' : '复制原文'"
        title="复制原文"
        @click="copy(content, 'source')"
      >
        <component
          :is="copied === 'source' ? Check : Copy"
          :size="13"
        />
      </button>
    </div>
    <small
      v-if="copyError"
      class="markdown-copy-error"
      role="status"
      >{{ copyError }}</small
    >
  </div>
</template>

<style scoped lang="less">
.agent-markdown {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: 8px;
  overflow-wrap: anywhere;
  line-height: 1.6;
  user-select: text;
}

.agent-markdown :is(h1, h2, h3, h4, p, blockquote, pre, ol, ul) {
  margin: 0;
}

.agent-markdown h1 {
  font-size: 17px;
}

.agent-markdown h2 {
  font-size: 15px;
}

.agent-markdown h3,
.agent-markdown h4 {
  font-size: 13px;
}

.agent-markdown p {
  white-space: pre-wrap;
}

.agent-markdown :is(ol, ul) {
  padding-inline-start: 20px;
}

.agent-markdown blockquote {
  padding-inline-start: 9px;
  color: var(--text-muted);
  border-inline-start: 2px solid var(--accent);
}

.agent-markdown hr {
  width: 100%;
  margin: 2px 0;
  border: 0;
  border-top: 1px solid var(--line);
}

.markdown-code {
  min-width: 0;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 6px;
}

.markdown-code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 6px 3px 9px;
  color: var(--text-muted);
  border-bottom: 1px solid var(--line);
}

.markdown-code pre {
  padding: 7px 9px;
  overflow-x: auto;
  white-space: pre;
}

.markdown-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: -4px;
}

.markdown-copy {
  width: 24px;
  min-height: 22px;
  opacity: 0;
  transition: opacity var(--motion-fast) var(--ease-out);
}

.agent-markdown:hover .markdown-copy,
.agent-markdown:focus-within .markdown-copy {
  opacity: 1;
}

.markdown-copy-error {
  color: var(--accent);
}

@media (prefers-reduced-motion: reduce) {
  .markdown-copy {
    transition: none;
  }
}
</style>

<style lang="less">
.agent-markdown code {
  font-family: Consolas, 'Cascadia Mono', monospace;
}

.agent-markdown .markdown-inline-code {
  padding: 1px 4px;
  background: var(--surface);
  border-radius: 3px;
}
</style>
