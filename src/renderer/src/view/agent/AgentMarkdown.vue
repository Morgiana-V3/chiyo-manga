<template>
  <div
    class="view--agent-markdown agent-markdown"
    :class="{ 'is-streaming': streaming, 'markdown--guide': variant === 'guide' }"
    :aria-busy="streaming || undefined"
  >
    <template
      v-for="(block, index) in blocks"
      :key="index"
    >
      <component
        :is="`h${block.level}`"
        v-if="block.type === 'heading'"
        :class="{
          'view-title': block.level === 1,
          'section-title': block.level === 2,
          'subsection-title': block.level === 3,
          'topic-title': block.level === 4,
          'paragraph-title': block.level === 5,
          'note-title': block.level === 6,
        }"
      >
        <InlineText :tokens="block.content" />
      </component>
      <p
        v-else-if="block.type === 'paragraph'"
        class="desc-text"
      >
        <InlineText :tokens="block.content" />
      </p>
      <div
        v-else-if="block.type === 'table'"
        class="markdown-table"
        tabindex="0"
        role="region"
        aria-label="回复表格"
      >
        <table class="content-table">
          <thead>
            <tr class="table-row">
              <th
                v-for="(cell, col) in block.headers"
                :key="col"
                class="column-title"
                scope="col"
                :style="{ textAlign: block.align[col] }"
              >
                <InlineText :tokens="cell" />
              </th>
            </tr>
          </thead>
          <tbody class="table-content">
            <tr
              v-for="(row, r) in block.rows"
              :key="r"
              class="table-row"
            >
              <td
                v-for="(cell, col) in row"
                :key="col"
                class="cell-content"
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
          <span class="item-text">{{ block.language || '代码' }}</span>
          <button
            type="button"
            class="icon-button control-btn"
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
        <pre class="code-block"><code class="code-text">{{ block.text }}</code></pre>
      </div>
      <component
        :is="block.ordered ? 'ol' : 'ul'"
        v-else-if="block.type === 'list'"
        :class="{ 'sequence-list': block.ordered, 'bullet-list': !block.ordered }"
        :start="block.ordered ? block.start : undefined"
      >
        <li
          v-for="(item, itemIndex) in block.items"
          :key="itemIndex"
          class="list-item"
        >
          <InlineText :tokens="item" />
        </li>
      </component>
      <blockquote
        v-else-if="block.type === 'quote'"
        class="quote-block"
      >
        <AgentMarkdown
          :blocks="block.blocks"
          :elements="elements"
          :streaming="streaming && index === blocks.length - 1"
          @locate="emit('locate', $event)"
        />
      </blockquote>
      <hr
        v-else
        class="divider-line"
      />
    </template>
    <div
      v-if="content !== undefined && !streaming"
      class="markdown-actions"
    >
      <button
        type="button"
        class="icon-button markdown-copy control-btn"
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
      class="markdown-copy-error tip-text"
      role="status"
      >{{ copyError }}</small
    >
  </div>
</template>

<script lang="ts" setup>
/** 渲染助手的结构化回复，按增量播放状态更新段落、列表和行内格式。 */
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

import type { WorkspaceAgentReference } from '@/shared/agent/workspace-agent'
import {
  parseBoardMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
} from '@/renderer/src/tool/board-markdown'

