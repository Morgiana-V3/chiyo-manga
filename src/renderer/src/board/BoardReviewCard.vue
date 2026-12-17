<script setup lang="ts">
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
import { findCanvasBoard } from '../../../shared/board'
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
} from '../../../shared/page-review'
import { openMenu, type MenuItem } from '../context-menu'
import { execute, state, confirmation } from '../editor'
import { pageNumbers } from '../session'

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
const readOnly = computed(() => disabled.value || !target.value)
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
function title(pageId: string) {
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
function update(patch: ReviewPatch, revision = state.value?.project.revision) {
  if (!props.card || disabled.value) return
  emit('select')
  return execute(
    {
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { review: patch },
    },
    revision,
  )
}
function associate(pageId: string) {
  if (review.value.pageId === pageId) return
  if (!Object.keys(review.value.checks ?? {}).length) return update({ pageId })
  const revision = state.value?.project.revision
  confirmation.value = {
    title: '改为验收另一版构图？',
    message:
      '改为「' +
      title(pageId) +
      '」后，这张验收单将清空已有结论和打回原因。想保留原记录，可以为另一版新建验收单。',
    action: '切换并清空',
    confirm: () => void update({ pageId }, revision),
  }
}
function choose(event: MouseEvent) {
  const list = choices.value
  if (!list) return
  const option = (pageId: string): MenuItem => ({
    label: title(pageId),
    icon: review.value.pageId === pageId ? Check : undefined,
    run: () => associate(pageId),
  })
  const menu = list.members.map((c) => option(c.pageId))
  const rest = list.all.filter((c) => !list.members.includes(c)).map((c) => option(c.pageId))
  if (!menu.length) menu.push(...rest)
  else if (rest.length)
    menu.push({ label: '画布中的其他构图', dividerBefore: true, children: rest })
  openMenu(event, menu)
}
const editing = ref<ReviewKey>()
const entry = computed(() => rows.value.find((c) => c.key === editing.value))
const reason = ref('')
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLTextAreaElement>()
const revision = ref(0)
async function decide(key: ReviewKey, status: ReviewStatus) {
  const prior = review.value.checks?.[key]
  if (readOnly.value && (status !== 'reject' || !prior?.reason)) return
  if (status !== 'reject') {
    if (status === (prior?.status ?? 'pending') && prior?.by !== 'ai') return
    return update({ checks: [{ key, status }] })
  }
  emit('select')
  reason.value = prior?.reason ?? ''
  editing.value = key
  revision.value = state.value?.project.revision ?? 0
  await nextTick()
  dialog.value?.showModal()
  input.value?.focus()
}
async function submit() {
  const key = editing.value
  const value = reason.value.trim()
  if (!key || !value || readOnly.value || revision.value !== state.value?.project.revision) return
  await update({ checks: [{ key, status: 'reject', reason: value }] }, revision.value)
  if (review.value.checks?.[key]?.reason === value) dialog.value?.close()
}
</script>
<template>
  <div
    class="review-sheet"
    :style="{
      width: reviewSize.width - 2 + 'px',
      height: reviewSize.height - 2 + 'px',
      transform: 'scale(' + zoom + ')',
    }"
  >
    <header>
      <button
        type="button"
        class="link-target"
        :title="targetTitle"
        :aria-label="'关联验收构图 · ' + targetTitle"
        :disabled="disabled || !choices?.all.length"
        @pointerdown.stop
        @dblclick.stop
        @click.stop="choose"
      >
        <PanelsTopLeft :size="15" /><span>{{ targetTitle }}</span
        ><ChevronDown :size="13" />
      </button>
      <button
        v-if="target"
        type="button"
        class="locate"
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
        <span
          >{{ row.label }}<small v-if="row.by">{{ row.by === 'ai' ? 'AI' : '人工' }}</small></span
        >
        <button
          v-if="row.reason"
          type="button"
          class="reason"
          :title="row.reason"
          :aria-label="'查看打回原因 · ' + row.label"
          @pointerdown.stop
          @dblclick.stop
          @click.stop="decide(row.key, 'reject')"
        >
          <PencilLine :size="11" /><span>{{ row.reason }}</span>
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
          type="button"
          :aria-label="row.label + ' · ' + reviewLabels[option.status]"
          :aria-pressed="row.status === option.status"
          :disabled="readOnly"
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
    <footer>
      <div
        class="meter"
        :aria-label="count.pass + ' 项通过，共 ' + reviewCriteria.length + ' 项'"
      >
        <i
          v-for="row in rows"
          :key="row.key"
          :class="row.status"
        />
      </div>
      <span :class="count.status">{{ info }}</span>
      <button
        type="button"
        class="ask"
        aria-label="AI 验收"
        data-tooltip="在画布 AI 中准备验收请求，确认后发送"
        :disabled="readOnly"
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
      class="review-reason"
      :aria-label="readOnly ? '查看打回原因' : '填写打回原因'"
      @close="editing = undefined"
      @keydown.stop
    >
      <form @submit.prevent="submit">
        <div class="folio">{{ targetTitle }}</div>
        <h3><CornerUpLeft :size="17" />打回 · {{ entry.label }}</h3>
        <p>{{ entry.hint }}</p>
        <label
          >打回原因
          <textarea
            ref="input"
            v-model="reason"
            :readonly="readOnly"
            maxlength="1000"
            rows="5"
            required
            placeholder="例如，第 2 到 3 格车票突然从右手换到左手。保留右手持票，或补一个换手动作。"
            @keydown.ctrl.enter.prevent="!$event.isComposing && submit()"
          />
        </label>
        <p
          v-if="revision !== state?.project.revision"
          role="alert"
        >
          工程已变化，请先复制原因，返回画布核对后再提交。
        </p>
        <div class="dialog-buttons">
          <button
            type="button"
            @click="dialog?.close()"
          >
            {{ readOnly ? '关闭' : '取消' }}
          </button>
          <button
            v-if="!readOnly"
            type="submit"
            class="confirm"
            :disabled="disabled || !reason.trim() || revision !== state?.project.revision"
          >
            确认打回
          </button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>
