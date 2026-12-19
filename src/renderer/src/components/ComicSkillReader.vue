<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowReactive, shallowRef } from 'vue'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  MessageSquarePlus,
  X,
} from 'lucide-vue-next'
import { skillMarkdown, type ComicSkill } from '../../../shared/comic-skills'
import { useAnimatedDialog } from '../backdrop-close'
import type { WorkflowArticle } from '../workflow-article'
import ComicSkillDetail from './ComicSkillDetail.vue'
import ProductionWorkflowDetail from './ProductionWorkflowDetail.vue'

type Article = ComicSkill | WorkflowArticle
const props = defineProps<{ initial: Article; start?: string }>()
const emit = defineEmits<{
  close: []
  quote: [id: string]
  drag: [event: DragEvent, id: string]
}>()
const dialog = ref<HTMLDialogElement>()
const reader = ref<HTMLElement>()
const source = ref<HTMLElement>()
const item = shallowRef(props.initial)
const trail = shallowReactive<{ item: Article; top: number }[]>([])
const raw = ref(false)
const markdown = computed(() =>
  item.value.kind === 'workflow' ? item.value.markdown : skillMarkdown(item.value),
)
const copyStatus = ref<'copied' | 'error'>()
const close = useAnimatedDialog(dialog, () => emit('close'))

onMounted(() => {
  dialog.value?.showModal()
  if (item.value.kind === 'workflow' && props.start) {
    const step = reader.value?.querySelector<HTMLElement>(
      '[data-step="' + CSS.escape(props.start) + '"]',
    )
    step?.scrollIntoView({ block: 'start' })
    step?.focus({ preventScroll: true })
  }
})

async function read(entry: Article, top = 0, returnTo?: string) {
  item.value = entry
  copyStatus.value = undefined
  await nextTick()
  const view = reader.value
  const link =
    returnTo &&
    view?.querySelector<HTMLButtonElement>('[data-related="' + CSS.escape(returnTo) + '"]')
  const target = link || view
  view?.scrollTo(0, top)
  target?.focus({ preventScroll: true })
}

function follow(entry: ComicSkill) {
  trail.push({ item: item.value, top: reader.value?.scrollTop ?? 0 })
  void read(entry)
}

function back() {
  const previous = trail.pop()
  if (previous) {
    raw.value = false
    void read(previous.item, previous.top, item.value.id)
  }
}

async function switchMode(showSource: boolean) {
  raw.value = showSource
  await nextTick()
  const view = showSource ? source.value : reader.value
  view?.focus({ preventScroll: true })
}

async function copy() {
  const entry = item.value
  try {
    await navigator.clipboard.writeText(markdown.value)
    if (entry === item.value) {
      copyStatus.value = 'copied'
    }
  } catch {
    if (entry === item.value) {
      copyStatus.value = 'error'
      await switchMode(true)
    }
  }
}

function quote(id: string) {
  close(() => {
    emit('close')
    emit('quote', id)
  })
}

