<template>
  <details class="view--balloon-study disclosure">
    <summary class="disclosure-title">V5 留白气泡 · 12 种用法</summary>
    <p class="desc-text">
      对照成稿看语气和排字。生成画稿时，在 V5 选择「留白气泡」，可以先留出嵌字的位置。
    </p>
    <div
      class="choices"
      role="group"
      aria-label="选择气泡用法"
    >
      <button
        v-for="([name], id) in emptyBalloonTypes"
        :key="id"
        class="control-btn"
        type="button"
        :aria-pressed="id === kind"
        @click="kind = id"
      >
        {{ name }}
      </button>
    </div>
    <img
      :key="kind"
      class="media-img"
      :width="referenceSize(balloonExamples[kind].file)?.width"
      :height="referenceSize(balloonExamples[kind].file)?.height"
      :src="'./reference/' + balloonExamples[kind].file"
      :alt="balloonExamples[kind].caption"
      loading="lazy"
      draggable="false"
    />
    <p
      class="desc-text"
      aria-live="polite"
    >
      {{ balloonExamples[kind].tip }}
    </p>
    <details class="disclosure">
      <summary class="disclosure-title">查看「{{ emptyBalloonTypes[kind][0] }}」的形状描述</summary>
      <code class="code-text">{{ emptyBalloonTypes[kind][1] }}</code>
    </details>
    <small class="tip-text"
      >画稿已有气泡时选「只排字」。需要调整轮廓和尾巴时，在漫画页添加可编辑的气泡。</small
    >
  </details>
</template>

<script lang="ts" setup>
/** 对照资料库示例讲解气泡形态、排字和说话人指向。 */
import { ref } from 'vue'

import { referenceSize } from '@/renderer/src/service/reference-size'
import { emptyBalloonTypes, type EmptyBalloon } from '@/shared/empty-balloon'
import { balloonExamples } from '@/renderer/src/service/balloon-examples'

const kind = ref<EmptyBalloon['kind']>('shout')
</script>

<style lang="less" scoped>
:where(.view--balloon-study) {
  &.disclosure,
  .disclosure {
    padding-top: 12px;
    margin-top: 16px;
    border-top: 1px solid var(--line);
  }

  .disclosure-title {
    font-weight: 600;
    cursor: pointer;
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin: 10px 0;
  }

  .choices .control-btn {
    font-size: 12px;
  }

  .choices .control-btn[aria-pressed='true'] {
    border-color: var(--text-muted);
    background: var(--surface-raised);
  }

  .media-img {
    display: block;
    width: 100%;
    max-height: 320px;
    object-fit: contain;
  }

  .code-text,
  .tip-text {
    display: block;
    margin-top: 8px;
    font-size: 12px;
    color: var(--text-muted);
    user-select: text;
  }

  .code-text {
    overflow-wrap: anywhere;
  }
}
</style>