<style lang="less" scoped>
.review-sheet {
  display: flex;
  flex: none;
  flex-direction: column;
  padding: 0 13px;
  background: var(--surface);
  font-size: 13px;
  transform-origin: top left;

  --accepted: #83d1b1;
  --returned: #ffa69a;

  button {
    min-height: 0;
    padding: 0;
    gap: 4px;
    background: transparent;
    border: 0;
    white-space: nowrap;

    &:enabled:hover {
      background: var(--control-hover);
      color: var(--text);
    }
  }

  header,
  footer,
  .criterion {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  header {
    height: 45px;
    color: var(--text-muted);
  }

  .link-target,
  .reason {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;

    span {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    svg {
      flex: none;
    }
  }

  .link-target {
    height: 30px;
    gap: 7px;
    padding: 0 4px;
  }

  .locate {
    width: 29px;
    height: 29px;
  }

  .criterion {
    border-top: 1px solid var(--line);
    min-height: 0;
    flex: 1;
    justify-content: space-between;
  }

  .criterion-name {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;

    > span {
      display: flex;
      align-items: center;
      gap: 7px;
      font-weight: 500;
      white-space: nowrap;
    }

    small {
      font-size: 10px;
      color: var(--text-muted);
      font-weight: 400;
    }
  }

  .reason {
    font-size: 11px;
    line-height: 15px;
    color: var(--returned);
    border-radius: 3px;
    max-width: 100%;
  }

  .verdicts {
    display: flex;
    align-items: center;
    gap: 1px;
    padding: 2px;
    border-radius: 7px;
    background: var(--surface-sunken);

    button {
      font-size: 12px;
      color: var(--text-muted);
      width: 54px;
      height: 25px;
      border-radius: 5px;
    }

    button[aria-pressed='true'] {
      color: var(--text);
      background: var(--surface-raised);
    }

    button[aria-pressed='true'][data-verdict='pass'] {
      color: var(--accepted);
      background: #25453b;
    }

    button[aria-pressed='true'][data-verdict='reject'] {
      color: var(--returned);
      background: #513032;
    }
  }

  footer {
    height: 50px;
    border-top: 1px solid var(--line);
    color: var(--text-muted);
    font-size: 12px;

    span.pass {
      color: var(--accepted);
    }

    span.reject {
      color: var(--returned);
    }
  }

  .meter {
    display: flex;
    gap: 3px;

    i {
      width: 13px;
      height: 4px;
      background: var(--line-strong);
      border-radius: 3px;
    }

    i.pass {
      background: var(--accepted);
    }

    i.reject {
      background: var(--returned);
    }
  }

  .ask {
    margin-left: auto;
    padding: 6px 9px;
    color: var(--accent);
    background: var(--accent-soft);
  }
}

.review-reason {
  width: min(420px, 90vw);
  border: 1px solid var(--line-strong);
  border-radius: 14px;
  padding: 22px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 18px 65px #0006;

  &::backdrop {
    background: #0c0c1280;
  }

  h3 {
    font-size: 17px;
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 10px 0;
  }

  p,
  .folio {
    color: var(--text-muted);
    line-height: 1.65;
    font-size: 13px;
  }

  .folio {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  label {
    display: block;
    margin-top: 16px;
  }

  textarea {
    margin-top: 7px;
    resize: vertical;
    line-height: 1.6;
  }

  .dialog-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  .confirm {
    color: #ffb5b0;
    background: #513032;
  }
}
</style>
