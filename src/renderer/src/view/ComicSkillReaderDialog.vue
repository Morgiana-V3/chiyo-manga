<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="view--comic-skill-reader-dialog skill-reader dialog-panel"
      :aria-label="item.name"
      @cancel.prevent="close()"
      @keydown.stop
    >
      <header class="reader-header section-heading-row">
        <button
          v-if="trail.length"
          type="button"
          class="quiet back control-btn"
          aria-label="返回上篇"
          @click="back"
        >
          <ArrowLeft :size="16" />
          <span class="item-text">返回上篇</span>
        </button>
        <div class="path">
          <BookOpen
            v-if="!trail.length"
            :size="17"
          />
          <span class="item-text">{{ item.category }}</span>
          <ChevronRight :size="13" />
          <span class="item-text">{{ item.topic }}</span>
        </div>
        <div
          class="segmented"
          role="group"
          aria-label="阅读方式"
        >
          <button
            class="control-btn"
            type="button"
            :aria-pressed="!isRaw"
            @click="switchMode({ isShowSource: false })"
          >
            阅读
          </button>
          <button
            class="control-btn"
            type="button"
            :aria-pressed="isRaw"
            @click="switchMode({ isShowSource: true })"
          >
            MD 原文
          </button>
        </div>
        <button
          class="quiet copy control-btn"
          type="button"
          aria-label="复制 Markdown"
          @click="copy"
        >
          <component
            :is="copyStatus === 'copied' ? Check : Copy"
            :size="15"
          />
          <span
            class="item-text"
            role="status"
            >{{ copyStatus === 'copied' ? '已复制' : '复制 Markdown' }}</span
          >
        </button>
        <button
          type="button"
          class="primary control-btn"
          aria-label="引用到 AI"
          draggable="true"
          @dragstart="drag($event, item.id)"
          @click="quote(item.id)"
        >
          <MessageSquarePlus :size="15" />
          <span class="item-text">引用到 AI</span>
        </button>
        <button
          type="button"
          class="quiet close control-btn"
          aria-label="关闭阅读弹窗"
          @click="close()"
        >
          <X :size="18" />
        </button>
      </header>
      <div
        v-show="!isRaw"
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
        v-show="isRaw"
        :key="item.id"
        ref="source"
        role="region"
        aria-label="Markdown 原文"
        class="reader-scroll source"
        tabindex="0"
      >
        <p
          v-if="copyStatus === 'error'"
          class="desc-text"
          role="status"
        >
          剪贴板不可用，请选中原文复制。
        </p>
        <pre class="code-block">{{ markdown }}</pre>
      </div>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 在资料阅读面板中切换技能、技法和制作流程，管理阅读位置与关联跳转。 */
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

import { skillMarkdown, type ComicSkill } from '@/shared/comic-skills'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import type { WorkflowArticle } from '@/renderer/src/service/workflow-article'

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
const isRaw = ref(false)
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

const read = async (entry: Article, top = 0, returnTo?: string) => {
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

const follow = (entry: ComicSkill) => {
  trail.push({ item: item.value, top: reader.value?.scrollTop ?? 0 })
  void read(entry)
}

const back = () => {
  const previous = trail.pop()
  if (previous) {
    isRaw.value = false
    void read(previous.item, previous.top, item.value.id)
  }
}

const switchMode = async ({ isShowSource }: { isShowSource: boolean }) => {
  isRaw.value = isShowSource
  await nextTick()
  const view = isShowSource ? source.value : reader.value
  view?.focus({ preventScroll: true })
}

const copy = async () => {
  const entry = item.value
  try {
    await navigator.clipboard.writeText(markdown.value)
    if (entry === item.value) {
      copyStatus.value = 'copied'
    }
  } catch {
    if (entry === item.value) {
      copyStatus.value = 'error'
      await switchMode({ isShowSource: true })
    }
  }
}

const quote = (id: string) => {
  close(() => {
    emit('close')
    emit('quote', id)
  })
}

const drag = (event: DragEvent, id: string) => {
  emit('drag', event, id)
  // 等浏览器截取拖动图像后再释放绘图画布。
  requestAnimationFrame(() => {
    if (event.defaultPrevented || !dialog.value?.open) {
      return
    }
    dialog.value.close()
    emit('close')
  })
}
</script>

<style lang="less" scoped>
:where(.view--comic-skill-reader-dialog) {
  &.skill-reader[open] {
    display: flex;
    flex-direction: column;
    width: min(920px, 94vw);
    height: min(960px, 90dvh);
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text);
  }

  .reader-header {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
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

  .path .item-text:last-child {
    color: var(--text);
  }

  .quiet {
    padding-inline: 8px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .quiet:hover {
    background: var(--control-hover);
    color: var(--text);
  }

  .copy {
    min-width: 128px;
  }

  @media (width >= 850px) {
    .reader-header:has(.back) {
      padding-left: 16px;
    }
  }

  .close {
    width: 32px;
    height: 32px;
    padding: 0;
  }

  .reader-scroll {
    flex: 1;
    min-height: 0;
    padding: 34px 5% 52px;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable both-edges;
  }

  .reader-scroll:focus-visible {
    box-shadow: inset 0 2px var(--line-strong);
    outline: none;
  }

  .skill-detail,
  .source .code-block,
  .source .desc-text {
    max-width: 720px;
    margin: 0 auto;
  }

  .source .code-block {
    font:
      14px/1.9 'Cascadia Mono',
      Consolas,
      'Microsoft YaHei',
      monospace;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .source .desc-text {
    margin-bottom: 16px;
    color: var(--danger-text);
  }

  @media (width < 850px) {
    .reader-header {
      gap: 6px;
      padding: 10px 12px;
    }

    .copy {
      min-width: 0;
    }

    .copy .item-text,
    .back .item-text {
      display: none;
    }
  }

  @media (width < 660px) {
    &.skill-reader[open] {
      width: 96vw;
      max-width: 96vw;
      height: 94dvh;
      max-height: 94dvh;
    }

    .reader-header {
      gap: 4px;
      padding: 8px;
      font-size: 12px;
    }

    .path,
    .primary .item-text {
      display: none;
    }

    .segmented {
      margin-right: auto;
    }

    .segmented .control-btn {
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
}
</style>
