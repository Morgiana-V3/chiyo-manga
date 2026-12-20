<template>
  <Transition name="queue-bar">
    <aside
      v-if="entries.length"
      ref="anchor"
      class="view--annotation-queue-bar queue-anchor"
      aria-label="全工程修图任务"
    >
      <div class="queue-pill">
        <button
          ref="toggle"
          class="control-btn"
          :aria-expanded="isExpanded"
          @click="isExpanded = !isExpanded"
        >
          <ChevronUp
            class="queue-chevron"
            :size="14"
          />
          <span
            class="item-text"
            :title="summary"
            >{{ summary }}</span
          >
        </button>
        <button
          v-if="pending.length"
          class="control-btn"
          aria-label="推送当前构图待提交批注"
          data-tooltip="推送当前构图待提交批注"
          @click="send"
        >
          <Send :size="14" />
        </button>
      </div>
      <Transition name="dialog-popup">
        <div
          v-if="isExpanded"
          class="queue-panel"
        >
          <header
            v-if="failed.length || hasActiveJobs"
            class="queue-actions section-heading-row"
          >
            <button
              v-if="failed.length"
              class="control-btn"
              :disabled="isRetrying"
              @click="retryFailed"
            >
              重试失败
            </button>
            <button
              v-if="hasActiveJobs"
              class="control-btn"
              :disabled="isRetrying"
              @click="annotationService.cancelAllAnnotationJobs"
            >
              全部取消
            </button>
          </header>
          <div
            v-for="{ page, a } in entries"
            :key="page.id + a.id"
            class="queue-row"
          >
            <button
              class="location control-btn"
              :data-tooltip="a.prompt || '定位批注'"
              @click="locate(page.id, a)"
            >
              <strong class="emphasis-text"
                >{{ 'name' in page ? page.name : page.title || '图片卡' }} · #{{ a.index }}</strong
              ><small class="tip-text">{{ a.prompt || '待填写提示词' }}</small>
              <small
                v-if="a.status === 'failed' && a.errorMessage"
                class="queue-error tip-text"
                :title="a.errorMessage"
                >{{ a.errorMessage }}</small
              >
            </button>
            <span class="queue-status item-text"
              ><i
                v-if="a.status === 'running'"
                class="vfive-busy-dot"
                aria-hidden="true"
              />{{ status[a.status] }}</span
            >
            <template v-if="canEdit(a)">
              <button
                type="button"
                class="icon-button control-btn"
                :aria-label="'编辑批注 #' + a.index"
                data-tooltip="编辑批注"
                :disabled="state?.busy"
                @click="edit(page.id, a.id)"
              >
                <Pencil :size="14" />
              </button>
              <button
                type="button"
                class="icon-button remove control-btn"
                :aria-label="'删除批注 #' + a.index"
                data-tooltip="删除批注"
                :disabled="state?.busy"
                @click="remove(page.id, a)"
              >
                <Trash2 :size="14" />
              </button>
            </template>
            <button
              v-if="a.candidateAssetIds.length"
              class="control-btn"
              @click="editorReview.reviewAnnotation(a.id, page.id)"
            >
              审稿
            </button>
            <button
              v-if="a.status === 'failed' || (a.cardSource && a.status === 'draft')"
              class="control-btn"
              :disabled="isRetrying || !canSubmit(a)"
              @click="annotationService.enqueueAnnotations([a.id], page.id)"
            >
              {{ a.status === 'draft' ? '推送' : '重试' }}
            </button>
            <button
              v-if="a.status === 'running' || a.status === 'queued'"
              class="control-btn"
              @click="annotationService.cancelAnnotationJobs(a.id, page.id)"
            >
              取消
            </button>
          </div>
        </div>
      </Transition>
    </aside>
  </Transition>
</template>

<script lang="ts" setup>
/** 汇总待处理的批注与执行进度，为作者提供排队、取消及查看结果的入口。 */
import { computed, ref, watch, nextTick } from 'vue'
import { ChevronUp, Send, Pencil, Trash2 } from 'lucide-vue-next'

import { annotationOwners } from '@/shared/board/element'
import type { PageAnnotation } from '@/shared/model'
import { composition } from '@/renderer/src/store/composition-context'
import {
  editorReview,
  editorFeedback,
  confirmation,
  state,
  commandService,
  annotationService,
} from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'

