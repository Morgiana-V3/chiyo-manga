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
import { Check, Copy, LocateFixed } from 'lucide-vue-next'
import type { WorkspaceAgentReference } from '../../../shared/workspace-agent'
import { parseBoardMarkdown, type MarkdownBlock, type MarkdownInline } from '../board-markdown'

const props = defineProps<{
  content?: string
  blocks?: MarkdownBlock[]
  streaming?: boolean
  elements?: ReadonlyMap<string, WorkspaceAgentReference>
}>()
const emit = defineEmits<{ locate: [id: string] }>()
const blocks = computed(() => props.blocks ?? parseBoardMarkdown(props.content ?? ''))
const copied = ref<string>()
const copyError = ref('')
let resetCopy: ReturnType<typeof setTimeout> | undefined
let copyAttempt = 0

function renderInline(token: MarkdownInline): VNodeChild {
  if (token.type === 'checkbox') {
    return h('input', {
      class: 'task-check',
      type: 'checkbox',
      checked: token.checked,
      disabled: true,
      'aria-label': token.checked ? '已完成' : '待完成',
    })
  }
  if ('text' in token) {
    if (token.type === 'code') return h('code', { class: 'markdown-inline-code' }, token.text)
    if (!token.text.includes('[[')) return token.text
    const parts: VNodeChild[] = []
    let offset = 0
    for (const match of token.text.matchAll(/\[\[element:([a-f\d-]{36})\]\]/gi)) {
      parts.push(token.text.slice(offset, match.index))
      const target = props.elements?.get(match[1])
      if (target) {
        parts.push(
          h(
            'button',
            {
              class: 'reply-mention',
              type: 'button',
              title: '定位到 ' + target.name,
              onClick: () => emit('locate', target.id),
            },
            [h(LocateFixed, { size: 12, 'aria-hidden': true }), target.name],
          ),
        )
      } else {
        parts.push('（画布中未找到此元素）')
      }
      offset = match.index + match[0].length
    }
    let tail = token.text.slice(offset)
    if (props.streaming) tail = tail.replace(/\[\[element:[\da-f-]*\]?$/i, '')
    parts.push(tail)
    return parts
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
  <div
    class="agent-markdown"
    :class="{ 'is-streaming': streaming }"
    :aria-busy="streaming || undefined"
  >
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
        v-else-if="block.type === 'table'"
        class="markdown-table"
        tabindex="0"
        role="region"
        aria-label="回复表格"
      >
        <table>
          <thead>
            <tr>
              <th
                v-for="(cell, col) in block.headers"
                :key="col"
                scope="col"
                :style="{ textAlign: block.align[col] }"
              >
                <InlineText :tokens="cell" />
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(row, r) in block.rows"
              :key="r"
            >
              <td
                v-for="(cell, col) in row"
                :key="col"
                :style="{ textAlign: block.align[col] }"
              >
                <InlineText :tokens="cell" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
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
        <AgentMarkdown
          :blocks="block.blocks"
          :elements="elements"
          :streaming="streaming && index === blocks.length - 1"
          @locate="emit('locate', $event)"
        />
      </blockquote>
      <hr v-else />
    </template>
    <div
      v-if="content !== undefined && !streaming"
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

<style lang="less">
.agent-markdown {
  white-space: normal;
  overflow-wrap: anywhere;
  user-select: text;
  line-height: 1.8;
  min-width: 0;
}

.agent-markdown p {
  white-space: pre-line;
  margin: 0 0 0.8em;
}

.agent-markdown h1,
.agent-markdown h2,
.agent-markdown h3,
.agent-markdown h4,
.agent-markdown h5,
.agent-markdown h6 {
  font-size: 1.02em;
  font-weight: 650;
  line-height: 1.4;
  margin: 1em 0 0.35em;
}

.agent-markdown h1 {
  margin-block: 1.35em 0.55em;
  font-size: 1.5em;
}

.agent-markdown h2 {
  margin-block: 1.25em 0.5em;
  font-size: 1.3em;
}

.agent-markdown h3 {
  margin-block: 1.15em 0.4em;
  font-size: 1.14em;
}

.agent-markdown ul,
.agent-markdown ol {
  padding-left: 1.6em;
  margin: 0.75em 0;
}

.agent-markdown li {
  margin: 0.3em 0;
}

.agent-markdown strong {
  font-weight: 650;
}

.agent-markdown code {
  font-family: 'Cascadia Mono', Consolas, monospace;
  font-size: 0.92em;
  background: var(--control-hover);
  border: 1px solid color-mix(in srgb, var(--line) 72%, transparent);
  border-radius: 4px;
  padding: 1px 5px;
  white-space: break-spaces;
}

.agent-markdown pre {
  max-width: 100%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  padding: 12px;
  background: var(--surface-raised);
  border: 1px solid var(--line);
  border-radius: 10px;
  margin: 0.8em 0;
  line-height: 1.6;
}

.agent-markdown pre code {
  padding: 0;
  border: 0;
  background: none;
  white-space: inherit;
}

.agent-markdown blockquote {
  margin: 1em 0;
  padding: 0.45em 0.85em;
  background: var(--surface-raised);
  border-inline-start: 2px solid var(--line);
  color: var(--text-muted);
}

.agent-markdown blockquote > :last-child {
  margin-bottom: 0;
}

.agent-markdown .reply-mention {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
}

.agent-markdown .reply-mention:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.agent-markdown table {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  border-collapse: collapse;
  font-size: 0.95em;
  margin: 0.8em 0;
}

.agent-markdown th,
.agent-markdown td {
  min-width: 6em;
  padding: 7px 10px;
  vertical-align: top;
  border: 1px solid var(--line);
  text-align: left;
}

.agent-markdown hr {
  border: 0;
  border-top: 1px solid var(--line);
  margin: 1.45em 0;
}

.agent-markdown > :first-child {
  margin-top: 0;
}

.agent-markdown > :last-child {
  margin-bottom: 0;
}

.is-streaming > :is(p, h1, h2, h3, h4, h5, h6):last-child::after,
.is-streaming > :is(ol, ul):last-child > li:last-child::after,
.is-streaming > .markdown-table:last-child tbody tr:last-child td:last-child::after,
.is-streaming > .markdown-code:last-child code::after {
  content: '';
  display: inline-block;
  width: 0.5em;
  height: 0.5em;
  margin-left: 0.28em;
  border-radius: 50%;
  background: var(--accent);
  vertical-align: 0.06em;
  animation: md-stream-breathe 1.1s ease-in-out infinite;
}

@keyframes md-stream-breathe {
  0%,
  100% {
    opacity: 0.9;
    transform: scale(1);
  }

  50% {
    opacity: 0.35;
    transform: scale(0.72);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .agent-markdown.is-streaming
    > :is(p, h1, h2, h3, h4, h5, h6, ul, ol, blockquote, .markdown-code, .markdown-table) {
    animation: md-stream-appear 260ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  @keyframes md-stream-appear {
    from {
      opacity: 0.3;
      transform: translateY(2px);
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .is-streaming > :is(p, h1, h2, h3, h4, h5, h6):last-child::after,
  .is-streaming > :is(ol, ul):last-child > li:last-child::after,
  .is-streaming > .markdown-table:last-child tbody tr:last-child td:last-child::after,
  .is-streaming > .markdown-code:last-child code::after {
    animation: none;
    opacity: 0.7;
  }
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

.agent-markdown .task-check {
  width: 12px;
  height: 12px;
  margin: 0 5px 0 0;
  accent-color: var(--accent);
}

.agent-markdown li:has(> .task-check) {
  list-style: none;
  margin-inline-start: -16px;
}

.markdown-code {
  position: relative;
}

.markdown-code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  background: var(--surface-raised);
  color: var(--text-muted);
  border: 1px solid var(--line);
  border-bottom: 0;
  border-radius: 10px 10px 0 0;
  font-size: 11px;
}

.markdown-code pre {
  margin-top: 0;
  border-radius: 0 0 10px 10px;
}
</style>
