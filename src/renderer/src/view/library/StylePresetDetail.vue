<template>
  <article class="view--style-preset-detail style-preset">
    <small class="tip-text">NovelAI V5 提示词预设</small>
    <h2 class="section-title">{{ stylePreset.name }}</h2>
    <button
      class="control-btn"
      type="button"
      @click="copy(styleTemplate, '完整模板')"
    >
      <Copy :size="14" />复制完整模板
    </button>
    <p
      v-if="notice"
      class="desc-text"
      role="status"
    >
      {{ notice }}
    </p>
    <section
      v-for="part in parts"
      :key="part.label"
      class="content-section"
    >
      <header class="section-heading-row">
        <h3 class="subsection-title">[{{ part.label }}]</h3>
        <button
          class="control-btn"
          type="button"
          @click="copy(part.text, part.name)"
        >
          复制{{ part.name }}
        </button>
      </header>
      <pre class="code-block">{{ part.text }}</pre>
    </section>
  </article>
</template>

<script lang="ts" setup>
/** 展示画风提示词的完整模板和使用说明，提供复制入口。 */
import { ref } from 'vue'
import { Copy } from 'lucide-vue-next'

import { stylePreset, styleTemplate } from '@/shared/library/technique-reference'

const parts = [
  { label: 'Prompt', name: '正向提示词', text: stylePreset.prompt },
  { label: 'Undesired Content', name: '负向提示词', text: stylePreset.undesiredContent },
]
const notice = ref('')
const copy = async (text: string, name: string) => {
  try {
    await navigator.clipboard.writeText(text)
    notice.value = '已复制' + name
  } catch {
    notice.value = '未能访问剪贴板，请选中下方文字后复制。'
  }
}
</script>

<style lang="less" scoped>
:where(.view--style-preset-detail) {
  &.style-preset {
    max-width: 740px;
    padding: 16px 0;
  }

  .tip-text,
  .desc-text {
    color: var(--text-muted);
  }

  .section-title {
    margin: 6px 0 12px;
    font-size: 19px;
  }

  .subsection-title {
    margin: 0;
    font-size: 13px;
  }

  .section-heading-row,
  .control-btn {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .section-heading-row {
    flex-wrap: wrap;
    justify-content: space-between;
  }

  .content-section {
    margin-top: 16px;
  }

  .code-block {
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }
}
</style>