const isExpanded = ref(false)
const anchor = ref<HTMLElement>()
const toggle = ref<HTMLButtonElement>()
const collapse = () => {
  isExpanded.value = false
  toggle.value?.focus({ preventScroll: true })
}
const canEdit = (a: PageAnnotation) => {
  return a.status === 'draft' && !!a.cardSource && !a.candidateAssetIds.length && !a.adoptedAssetId
}
const edit = (cardId: string, draftId: string) => {
  collapse()
  editorReview.openAnnotation({ cardId, draftId })
}
const remove = (cardId: string, a: PageAnnotation) => {
  if (!canEdit(a) || confirmation.value) return
  const revision = state.value?.project.revision
  editorFeedback.requestConfirmation({
    title: '删除待提交批注？',
    message: '将移除批注 #' + a.index + ' 和它的选区，保留原图。可以撤销这项操作。',
    action: '删除批注',
    confirm: async () => {
      const operationResult = await commandService.execute(
        { type: 'board.annotation.remove-draft', cardId, annotationId: a.id },
        revision,
      )
      if (operationResult.success) {
        editorFeedback.notifyUndo('已删除待提交批注')
      }
      await nextTick()
      toggle.value?.focus({ preventScroll: true })
    },
  })
}
watch(isExpanded, (open, _, clean) => {
  if (!open) return
  const outside = (event: PointerEvent) => {
    if (!anchor.value?.contains(event.target as Node) && !document.querySelector('dialog[open]')) {
      isExpanded.value = false
    }
  }
  const esc = (event: KeyboardEvent) => {
    if (
      event.key !== 'Escape' ||
      event.defaultPrevented ||
      event.isComposing ||
      document.querySelector(
        'dialog[open], [role="menu"], [popover]:popover-open:not(.app-tooltip)',
      )
    )
      return
    event.preventDefault()
    event.stopImmediatePropagation()
    collapse()
  }
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', esc, true)
  clean(() => {
    window.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('keydown', esc, true)
  })
})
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
watch(
  () => entries.value.length,
  (n) => {
    if (!n) {
      isExpanded.value = false
    }
  },
)
const pending = computed(() =>
  entries.value.filter(
    ({ page, a }) =>
      page.id === composition.pageId && a.status === 'draft' && a.panelId && a.prompt.trim(),
  ),
)
const isRetrying = ref(false)
const canSubmit = (annotation: PageAnnotation) => {
  return !!(annotation.panelId || annotation.cardSource) && !!annotation.prompt.trim()
}
const failed = computed(() =>
  entries.value.filter(({ a }) => a.status === 'failed' && canSubmit(a)),
)
const hasActiveJobs = computed(() =>
  entries.value.some(({ a }) => a.status === 'queued' || a.status === 'running'),
)
const retryFailed = async () => {
  if (isRetrying.value) {
    return
  }
  const groups = new Map<string, string[]>()
  for (const { page, a } of failed.value) {
    const ids = groups.get(page.id) ?? []
    ids.push(a.id)
    groups.set(page.id, ids)
  }
  isRetrying.value = true
  try {
    await annotationService.enqueueAnnotationGroups(groups)
  } finally {
    isRetrying.value = false
  }
}

const locate = (ownerId: string, annotation: PageAnnotation) => {
  if (annotation.cardSource) {
    workspaceService.locateAnnotationCard(ownerId)
  } else {
    void workspaceService.locateComposition({ pageId: ownerId, annotationId: annotation.id })
  }
}

const summary = computed(() => {
  const counts = new Map<string, number>()
  for (const { a } of entries.value) {
    const label = a.status === 'queued' || a.status === 'running' ? '修图' : status[a.status]
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts].map(([label, count]) => label + ' ' + count).join(' · ')
})
const send = () => {
  if (pending.value.length) {
    void annotationService.enqueueAnnotations(
      pending.value.map(({ a }) => a.id),
      pending.value[0].page.id,
    )
  }
}
</script>

<style lang="less" scoped>
:where(.view--annotation-queue-bar) {
  &.queue-anchor {
    position: absolute;
    z-index: 15;
    bottom: 58px;
    left: 64px;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    pointer-events: none;
  }

  .queue-pill,
  .queue-panel {
    border: 1px solid var(--line);
    background: var(--surface);
    box-shadow: 0 4px 16px #0003;
    pointer-events: auto;
  }

  .queue-pill {
    display: flex;
    max-width: calc(100% - 10px);
    padding: 2px 5px;
    border-radius: 20px;
  }

  .queue-pill .control-btn,
  .location {
    border-color: transparent;
    background: transparent;
  }

  .queue-pill .control-btn,
  .queue-pill .item-text {
    min-width: 0;
  }

  .queue-pill .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .queue-panel {
    position: absolute;
    bottom: calc(100% + 8px);
    container-type: inline-size;
    width: min(448px, calc(100% - 8px));
    max-height: 36vh;
    padding: 6px;
    overflow: auto;
    overscroll-behavior: contain;
    border-radius: 8px;
  }

  .queue-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .queue-row .remove:hover:enabled {
    background: var(--danger-surface);
    color: var(--danger);
  }

  @container (width < 330px) {
    .queue-row {
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 4px;
      padding-bottom: 6px;
    }

    .queue-row .location {
      flex: 1 0 100%;
    }

    .queue-status {
      margin-right: auto;
    }
  }

  .queue-row + .queue-row {
    border-top: 1px solid var(--line);
  }

  .location {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    flex: 1;
    min-width: 0;
    text-align: left;
  }

  .location .emphasis-text,
  .location .tip-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .queue-row .item-text,
  .location .tip-text {
    color: var(--text-muted);
  }

  .location .queue-error {
    color: #f1bbc6;
  }

  .queue-actions,
  .queue-status {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .queue-actions {
    justify-content: flex-end;
    padding-bottom: 4px;
    border-bottom: 1px solid var(--line);
  }

  .queue-chevron {
    transition: transform var(--motion-fast) var(--ease-out);
  }

  [aria-expanded='true'] .queue-chevron {
    transform: rotate(180deg);
  }

  .queue-bar-enter-active {
    transition:
      opacity var(--motion-panel) var(--ease-out),
      transform var(--motion-panel) var(--ease-out);
  }

  .queue-bar-leave-active {
    transition:
      opacity var(--motion-exit) var(--ease-in),
      transform var(--motion-exit) var(--ease-in);
  }

  .queue-bar-enter-from,
  .queue-bar-leave-to {
    opacity: 0;
    transform: translateY(4px);
  }
}
</style>
