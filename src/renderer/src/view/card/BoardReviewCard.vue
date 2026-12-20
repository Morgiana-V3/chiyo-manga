<template>
  <div
    class="view--board-review-card review-sheet"
    :style="{
      width: reviewSize.width - 2 + 'px',
      height: reviewSize.height - 2 + 'px',
      transform: 'scale(' + zoom + ')',
    }"
  >
    <header class="section-heading-row">
      <button
        type="button"
        class="link-target control-btn"
        :title="targetTitle"
        :aria-label="'关联验收构图 · ' + targetTitle"
        :disabled="disabled || !choices?.all.length"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="choose"
      >
        <PanelsTopLeft :size="15" /><span class="item-text">{{ targetTitle }}</span
        ><ChevronDown :size="13" />
      </button>
      <button
        v-if="target"
        type="button"
        class="locate control-btn"
        aria-label="定位验收构图"
        data-tooltip="定位验收构图"
        @pointerdown.stop
        @click.stop="emit('locate')"
        @dblclick.stop
      >
        <Scan :size="16" />
      </button>
    </header>
    <div
      v-for="row in rows"
      :key="row.key"
      class="criterion"
      :data-status="row.status"
    >
      <div
        class="criterion-name"
        :title="row.hint"
        :data-tooltip="row.hint"
      >
        <span class="item-text"
          >{{ row.label
          }}<small
            v-if="row.by"
            class="tip-text"
            >{{ row.by === 'ai' ? 'AI' : '人工' }}</small
          ></span
        >
        <button
          v-if="row.reason"
          type="button"
          class="reason control-btn"
          :title="row.reason"
          :aria-label="'查看打回原因 · ' + row.label"
          @pointerdown.stop
          @dblclick.stop
          @click.stop="decide(row.key, 'reject')"
        >
          <PencilLine :size="11" /><span class="item-text">{{ row.reason }}</span>
        </button>
      </div>
      <div
        class="verdicts"
        role="group"
        :aria-label="row.label"
      >
        <button
          v-for="option in options"
          :key="option.status"
          class="control-btn"
          type="button"
          :aria-label="row.label + ' · ' + reviewLabels[option.status]"
          :aria-pressed="row.status === option.status"
          :disabled="isReadOnly"
          :data-verdict="option.status"
          @pointerdown.stop
          @dblclick.stop
          @click.stop="decide(row.key, option.status)"
        >
          <component
            :is="option.icon"
            :size="12"
            :stroke-width="2.2"
          />{{ reviewLabels[option.status] }}
        </button>
      </div>
    </div>
    <footer class="section-footer">
      <div
        class="meter"
        :aria-label="count.pass + ' 项通过，共 ' + reviewCriteria.length + ' 项'"
      >
        <i
          v-for="row in rows"
          :key="row.key"
          class="indicator"
          :class="{
            'is-pass': row.status === 'pass',
            'is-reject': row.status === 'reject',
            'is-pending': row.status === 'pending',
          }"
        />
      </div>
      <span
        class="item-text"
        :class="{
          'is-pass': count.status === 'pass',
          'is-reject': count.status === 'reject',
          'is-pending': count.status === 'pending',
        }"
        >{{ info }}</span
      >
      <button
        type="button"
        class="ask control-btn"
        aria-label="AI 验收"
        data-tooltip="在画布 AI 中准备验收请求，确认后发送"
        :disabled="isReadOnly"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="emit('ask')"
      >
        <Sparkles :size="14" />AI 验收
      </button>
    </footer>
  </div>
  <Teleport to="body">
    <dialog
      v-if="entry"
      ref="dialog"
      class="view--board-review-card review-reason dialog-panel"
      :aria-label="isReadOnly ? '查看打回原因' : '填写打回原因'"
      @cancel.prevent="requestCancel"
      @keydown.stop
    >
      <form
        :aria-busy="isSubmitting"
        @submit.prevent="submit"
      >
        <div class="folio">{{ targetTitle }}</div>
        <h3 class="subsection-title"><CornerUpLeft :size="17" />打回 · {{ entry.label }}</h3>
        <p class="desc-text">{{ entry.hint }}</p>
        <label class="field-label"
          ><span class="reason-label item-text"
            >打回原因
            <small
              class="tip-text"
              aria-hidden="true"
              >{{ reason.length }} / 1000</small
            ></span
          >
          <textarea
            ref="input"
            v-model="reason"
            class="memo-input"
            :readonly="isReadOnly || isSubmitting"
            maxlength="1000"
            rows="5"
            required
            placeholder="例如，第 2 到 3 格车票突然从右手换到左手。保留右手持票，或补一个换手动作。"
            @keydown.ctrl.enter.prevent="submitShortcut($event, submit)"
          />
        </label>
        <p
          v-if="revision !== state?.project.revision"
          class="desc-text"
          role="alert"
        >
          工程已变化，请先复制原因，返回画布核对后再提交。
        </p>
        <p
          v-else-if="hasFailed"
          class="desc-text"
          role="alert"
        >
          提交失败，已保留打回原因。请稍后重试。
        </p>
        <div class="dialog-buttons">
          <button
            class="control-btn"
            type="button"
            :disabled="isSubmitting"
            @click="close()"
          >
            {{ isReadOnly ? '关闭' : '取消' }}
          </button>
          <button
            v-if="!isReadOnly"
            type="submit"
            class="confirm control-btn"
            data-tooltip="确认打回"
            data-shortcut="Ctrl+Enter"
            aria-keyshortcuts="Control+Enter"
            :disabled="
              isSubmitting || disabled || !reason.trim() || revision !== state?.project.revision
            "
          >
            {{ isSubmitting ? '正在提交…' : '确认打回' }}
          </button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 展示验收单的关联对象、检查结果和待改内容，提供跳转与编辑入口。 */
