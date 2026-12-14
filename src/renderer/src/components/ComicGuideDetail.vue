<script setup lang="ts">
import type { ComicGuide } from '../../../shared/comic-guides'
import BalloonStudy from './BalloonStudy.vue'
import GuideComparison from './GuideComparison.vue'

defineProps<{ guide: ComicGuide }>()
</script>
<template>
  <article class="guide">
    <small>制作指南 · {{ guide.group }}</small>
    <h2>{{ guide.name }}</h2>
    <p>{{ guide.symptom }}</p>
    <GuideComparison :guide="guide" />
    <h3>可以这样改</h3>
    <ol>
      <li
        v-for="step in guide.steps"
        :key="step"
      >
        {{ step }}
      </li>
    </ol>
    <div class="check">
      <h3>改完再读一遍</h3>
      <p>{{ guide.check }}</p>
    </div>
    <h3>什么时候可以例外</h3>
    <p>{{ guide.exception }}</p>
    <BalloonStudy v-if="guide.id === 'guide-voice' || guide.id === 'guide-ink'" />
    <details>
      <summary>引用给 AI 会检查什么</summary>
      <p>{{ guide.review }}</p>
      <small>发送消息时附上本条指南及两张对照图。要检查具体画格，请同时引用自己的漫画页。</small>
    </details>
  </article>
</template>
<style scoped lang="less">
.guide {
  margin: 22px auto;
  max-width: 980px;
  line-height: 1.75;
  font-size: 13px;
  container-type: inline-size;
  overflow-wrap: anywhere;
}

h2 {
  font-size: clamp(16px, 3cqi, 22px);
  line-height: 1.45;
  margin: 3px 0 6px;
}

h3 {
  margin: 18px 0 5px;
  font-size: 14px;
}

small {
  color: var(--text-muted);
  font-size: 11px;
}

p {
  margin: 4px 0;
}

ol {
  padding-left: 20px;
  margin-top: 4px;
}

li + li {
  margin-top: 5px;
}

.check {
  padding: 12px 15px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}

.check h3 {
  margin-top: 0;
}

details {
  border-top: 1px solid var(--line);
  padding-top: 12px;
  margin-top: 18px;
}

summary {
  cursor: pointer;
  font-weight: 600;
}
</style>
