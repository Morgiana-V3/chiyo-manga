<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronUp, Send, StopCircle, Eye, MapPin } from 'lucide-vue-next'
import type { PageAnnotation } from '../../../shared/annotations'
import {
  cancelAnnotationJobs,
  enqueueAnnotations,
  page,
  reviewingAnnotationId,
  selectAnnotation,
  selectedAnnotationId,
} from '../editor'

const expanded = ref(true)
const annotations = computed(() => page.value?.annotations ?? [])

const readyToSend = computed(() =>
  annotations.value.filter(
    (item) =>
      item.panelId && item.prompt.trim() && (item.status === 'draft' || item.status === 'failed'),
  ),
)

const activeJobs = computed(() =>
  annotations.value.filter((item) => item.status === 'queued' || item.status === 'running'),
)

const waitingReview = computed(() => annotations.value.filter((item) => item.status === 'ready'))

function panelName(panelId: string | null): string {
  if (!panelId) {
    return '未绑格'
  }
  return page.value?.layers.find((layer) => layer.id === panelId)?.name ?? '画格'
}

function statusLabel(status: PageAnnotation['status']): string {
  return {
    draft: '待提交',
    queued: '排队中',
    running: '生成中…',
    ready: '待审稿',
    adopted: '已采用',
    failed: '失败',
  }[status]
}

async function sendAllPending(): Promise<void> {
  if (!readyToSend.value.length) {
    return
  }
  await enqueueAnnotations(readyToSend.value.map((item) => item.id))
}

async function cancelPageJobs(): Promise<void> {
  for (const job of activeJobs.value) {
    await cancelAnnotationJobs(job.id)
  }
}

function openItem(annotation: PageAnnotation): void {
  selectAnnotation(annotation.id)
  if (annotation.status === 'ready' && annotation.candidateAssetIds.length) {
    reviewingAnnotationId.value = annotation.id
  }
}
</script>

<template>
  <section
    v-if="page"
    class="queue-bar"
    :class="{ collapsed: !expanded }"
    aria-label="批注与 GPT 任务队列"
  >
    <div class="queue-header">
      <button
        type="button"
        class="toggle-btn"
        @click="expanded = !expanded"
      >
        <component
          :is="expanded ? ChevronDown : ChevronUp"
          :size="14"
        />
        <MapPin :size="13" />
        <strong>本页修图批注 ({{ annotations.length }})</strong>
        <span
          v-if="activeJobs.length"
          class="badge badge-running"
        >
          执行中 {{ activeJobs.length }}
        </span>
        <span
          v-if="waitingReview.length"
          class="badge badge-ready"
        >
          待审 {{ waitingReview.length }}
        </span>
      </button>

      <div class="queue-actions">
        <button
          v-if="activeJobs.length"
          type="button"
          class="compact-btn"
          @click="cancelPageJobs"
        >
          <StopCircle :size="13" />取消本页任务
        </button>
        <button
          type="button"
          class="primary compact-btn"
          :disabled="!readyToSend.length"
          @click="sendAllPending"
        >
          <Send :size="13" />统一推送待修批注 ({{ readyToSend.length }})
        </button>
      </div>
    </div>

    <div
      v-if="expanded"
      class="queue-body"
    >
      <p
        v-if="!annotations.length"
        class="queue-empty"
      >
        在画布任意位置 <strong>右键 → 添加修图批注</strong>（或按快捷键
        <strong>A</strong> 点击画面），即可指定修改点、提示词和参考素材并统一推送给 GPT。
      </p>
      <div
        v-else
        class="queue-list"
      >
        <div
          v-for="item in annotations"
          :key="item.id"
          class="queue-row"
          :class="{ active: item.id === selectedAnnotationId }"
          @click="selectAnnotation(item.id)"
        >
          <span class="pin-badge">#{{ item.index }}</span>
          <span class="panel-tag">{{ panelName(item.panelId) }}</span>
          <span class="mode-tag">{{ item.mode === 'local' ? '局部' : '整格' }}</span>
          <span class="prompt-preview">{{ item.prompt || '（未填写修改提示词）' }}</span>
          <span class="ref-count">参考 {{ item.references.length }}</span>
          <span
            class="row-status"
            :class="`status-${item.status}`"
          >
            {{ statusLabel(item.status) }}
          </span>
          <button
            v-if="item.candidateAssetIds.length"
            type="button"
            class="compact-btn"
            @click.stop="openItem(item)"
          >
            <Eye :size="12" />审稿
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped lang="less">
.queue-bar {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  background: #232429;
  border-top: 1px solid var(--line);
}

.queue-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
}

.toggle-btn {
  gap: 6px;
  min-height: 26px;
  padding: 2px 6px;
  background: transparent;
  border-color: transparent;
}

.queue-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.compact-btn {
  min-height: 24px;
  padding: 2px 9px;
  font-size: 11px;
}

.badge {
  padding: 1px 6px;
  font-size: 10px;
  border-radius: 10px;
}

.badge-running {
  background: #223b52;
  color: #8cc9f8;
}

.badge-ready {
  background: #1f4434;
  color: #7ee3af;
}

.queue-body {
  max-height: 152px;
  overflow-y: auto;
  border-top: 1px solid #2e3038;
}

.queue-empty {
  padding: 12px 16px;
  color: var(--text-muted);
  font-size: 11px;
}

.queue-list {
  display: flex;
  flex-direction: column;
}

.queue-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid #2a2c33;
  cursor: pointer;

  &:hover {
    background: #2c2d34;
  }

  &.active {
    background: #372d34;
  }
}

.pin-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 1px 5px;
  font-size: 10px;
  font-weight: 700;
  color: #191a1e;
  background: var(--accent);
  border-radius: 10px;
}

.panel-tag,
.mode-tag,
.ref-count {
  font-size: 11px;
  color: var(--text-muted);
  white-space: nowrap;
}

.mode-tag {
  padding: 1px 5px;
  background: #2f3138;
  border-radius: 4px;
}

.prompt-preview {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-status {
  font-size: 10px;
  white-space: nowrap;
}

.status-running,
.status-queued {
  color: #8cc9f8;
}

.status-ready {
  color: #7ee3af;
}

.status-adopted {
  color: #a5e0b9;
}

.status-failed {
  color: #f3a1a5;
}
</style>
