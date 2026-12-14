<script setup lang="ts">
import { ref } from 'vue'
import { emptyBalloonTypes, type EmptyBalloon } from '../../../shared/empty-balloon'
import { balloonExamples } from '../board/balloon-examples'

const kind = ref<EmptyBalloon['kind']>('shout')
</script>
<template>
  <details>
    <summary>V5 留白气泡 · 12 种用法</summary>
    <p>对照成稿看语气和排字。生成画稿时，在 V5 选择「留白气泡」，可以先留出嵌字的位置。</p>
    <div
      class="choices"
      role="group"
      aria-label="选择气泡用法"
    >
      <button
        v-for="([name], id) in emptyBalloonTypes"
        :key="id"
        type="button"
        :aria-pressed="id === kind"
        @click="kind = id"
      >
        {{ name }}
      </button>
    </div>
    <img
      :key="kind"
      :src="'./reference/' + balloonExamples[kind].file"
      :alt="balloonExamples[kind].caption"
      loading="lazy"
      draggable="false"
    />
    <p aria-live="polite">{{ balloonExamples[kind].tip }}</p>
    <details>
      <summary>查看「{{ emptyBalloonTypes[kind][0] }}」的形状描述</summary>
      <code>{{ emptyBalloonTypes[kind][1] }}</code>
    </details>
    <small>画稿已有气泡时选「只排字」。需要调整轮廓和尾巴时，在漫画页添加可编辑的气泡。</small>
  </details>
</template>
<style scoped lang="less">
details {
  padding-top: 12px;
  margin-top: 16px;
  border-top: 1px solid var(--line);
}

summary {
  cursor: pointer;
  font-weight: 600;
}

.choices {
  display: flex;
  flex-wrap: wrap;
  margin: 10px 0;
  gap: 5px;
}

.choices button {
  font-size: 12px;
}

.choices button[aria-pressed='true'] {
  background: var(--surface-raised);
  border-color: var(--text-muted);
}

img {
  display: block;
  width: 100%;
  max-height: 320px;
  object-fit: contain;
}

code,
small {
  display: block;
  margin-top: 8px;
  color: var(--text-muted);
  font-size: 12px;
  user-select: text;
}

code {
  overflow-wrap: anywhere;
}
</style>