function drag(event: DragEvent, id: string) {
  emit('drag', event, id)
  // Wait until Chromium captures the drag image before releasing the canvas.
  requestAnimationFrame(() => {
    if (event.defaultPrevented || !dialog.value?.open) {
      return
    }
    dialog.value.close()
    emit('close')
  })
}
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="skill-reader"
      :aria-label="item.name"
      @cancel.prevent="close()"
      @keydown.stop
    >
      <header class="reader-header">
        <button
          v-if="trail.length"
          type="button"
          class="quiet back"
          aria-label="返回上篇"
          @click="back"
        >
          <ArrowLeft :size="16" />
          <span>返回上篇</span>
        </button>
        <div class="path">
          <BookOpen
            v-if="!trail.length"
            :size="17"
          />
          <span>{{ item.category }}</span>
          <ChevronRight :size="13" />
          <span>{{ item.topic }}</span>
        </div>
        <div
          class="segmented"
          role="group"
          aria-label="阅读方式"
        >
          <button
            type="button"
            :aria-pressed="!raw"
            @click="switchMode(false)"
          >
            阅读
          </button>
          <button
            type="button"
            :aria-pressed="raw"
            @click="switchMode(true)"
          >
            MD 原文
          </button>
        </div>
        <button
          class="quiet copy"
          type="button"
          aria-label="复制 Markdown"
          @click="copy"
        >
          <component
            :is="copyStatus === 'copied' ? Check : Copy"
            :size="15"
          />
          <span role="status">{{ copyStatus === 'copied' ? '已复制' : '复制 Markdown' }}</span>
        </button>
        <button
          type="button"
          class="primary"
          aria-label="引用到 AI"
          draggable="true"
          @dragstart="drag($event, item.id)"
          @click="quote(item.id)"
        >
          <MessageSquarePlus :size="15" />
          <span>引用到 AI</span>
        </button>
        <button
          type="button"
          class="quiet close"
          aria-label="关闭阅读弹窗"
          @click="close()"
        >
          <X :size="18" />
        </button>
      </header>
      <div
        v-show="!raw"
        ref="reader"
        role="region"
        aria-label="文章正文"
        class="reader-scroll"
        tabindex="0"
        autofocus
      >
        <ComicSkillDetail
          :key="item.id"
          :item="item"
          @related="follow"
        >
          <ProductionWorkflowDetail
            v-if="item.kind === 'workflow'"
            :steps="item.steps"
            @quote="quote"
            @drag="drag"
          />
        </ComicSkillDetail>
      </div>
      <div
        v-show="raw"
        :key="item.id"
        ref="source"
        role="region"
        aria-label="Markdown 原文"
        class="reader-scroll source"
        tabindex="0"
      >
        <p
          v-if="copyStatus === 'error'"
          role="status"
        >
          剪贴板不可用，请选中原文复制。
        </p>
        <pre>{{ markdown }}</pre>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped lang="less">
.skill-reader[open] {
  display: flex;
  flex-direction: column;
  width: min(920px, 94vw);
  height: min(960px, 90dvh);
  padding: 0;
  overflow: hidden;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line-strong);
  border-radius: 12px;
}

.reader-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 10px;
  padding: 13px 18px 13px 24px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
  white-space: nowrap;
}

.path {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-right: auto;
  color: var(--text-muted);
}

.path span:last-child {
  color: var(--text);
}

.quiet {
  background: transparent;
  color: var(--text-muted);
  border: 0;
  padding-inline: 8px;
}

.quiet:hover {
  background: var(--control-hover);
  color: var(--text);
}

.copy {
  min-width: 128px;
}

.back {
  margin-left: -8px;
}

.close {
  width: 32px;
  height: 32px;
  padding: 0;
}

.reader-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable both-edges;
  padding: 34px 5% 52px;
}

.reader-scroll:focus-visible {
  outline: none;
  box-shadow: inset 0 2px var(--line-strong);
}

.skill-detail,
.source pre,
.source p {
  max-width: 720px;
  margin: 0 auto;
}

.source pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  font:
    14px/1.9 'Cascadia Mono',
    Consolas,
    'Microsoft YaHei',
    monospace;
}

.source p {
  color: var(--danger-text);
  margin-bottom: 16px;
}

@media (width < 850px) {
  .reader-header {
    gap: 6px;
    padding: 10px 12px;
  }

  .copy {
    min-width: 0;
  }

  .copy span,
  .back span {
    display: none;
  }

  .back {
    margin-left: 0;
  }
}

@media (width < 660px) {
  .skill-reader[open] {
    width: 96vw;
    height: 94dvh;
    max-width: 96vw;
    max-height: 94dvh;
  }

  .reader-header {
    gap: 4px;
    padding: 8px;
    font-size: 12px;
  }

  .path,
  .primary span {
    display: none;
  }

  .segmented {
    margin-right: auto;
  }

  .segmented button {
    padding-inline: 6px;
  }

  .primary {
    padding-inline: 7px;
  }

  .reader-scroll {
    padding: 22px 14px 34px;
    scrollbar-gutter: auto;
  }
}
</style>
