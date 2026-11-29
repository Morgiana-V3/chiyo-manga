<script setup lang="ts">
import { annotationOwners } from '../../../shared/board'
import { computed, ref } from 'vue'
import { ChevronUp, Send } from 'lucide-vue-next'
import { composition } from '../board/composition-context'
import { cancelAnnotationJobs, enqueueAnnotations, reviewAnnotation, state } from '../editor'
import { locateComposition } from '../session'

const expanded = ref(false)
const status = {
  draft: '待提交',
  queued: '排队中',
  running: '修图中',
  ready: '待审',
  failed: '失败',
  adopted: '已采用',
}
const entries = computed(
  () =>
    (state.value ? annotationOwners(state.value.project) : []).flatMap((page) =>
      (page.annotations ?? [])
        .filter(
          (a) =>
            a.status !== 'adopted' &&
            (a.status !== 'draft' || !!a.cardSource || page.id === composition.pageId),
        )
        .map((a) => ({ page, a })),
    ) ?? [],
)
const pending = computed(() =>
  entries.value.filter(
    ({ page, a }) =>
      page.id === composition.pageId && a.status === 'draft' && a.panelId && a.prompt.trim(),
  ),
)
const summary = computed(() => {
  const counts = new Map<string, number>()
  for (const { a } of entries.value) {
    const label = a.status === 'queued' || a.status === 'running' ? '修图' : status[a.status]
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts].map(([label, count]) => label + ' ' + count).join(' · ')
})
function send() {
  if (pending.value.length)
    void enqueueAnnotations(
      pending.value.map(({ a }) => a.id),
      pending.value[0].page.id,
    )
}
</script>
<template>
  <aside
    v-if="entries.length"
    class="queue-anchor"
    aria-label="全工程修图任务"
  >
    <div class="queue-pill">
      <button
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <ChevronUp :size="14" /> {{ summary }}
      </button>
      <button
        v-if="pending.length"
        aria-label="推送当前构图待提交批注"
        data-tooltip="推送当前构图待提交批注"
        @click="send"
      >
        <Send :size="14" />
      </button>
    </div>
    <Transition name="dialog-popup">
      <div
        v-if="expanded"
        class="queue-panel"
      >
        <div
          v-for="{ page, a } in entries"
          :key="page.id + a.id"
          class="queue-row"
        >
          <button
            class="location"
            :disabled="!!a.cardSource"
            @click="locateComposition(page.id, a.id)"
          >
            <strong
              >{{ 'name' in page ? page.name : page.title || '图片卡' }} · #{{ a.index }}</strong
            ><small>{{ a.prompt || '待填写提示词' }}</small>
          </button>
          <span :title="a.errorMessage">{{ status[a.status] }}</span>
          <button
            v-if="a.candidateAssetIds.length"
            @click="reviewAnnotation(a.id, page.id)"
          >
            审稿
          </button>
          <button
            v-if="a.status === 'failed' || (a.cardSource && a.status === 'draft')"
            :disabled="(!a.panelId && !a.cardSource) || !a.prompt.trim()"
            @click="enqueueAnnotations([a.id], page.id)"
          >
            {{ a.status === 'draft' ? '推送' : '重试' }}
          </button>
          <button
            v-if="a.status === 'running' || a.status === 'queued'"
            @click="cancelAnnotationJobs(a.id, page.id)"
          >
            取消
          </button>
        </div>
      </div>
    </Transition>
  </aside>
</template>
<style scoped lang="less">
.queue-anchor {
  position: absolute;
  z-index: 15;
  bottom: 58px;
  left: 64px;
  display: grid;
  justify-items: center;
  pointer-events: none;
}

.queue-pill,
.queue-panel {
  pointer-events: auto;
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: 0 4px 16px #0003;
}

.queue-pill {
  display: flex;
  border-radius: 20px;
  padding: 2px 5px;
}

.queue-pill button,
.location {
  background: transparent;
  border-color: transparent;
}

.queue-panel {
  position: absolute;
  bottom: calc(100% + 8px);
  width: min(420px, 75vw);
  max-height: 36vh;
  overflow: auto;
  padding: 6px;
  border-radius: 8px;
}

.queue-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.queue-row + .queue-row {
  border-top: 1px solid var(--line);
}

.location {
  min-width: 0;
  flex: 1;
  display: grid;
  justify-content: start;
  text-align: left;
}

.location small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-row span,
.location small {
  color: var(--text-muted);
}
</style>
