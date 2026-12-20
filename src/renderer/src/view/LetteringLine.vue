<template>
  <li
    class="view--lettering-line list-item"
    :class="{ 'is-current': active }"
    :aria-current="active"
    :data-review-key="row.key"
    @focusin="emit('choose')"
  >
    <button
      type="button"
      class="info control-btn"
      :aria-pressed="active"
      @click="emit('choose')"
    >
      <strong class="emphasis-text">{{ row.folio }}</strong>
      <span class="item-text">{{ row.panel?.name ?? '页内' }}</span>
      <span class="item-text">{{ fields.speaker || row.kind }}</span>
      <LockKeyhole
        v-if="row.locked"
        :size="13"
        aria-label="已锁定"
      />
      <span
        v-if="edit"
        class="draft item-text"
        >待应用</span
      >
      <span
        v-if="conflict"
        class="warning item-text"
        >{{ conflict }}</span
      >
      <span
        v-for="issue in row.issues"
        :key="issue"
        class="warning item-text"
        >{{ issue }}</span
      >
    </button>
    <textarea
      v-for="(part, index) in fields.parts"
      :key="index"
      class="memo-input"
      :aria-label="'台词 ' + (index + 1)"
      :value="part"
      :readonly="isReadOnly"
      rows="2"
      maxlength="10000"
      placeholder="输入成页文字"
      @input="input(index, $event)"
    />
    <div class="fields">
      <label
        v-if="row.kind === '对白'"
        class="field-label"
        >说话人
        <input
          class="field-input"
          :value="fields.speaker"
          maxlength="100"
          :readonly="isReadOnly"
          placeholder="未指定"
          @input="change({ speaker: ($event.target as HTMLInputElement).value })"
        />
      </label>
      <label class="field-label"
        >格内读序
        <input
          class="field-input"
          type="number"
          min="1"
          max="500"
          placeholder="自动"
          :value="fields.order"
          :readonly="isReadOnly"
          @input="order"
        />
      </label>
      <div
        v-if="edit"
        class="actions"
      >
        <button
          class="control-btn"
          :disabled="isBusy"
          aria-label="取消修改"
          data-tooltip="恢复这条原文"
          @click="letteringSession.discardLine(row.key)"
        >
          <Undo2 :size="14" />
        </button>
        <button
          class="control-btn"
          :disabled="isReadOnly || !!conflict"
          @click="documentService.applyLettering([edit])"
        >
          <Check :size="14" />应用这条
        </button>
      </div>
      <button
        v-else-if="row.link && row.linkIssue"
        class="actions control-btn"
        :disabled="isReadOnly"
        @click="emit('reconcile', row.link.id)"
      >
        核对剧本
      </button>
    </div>
  </li>
</template>

<script lang="ts" setup>
/** 展示一条排字记录的来源与状态，提供定位、选择和台词编辑入口。 */
import { computed } from 'vue'
import { Check, LockKeyhole, Undo2 } from 'lucide-vue-next'

import { state, documentService } from '@/renderer/src/service/editor'
import {
  letteringSession,
  isApplyingLettering,
  letteringDrafts,
} from '@/renderer/src/store/lettering-session'
import {
  proofEdit,
  type ProofRow,
  type ReviewFields,
} from '@/renderer/src/service/lettering-review'

const props = defineProps<{ row: ProofRow; active: boolean; conflict?: string }>()
const emit = defineEmits<{ choose: []; reconcile: [id: string] }>()
const edit = computed(() => letteringDrafts.get(props.row.key))
const fields = computed(() => edit.value?.after ?? props.row.values)
const isBusy = computed(() => isApplyingLettering.value || !!state.value?.busy)
const isReadOnly = computed(() => isBusy.value || props.row.locked)
const change = (patch: Partial<ReviewFields>) => {
  if (isReadOnly.value) return
  const current = edit.value ?? proofEdit(props.row)
  letteringSession.updateReview({ ...current, after: { ...current.after, ...patch } })
}
const input = (i: number, event: Event) => {
  const parts = [...fields.value.parts]
  parts[i] = (event.target as HTMLTextAreaElement).value
  change({ parts })
}
const order = (event: Event) => {
  const value = (event.target as HTMLInputElement).valueAsNumber
  change({ order: Number.isFinite(value) ? value : null })
}
</script>

<style lang="less" scoped>
:where(.view--lettering-line) {
  &.list-item {
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    transition: background-color var(--motion-fast);
  }

  &.list-item.is-current {
    background: var(--surface-raised);
    box-shadow: inset 2px 0 var(--board-selection);
  }

  .info,
  .fields,
  .fields .field-label,
  .actions {
    display: flex;
    flex-flow: row wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
    margin: 0;
    color: var(--text-muted);
  }

  .info {
    justify-content: flex-start;
    width: 100%;
    min-height: 24px;
    padding: 0;
    margin-bottom: 8px;
    border: 0;
    background: transparent;
    text-align: left;
    white-space: normal;

    &:hover {
      background: var(--control-hover);
    }
  }

  .info .item-text {
    max-width: 20em;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .info .emphasis-text {
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }

  .warning {
    color: #ebc896;
  }

  .draft {
    color: var(--success-text);
  }

  .memo-input {
    display: block;
    min-height: 52px;
    max-height: 180px;
    field-sizing: content;
    padding: 6px 10px;
    margin-bottom: 8px;
    font-size: 14px;
    line-height: 1.5;
  }

  .memo-input[readonly] {
    color: var(--text-muted);
  }

  .fields {
    gap: 8px 14px;
  }

  .fields .field-input {
    width: 110px;
    padding: 4px 7px;
  }

  .fields .field-input[type='number'] {
    width: 66px;
  }

  .actions {
    gap: 5px;
    margin-left: auto;
  }

  .fields .control-btn {
    min-height: 26px;
    padding: 3px 8px;
  }
}
</style>