import { computed, ref, nextTick } from 'vue'
import {
  Check,
  ChevronDown,
  Scan,
  PanelsTopLeft,
  Sparkles,
  CornerUpLeft,
  PencilLine,
  CircleDashed,
} from 'lucide-vue-next'

import { findCanvasBoard } from '@/shared/board/element'
import {
  reviewCriteria,
  reviewSize,
  reviewLabels,
  reviewChoices,
  reviewProgress,
  reviewRows,
  reviewTarget,
  type ReviewKey,
  type ReviewCard,
  type ReviewStatus,
  type ReviewPatch,
} from '@/shared/review/page-review'
import { type MenuItem, menuService } from '@/renderer/src/store/context-menu'
import { editorFeedback, state, commandService } from '@/renderer/src/service/editor'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { submitShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import { pageNumbers } from '@/renderer/src/store/workspace'

const props = defineProps<{
  card?: ReviewCard
  boardId?: string
  width?: number
  interactive?: boolean
}>()
const emit = defineEmits<{ locate: []; ask: []; select: [] }>()
const board = computed(() => state.value && findCanvasBoard(state.value.project, props.boardId))
const review = computed(() => props.card?.review ?? {})
const rows = computed(() => reviewRows(review.value))
const count = computed(() => reviewProgress(review.value))
const choices = computed(
  () => props.card && board.value && reviewChoices(board.value, props.card.id),
)
const target = computed(() => reviewTarget(board.value, review.value.pageId))
const disabled = computed(() => !props.interactive || props.card?.locked || state.value?.busy)
const isReadOnly = computed(() => disabled.value || !target.value)
const options = [
  { status: 'pending', icon: CircleDashed },
  { status: 'pass', icon: Check },
  { status: 'reject', icon: CornerUpLeft },
] as const
const zoom = computed(() => ((props.width ?? reviewSize.width) - 2) / (reviewSize.width - 2))
const info = computed(() => {
  if (!target.value) return choices.value?.all.length ? '请先选择构图' : '请先添加构图'
  if (count.value.reject) return count.value.reject + ' 项打回'
  if (count.value.pending) return count.value.pending + ' 项未审'
  return '全部通过'
})
const title = (pageId: string) => {
  const pages = state.value?.project.pages ?? []
  const page = pages.find((p) => p.id === pageId)
  if (!page) return '构图已移出'
  const number = pageNumbers.value.get(pageId)
  const folio = number?.folio
  let version = '正稿'
  if (page.adopted === false) {
    const drafts = pages.filter(
      (p) => p.adopted === false && p.variantGroupId === page.variantGroupId,
    )
    version = drafts.length > 1 ? '备选 ' + (drafts.indexOf(page) + 1) : '备选'
  }
  const name = folio && page.name === '第 ' + number.start + ' 页' ? undefined : page.name
  return [folio, version, name].filter(Boolean).join(' · ')
}
const targetTitle = computed(() => {
  if (target.value) return title(target.value.pageId)
  if (review.value.pageId) return '构图已移出 · 重新关联'
  if (choices.value?.group && choices.value.members.length > 1) return '选择组内构图'
  return '选择构图'
})
const update = (patch: ReviewPatch, revision = state.value?.project.revision) => {
  if (!props.card || disabled.value) return
  emit('select')
  return commandService.execute(
    {
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { review: patch },
    },
    revision,
  )
}
const associate = (pageId: string) => {
  if (review.value.pageId === pageId) return
  if (!Object.keys(review.value.checks ?? {}).length) return update({ pageId })
  const revision = state.value?.project.revision
  editorFeedback.requestConfirmation({
    title: '改为验收另一版构图？',
    message:
      '改为「' +
      title(pageId) +
      '」后，这张验收单将清空已有结论和打回原因。想保留原记录，可以为另一版新建验收单。',
    action: '切换并清空',
    confirm: () => void update({ pageId }, revision),
  })
}
const choose = (event: MouseEvent) => {
  const list = choices.value
  if (!list) return
  const option = (pageId: string): MenuItem => ({
    label: title(pageId),
    icon: review.value.pageId === pageId ? Check : undefined,
    run: () => associate(pageId),
  })
  const menu = list.members.map((c) => option(c.pageId))
  const rest = list.all.filter((c) => !list.members.includes(c)).map((c) => option(c.pageId))
  if (!menu.length) {
    menu.push(...rest)
  } else if (rest.length) {
    menu.push({ label: '画布中的其他构图', dividerBefore: true, children: rest })
  }
  menuService.open(event, menu)
}
const editing = ref<ReviewKey>()
const entry = computed(() => rows.value.find((c) => c.key === editing.value))
const reason = ref('')
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLTextAreaElement>()
const revision = ref(0)
const isSubmitting = ref(false)
const hasFailed = ref(false)
const close = useAnimatedDialog(dialog, () => {
  editing.value = undefined
})
const edits = useDialogDraft('打回原因', () => reason.value, close)
const decide = async (key: ReviewKey, status: ReviewStatus) => {
  const prior = review.value.checks?.[key]
  if (isReadOnly.value && (status !== 'reject' || !prior?.reason)) return
  if (status !== 'reject') {
    if (status === (prior?.status ?? 'pending') && prior?.by !== 'ai') return
    return update({ checks: [{ key, status }] })
  }
  emit('select')
  reason.value = prior?.reason ?? ''
  edits.markSaved()
  hasFailed.value = false
  editing.value = key
  revision.value = state.value?.project.revision ?? 0
  await nextTick()
  dialog.value?.showModal()
  input.value?.focus()
}
const submit = async () => {
  const key = editing.value
  const value = reason.value.trim()
  if (
    !key ||
    !value ||
    isSubmitting.value ||
    isReadOnly.value ||
    revision.value !== state.value?.project.revision
  )
    return
  const previous = review.value.checks?.[key]
  if (previous?.reason === value && previous.by === 'human') return close()
  isSubmitting.value = true
  hasFailed.value = false
  try {
    await update({ checks: [{ key, status: 'reject', reason: value }] }, revision.value)
    await nextTick()
    if (review.value.checks?.[key]?.reason === value) {
      edits.markSaved()
      close()
    } else {
      hasFailed.value = true
    }
  } finally {
    isSubmitting.value = false
  }
}

const requestCancel = createCancelHandler(isSubmitting, edits.dismiss)
</script>

<style lang="less" scoped>
:where(.view--board-review-card) {
  &.review-sheet {
    --accepted: #83d1b1;
    --returned: #ffa69a;

    display: flex;
    flex-direction: column;
    flex: none;
    padding: 0 13px;
    background: var(--surface);
    font-size: 13px;
    transform-origin: top left;

    .control-btn {
      gap: 4px;
      min-height: 0;
      padding: 0;
      border: 0;
      background: transparent;
      white-space: nowrap;

      &:enabled:hover {
        background: var(--control-hover);
        color: var(--text);
      }
    }

    .section-heading-row,
    .section-footer,
    .criterion {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .section-heading-row {
      height: 45px;
      color: var(--text-muted);
    }

    .link-target,
    .reason {
      justify-content: flex-start;
      flex: 1;
      min-width: 0;

      .item-text {
        overflow: hidden;
        text-overflow: ellipsis;
      }

      :where(.vector-img, .lucide) {
        flex: none;
      }
    }

    .link-target {
      gap: 7px;
      height: 30px;
      padding: 0 4px;
    }

    .locate {
      width: 29px;
      height: 29px;
    }

    .criterion {
      justify-content: space-between;
      flex: 1;
      min-height: 0;
      border-top: 1px solid var(--line);
    }

    .criterion-name {
      display: flex;
      flex-direction: column;
      gap: 2px;
      flex: 1;
      min-width: 0;

      > .item-text {
        display: flex;
        align-items: center;
        gap: 7px;
        font-weight: 500;
        white-space: nowrap;
      }

      .tip-text {
        font-size: 10px;
        font-weight: 400;
        color: var(--text-muted);
      }
    }

    .reason {
      max-width: 100%;
      border-radius: 3px;
      font-size: 11px;
      color: var(--returned);
      line-height: 19px;
    }

    .verdicts {
      display: flex;
      align-items: center;
      gap: 1px;
      padding: 2px;
      border-radius: 7px;
      background: var(--surface-sunken);

      .control-btn {
        width: 54px;
        height: 25px;
        border-radius: 5px;
        font-size: 12px;
        color: var(--text-muted);
      }

      .control-btn[aria-pressed='true'] {
        background: var(--surface-raised);
        color: var(--text);
      }

      .control-btn[aria-pressed='true'][data-verdict='pass'] {
        background: #25453b;
        color: var(--accepted);
      }

      .control-btn[aria-pressed='true'][data-verdict='reject'] {
        background: #513032;
        color: var(--returned);
      }
    }

    .section-footer {
      height: 50px;
      border-top: 1px solid var(--line);
      font-size: 12px;
      color: var(--text-muted);

      .item-text.is-pass {
        color: var(--accepted);
      }

      .item-text.is-reject {
        color: var(--returned);
      }
    }

    .meter {
      display: flex;
      gap: 3px;

      .indicator {
        width: 13px;
        height: 4px;
        border-radius: 3px;
        background: var(--line-strong);
        transition: background-color var(--motion-panel) var(--ease-out);
      }

      .indicator.is-pass {
        background: var(--accepted);
      }

      .indicator.is-reject {
        background: var(--returned);
      }
    }

    .ask {
      padding: 6px 9px;
      margin-left: auto;
      background: var(--accent-soft);
      color: var(--accent);
    }
  }

  &.review-reason {
    width: min(420px, 90vw);
    padding: 22px;
    border: 1px solid var(--line-strong);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: 0 18px 65px #0006;
    color: var(--text);

    &::backdrop {
      background: #0c0c1280;
    }

    .subsection-title {
      display: flex;
      align-items: center;
      gap: 7px;
      margin: 10px 0;
      font-size: 17px;
    }

    .desc-text,
    .folio {
      font-size: 13px;
      color: var(--text-muted);
      line-height: 1.65;
    }

    .folio {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .field-label {
      display: block;
      margin-top: 16px;
    }

    .reason-label {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
    }

    .reason-label .tip-text {
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
    }

    [role='alert'] {
      color: #ffb5b0;
    }

    .memo-input {
      max-height: 40vh;
      margin-top: 7px;
      line-height: 1.6;
      resize: vertical;
    }

    .dialog-buttons {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
    }

    .confirm {
      background: #513032;
      color: #ffb5b0;
    }
  }
}
</style>
