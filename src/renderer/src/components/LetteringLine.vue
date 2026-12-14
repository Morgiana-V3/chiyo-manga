<script setup lang="ts">
import { computed } from 'vue'
import { Check, LockKeyhole, Undo2 } from 'lucide-vue-next'
import { applyLettering, state } from '../editor'
import { applyingLettering, letteringDrafts, updateReview } from '../lettering-session'
import { proofEdit, type ProofRow, type ReviewFields } from '../lettering-review'

const props = defineProps<{ row: ProofRow; active: boolean; conflict?: string }>()
const emit = defineEmits<{ choose: []; reconcile: [id: string] }>()
const edit = computed(() => letteringDrafts.get(props.row.key))
const fields = computed(() => edit.value?.after ?? props.row.values)
const busy = computed(() => applyingLettering.value || !!state.value?.busy)
const readOnly = computed(() => busy.value || props.row.locked)
function change(patch: Partial<ReviewFields>) {
  if (readOnly.value) return
  const current = edit.value ?? proofEdit(props.row)
  updateReview({ ...current, after: { ...current.after, ...patch } })
}
function input(i: number, event: Event) {
  const parts = [...fields.value.parts]
  parts[i] = (event.target as HTMLTextAreaElement).value
  change({ parts })
}
function order(event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber
  change({ order: Number.isFinite(value) ? value : null })
}
</script>
<template>
  <li
    :class="{ current: active }"
    :aria-current="active"
    :data-review-key="row.key"
    @focusin="emit('choose')"
    @click="emit('choose')"
  >
    <div class="info">
      <strong>{{ row.folio }}</strong>
      <span>{{ row.panel?.name ?? '页内' }}</span>
      <span>{{ fields.speaker || row.kind }}</span>
      <LockKeyhole
        v-if="row.locked"
        :size="13"
        aria-label="已锁定"
      />
      <span
        v-if="edit"
        class="draft"
        >待应用</span
      >
      <span
        v-if="conflict"
        class="warning"
        >{{ conflict }}</span
      >
      <span
        v-for="issue in row.issues"
        :key="issue"
        class="warning"
        >{{ issue }}</span
      >
    </div>
    <textarea
      v-for="(part, index) in fields.parts"
      :key="index"
      :aria-label="'台词 ' + (index + 1)"
      :value="part"
      :readonly="readOnly"
      rows="2"
      maxlength="10000"
      placeholder="输入成页文字"
      @input="input(index, $event)"
    />
    <div class="fields">
      <label v-if="row.kind === '对白'"
        >说话人
        <input
          :value="fields.speaker"
          maxlength="100"
          :readonly="readOnly"
          placeholder="未指定"
          @input="change({ speaker: ($event.target as HTMLInputElement).value })"
        />
      </label>
      <label
        >格内读序
        <input
          type="number"
          min="1"
          max="500"
          placeholder="自动"
          :value="fields.order"
          :readonly="readOnly"
          @input="order"
        />
      </label>
      <div
        v-if="edit"
        class="actions"
      >
        <button
          :disabled="busy"
          aria-label="取消修改"
          data-tooltip="恢复这条原文"
          @click="letteringDrafts.delete(row.key)"
        >
          <Undo2 :size="14" />
        </button>
        <button
          :disabled="readOnly || !!conflict"
          @click="applyLettering([edit])"
        >
          <Check :size="14" />应用这条
        </button>
      </div>
      <button
        v-else-if="row.link && row.linkIssue"
        class="actions"
        :disabled="readOnly"
        @click="emit('reconcile', row.link.id)"
      >
        核对剧本
      </button>
    </div>
  </li>
</template>
<style scoped lang="less">
li {
  padding: 14px 18px;
  border-bottom: 1px solid var(--line);
  transition: background-color var(--motion-fast);
}

li.current {
  background: var(--surface-raised);
  box-shadow: inset 2px 0 var(--board-selection);
}

.info,
.fields,
.fields label,
.actions {
  display: flex;
  align-items: center;
  flex-flow: row wrap;
  gap: 8px;
  min-width: 0;
  margin: 0;
  color: var(--text-muted);
}

.info {
  margin-bottom: 8px;
}

.info span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 20em;
}

.info strong {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.warning {
  color: #ebc896;
}

.draft {
  color: var(--success-text);
}

textarea {
  display: block;
  min-height: 52px;
  padding: 6px 10px;
  margin-bottom: 8px;
  font-size: 14px;
  line-height: 1.5;
  field-sizing: content;
  max-height: 180px;
}

textarea[readonly] {
  color: var(--text-muted);
}

.fields {
  gap: 8px 14px;
}

.fields input {
  width: 110px;
  padding: 4px 7px;
}

.fields input[type='number'] {
  width: 66px;
}

.actions {
  margin-left: auto;
  gap: 5px;
}

.fields button {
  min-height: 26px;
  padding: 3px 8px;
}
</style>
