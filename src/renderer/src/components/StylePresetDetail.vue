<script setup lang="ts">
import { ref } from 'vue'
import { Copy } from 'lucide-vue-next'
import { stylePreset, styleTemplate } from '../../../shared/technique-reference'
const parts = [
  { label: 'Prompt', name: '正向提示词', text: stylePreset.prompt },
  { label: 'Undesired Content', name: '负向提示词', text: stylePreset.undesiredContent },
]
const notice = ref('')
async function copy(text: string, name: string) {
  try {
    await navigator.clipboard.writeText(text)
    notice.value = '已复制' + name
  } catch {
    notice.value = '未能访问剪贴板，请选中下方文字后复制。'
  }
}
</script>
<template>
  <article class="style-preset">
    <small>NovelAI V5 提示词预设</small>
    <h2>{{ stylePreset.name }}</h2>
    <button
      type="button"
      @click="copy(styleTemplate, '完整模板')"
    >
      <Copy :size="14" />复制完整模板
    </button>
    <p
      v-if="notice"
      role="status"
    >
      {{ notice }}
    </p>
    <section
      v-for="part in parts"
      :key="part.label"
    >
      <header>
        <h3>[{{ part.label }}]</h3>
        <button
          type="button"
          @click="copy(part.text, part.name)"
        >
          复制{{ part.name }}
        </button>
      </header>
      <pre>{{ part.text }}</pre>
    </section>
  </article>
</template>
<style scoped lang="less">
.style-preset {
  max-width: 740px;
  padding: 16px 0;
}

small,
p {
  color: var(--text-muted);
}

h2 {
  margin: 6px 0 12px;
  font-size: 19px;
}

h3 {
  margin: 0;
  font-size: 13px;
}

header,
button {
  display: flex;
  align-items: center;
  gap: 6px;
}

header {
  justify-content: space-between;
  flex-wrap: wrap;
}

section {
  margin-top: 16px;
}

pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  padding: 10px;
  line-height: 1.6;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 6px;
}
</style>