const props = defineProps<{
  variant?: 'guide'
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

const renderInline = (token: MarkdownInline): VNodeChild => {
  if (token.type === 'checkbox') {
    return h('input', {
      class: 'task-check field-input',
      type: 'checkbox',
      checked: token.checked,
      disabled: true,
      'aria-label': token.checked ? '已完成' : '待完成',
    })
  }
  if ('text' in token) {
    if (token.type === 'code')
      return h('code', { class: 'markdown-inline-code code-text' }, token.text)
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
              class: 'reply-mention control-btn',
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
    if (props.streaming) {
      tail = tail.replace(/\[\[element:[\da-f-]*\]?$/i, '')
    }
    parts.push(tail)
    return parts
  }
  return h(
    token.type,
    { class: { 'emphasis-text': token.type === 'strong' } },
    token.children.map(renderInline),
  )
}

const InlineText = defineComponent({
  props: { tokens: { type: Array as PropType<MarkdownInline[]>, required: true } },
  setup(props) {
    return () => props.tokens.map(renderInline)
  },
})

const copy = async (value: string, key: string): Promise<void> => {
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

<style lang="less" scoped>
:where(.view--agent-markdown) {
  &.agent-markdown {
    min-width: 0;
    line-height: 1.8;
    white-space: normal;
    overflow-wrap: anywhere;
    user-select: text;
  }

  &.agent-markdown .desc-text {
    margin: 0 0 0.8em;
    white-space: pre-line;
  }

  &.agent-markdown .view-title,
  &.agent-markdown .section-title,
  &.agent-markdown .subsection-title,
  &.agent-markdown .topic-title,
  &.agent-markdown .paragraph-title,
  &.agent-markdown .note-title {
    margin: 1em 0 0.35em;
    font-size: 1.02em;
    font-weight: 650;
    line-height: 1.4;
  }

  &.agent-markdown .view-title {
    margin-block: 1.35em 0.55em;
    font-size: 1.5em;
  }

  &.agent-markdown .section-title {
    margin-block: 1.25em 0.5em;
    font-size: 1.3em;
  }

  &.agent-markdown .subsection-title {
    margin-block: 1.15em 0.4em;
    font-size: 1.14em;
  }

  &.agent-markdown .bullet-list,
  &.agent-markdown .sequence-list {
    padding-left: 0;
    margin: 0.75em 0;
  }

  &.agent-markdown .list-item {
    margin-block: 0.3em;
    margin-inline-start: 1.6em;
  }

  &.agent-markdown :deep(.emphasis-text) {
    font-weight: 650;
  }

  &.agent-markdown :deep(.code-text) {
    padding: 1px 5px;
    border: 1px solid color-mix(in srgb, var(--line) 72%, transparent);
    border-radius: 4px;
    background: var(--control-hover);
    font-family: 'Cascadia Mono', Consolas, monospace;
    font-size: 0.92em;
    white-space: break-spaces;
  }

  &.agent-markdown .code-block {
    max-width: 100%;
    padding: 12px;
    margin: 0.8em 0;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-raised);
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  &.agent-markdown .code-block .code-text {
    padding: 0;
    border: 0;
    background: none;
    white-space: inherit;
  }

  &.agent-markdown .quote-block {
    padding: 0.45em 0.85em;
    margin: 1em 0;
    border-inline-start: 2px solid var(--line);
    background: var(--surface-raised);
    color: var(--text-muted);
  }

  &.agent-markdown .quote-block > :last-child {
    margin-bottom: 0;
  }

  &.agent-markdown :deep(.reply-mention) {
    display: inline-flex;
    align-items: baseline;
    gap: 3px;
    min-height: 0;
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    color: var(--accent);
    cursor: pointer;
  }

  &.agent-markdown :deep(.reply-mention):hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  &.agent-markdown .content-table {
    display: block;
    max-width: 100%;
    margin: 0.8em 0;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    border-collapse: collapse;
    font-size: 0.95em;
  }

  &.agent-markdown .column-title,
  &.agent-markdown .cell-content {
    vertical-align: top;
    min-width: 6em;
    padding: 7px 10px;
    border: 1px solid var(--line);
    text-align: left;
  }

  &.agent-markdown .divider-line {
    margin: 1.45em 0;
    border: 0;
    border-top: 1px solid var(--line);
  }

  &.agent-markdown > :first-child {
    margin-top: 0;
  }

  &.agent-markdown > :last-child {
    margin-bottom: 0;
  }

  &.is-streaming
    > :is(
      .desc-text,
      .view-title,
      .section-title,
      .subsection-title,
      .topic-title,
      .paragraph-title,
      .note-title
    ):last-child::after,
  &.is-streaming > :is(.sequence-list, .bullet-list):last-child > .list-item:last-child::after,
  &.is-streaming
    > .markdown-table:last-child
    .table-content
    .table-row:last-child
    .cell-content:last-child::after,
  &.is-streaming > .markdown-code:last-child .code-text::after {
    content: '';
    display: inline-block;
    vertical-align: 0.06em;
    width: 0.5em;
    height: 0.5em;
    margin-left: 0.28em;
    border-radius: 50%;
    background: var(--accent);
    animation: agent-markdown-md-stream-breathe 1.1s ease-in-out infinite;
  }

  @media (prefers-reduced-motion: no-preference) {
    &.agent-markdown.is-streaming
      > :is(
        .desc-text,
        .view-title,
        .section-title,
        .subsection-title,
        .topic-title,
        .paragraph-title,
        .note-title,
        .bullet-list,
        .sequence-list,
        .quote-block,
        .markdown-code,
        .markdown-table
      ) {
      animation: agent-markdown-md-stream-appear 260ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    &.is-streaming
      > :is(
        .desc-text,
        .view-title,
        .section-title,
        .subsection-title,
        .topic-title,
        .paragraph-title,
        .note-title
      ):last-child::after,
    &.is-streaming > :is(.sequence-list, .bullet-list):last-child > .list-item:last-child::after,
    &.is-streaming
      > .markdown-table:last-child
      .table-content
      .table-row:last-child
      .cell-content:last-child::after,
    &.is-streaming > .markdown-code:last-child .code-text::after {
      opacity: 0.7;
      animation: none;
    }
  }

  .markdown-actions {
    display: flex;
    justify-content: flex-end;
  }

  .markdown-copy {
    width: 24px;
    min-height: 22px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-out);
  }

  &.agent-markdown:hover .markdown-copy,
  &.agent-markdown:focus-within .markdown-copy {
    opacity: 1;
  }

  .markdown-copy-error {
    color: var(--accent);
  }

  &.agent-markdown :deep(.task-check) {
    width: 12px;
    height: 12px;
    margin: 0 5px 0 0;
    accent-color: var(--accent);
  }

  &.agent-markdown .list-item:has(> .task-check) {
    margin-inline-start: max(0px, calc(1.6em - 16px));
    list-style: none;
  }

  .markdown-code {
    position: relative;
  }

  .markdown-code-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    border: 1px solid var(--line);
    border-bottom: 0;
    border-radius: 10px 10px 0 0;
    background: var(--surface-raised);
    font-size: 11px;
    color: var(--text-muted);
  }

  .markdown-code .code-block {
    margin-top: 0;
    border-radius: 0 0 10px 10px;
  }

  &.agent-markdown.markdown--guide {
    margin-top: 24px;
    line-height: 1.85;
  }

  &.agent-markdown.markdown--guide .section-title {
    font-size: 1.16em;
  }

  &.agent-markdown.markdown--guide .quote-block {
    border-color: var(--accent);
    border-radius: 0 5px 5px 0;
    color: var(--text);
  }

  &.agent-markdown.markdown--guide .quote-block .agent-markdown {
    margin: 0;
  }

  &.agent-markdown.markdown--guide .column-title {
    background: var(--surface-raised);
  }

  @container (width < 420px) {
    &.agent-markdown.markdown--guide .column-title,
    &.agent-markdown.markdown--guide .cell-content {
      min-width: 4em;
      padding: 5px 6px;
    }
  }
}

@keyframes agent-markdown-md-stream-breathe {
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

@keyframes agent-markdown-md-stream-appear {
  from {
    opacity: 0.3;
    transform: translateY(2px);
  }
}
</style>
