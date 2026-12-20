<template>
  <section
    class="view--manuscript-lettering lettering-panel content-section"
    aria-label="整话台词"
  >
    <header class="lettering-tools section-heading-row">
      <div class="search content-wrap">
        <Search :size="15" />
        <input
          ref="search"
          v-model="findModel"
          class="field-input"
          aria-label="查找"
          placeholder="查找台词或说话人"
          maxlength="10000"
        />
        <button
          v-if="review.find"
          class="control-btn"
          aria-label="清空查找"
          @click="letteringSession.updateView({ find: '' })"
        >
          <X :size="13" />
        </button>
      </div>
      <div class="field content-wrap">
        <Dropdown
          v-model="pageModel"
          aria-label="筛选页码"
          :options="pageOptions"
        />
      </div>
      <div class="field content-wrap">
        <Dropdown
          v-model="speakerModel"
          aria-label="筛选说话人"
          :options="speakers"
        />
      </div>
      <button
        class="control-btn"
        :aria-pressed="review.filter === 'issues'"
        @click="filter('issues')"
      >
        仅看问题 · {{ needsReview.length }}
      </button>
      <button
        v-if="roomy.length || review.filter === 'spacing'"
        class="control-btn"
        :aria-pressed="review.filter === 'spacing'"
        data-tooltip="查看留白较大的气泡，在原稿上预览收紧效果"
        @click="filter('spacing')"
      >
        留白较多 · {{ roomy.length }}
      </button>
      <button
        v-if="drafts.size"
        class="control-btn"
        :aria-pressed="review.filter === 'drafts'"
        @click="filter('drafts')"
      >
        待应用 · {{ drafts.size }}
      </button>
      <button
        class="control-btn"
        :aria-pressed="isReplacing"
        aria-label="查找替换"
        @click="toggleReplace"
      >
        <Replace :size="14" />替换
      </button>
      <button
        v-if="drafts.size && !isPreview"
        class="primary control-btn"
        data-shortcut="Ctrl+Enter"
        data-tooltip="一次应用所有页面的校对修改"
        :disabled="isBusy || !!problems.size"
        @click="apply"
      >
        <Check :size="14" />应用全部 {{ drafts.size }} 条
      </button>
    </header>
    <div
      v-if="isReplacing"
      class="replace-tools content-wrap"
    >
      <input
        ref="replaceField"
        v-model="replacementModel"
        class="field-input"
        maxlength="10000"
        aria-label="替换为"
        placeholder="替换为，留空会删除匹配文字"
        @keydown.enter.prevent="startPreview"
      />
      <button
        v-if="!isPreview"
        class="control-btn"
        :disabled="!changes.length || isBusy"
        @click="startPreview"
      >
        预览替换 · {{ changes.length }} 条
      </button>
      <template v-else>
        <label class="field-label"
          ><input
            class="field-input"
            type="checkbox"
            :disabled="isBusy || !editableCount"
            :checked="!!editableCount && selected.length === editableCount"
            :indeterminate="!!selected.length && selected.length < editableCount"
            @change="toggleAllChanges"
          />全选</label
        >
        <button
          class="primary control-btn"
          :disabled="isBusy || !selected.length"
          @click="replace"
        >
          替换 {{ selected.length }} 条 · {{ count }} 处
        </button>
        <button
          class="control-btn"
          @click="isPreview = false"
        >
          返回校对
        </button>
      </template>
      <span
        v-if="review.find && skipped"
        class="item-text"
        >已跳过 {{ skipped }} 条锁定或冲突的文字</span
      >
      <span
        v-if="isPreview && selected.some(({ row }) => drafts.has(row.key))"
        class="item-text"
        >所选台词的草稿将一并应用</span
      >
    </div>
    <div
      v-if="problems.size"
      class="problems content-wrap"
      role="alert"
    >
      <span class="item-text">有 {{ problems.size }} 条修改需要处理</span>
      <button
        class="control-btn"
        @click="reset('drafts')"
      >
        查看草稿
      </button>
      <div
        v-for="[key, draft] in missing"
        :key="key"
        class="content-wrap"
      >
        {{ problems.get(key) }}
        <textarea
          class="memo-input"
          :value="draft.after.parts.join('\n')"
          aria-label="保留的校对草稿"
          readonly
        />
        <button
          class="control-btn"
          :disabled="isBusy"
          @click="letteringSession.discardLine(key)"
        >
          丢弃这条草稿
        </button>
      </div>
    </div>
    <div
      v-if="current && paper"
      class="lettering-work content-wrap"
    >
      <LetteringProof
        :row="current"
        :page="paper"
        :can-adjust="!isBusy && !isPreview && !drafts.has(current.key)"
        @pick="pick"
      />
      <div class="lettering-content content-wrap">
        <div class="lettering-nav content-wrap">
          <span class="item-text">{{ isPreview ? '替换预览' : '成页文字' }}</span>
          <span class="item-text">{{ at + 1 }} / {{ rows.length }}</span>
          <button
            class="control-btn"
            aria-label="上一条"
            data-tooltip="上一条"
            data-shortcut="Alt+↑"
            :disabled="at <= 0"
            @click="navigate({ index: at - 1 })"
          >
            <ArrowUp :size="14" />
          </button>
          <button
            class="control-btn"
            aria-label="下一条"
            data-tooltip="下一条"
            data-shortcut="Alt+↓"
            :disabled="at >= rows.length - 1"
            @click="navigate({ index: at + 1 })"
          >
            <ArrowDown :size="14" />
          </button>
        </div>
        <ol
          ref="list"
          class="lettering-rows"
        >
          <template v-if="isPreview">
            <li
              v-for="change in windowChanges"
              :key="change.row.key"
              :data-review-key="change.row.key"
              class="replacement list-item"
              :class="{ 'is-current': current.key === change.row.key }"
              @focusin="letteringSession.updateView({ current: change.row.key })"
            >
              <label class="field-label">
                <input
                  class="field-input"
                  type="checkbox"
                  :disabled="change.invalid || isBusy"
                  :checked="!change.invalid && !excluded.has(change.row.key)"
                  @change="
                    include({
                      key: change.row.key,
                      isChecked: ($event.target as HTMLInputElement).checked,
                    })
                  "
                />
                {{ change.row.folio }} · {{ change.row.speaker || change.row.kind }} ·
                {{ change.count }} 处
              </label>
              <button
                type="button"
                class="change-preview control-btn"
                :aria-pressed="current.key === change.row.key"
                @click="letteringSession.updateView({ current: change.row.key })"
              >
                <del class="removed-text">{{ change.before.join(' / ') }}</del>
                <span
                  v-if="change.invalid"
                  class="item-text"
                  >单段超过 10000 字，无法替换</span
                >
                <ins
                  v-else
                  class="added-text"
                  >{{ change.edit.after.parts.join(' / ') || '（空白）' }}</ins
                >
              </button>
            </li>
          </template>
          <template v-else>
            <LetteringLine
              v-for="row in windowRows"
              :key="row.key"
              :row="row"
              :active="current.key === row.key"
              :conflict="problems.get(row.key)"
              @choose="letteringSession.updateView({ current: row.key })"
              @reconcile="reconcile = { pageId: row.page.id, id: $event }"
            />
          </template>
        </ol>
        <footer
          v-if="rows.length > perPage"
          class="section-footer"
        >
          <button
            class="control-btn"
            :disabled="review.offset === 0"
            @click="navigate({ index: review.offset - perPage })"
          >
            上一组
          </button>
          {{ review.offset + 1 }}–{{ Math.min(review.offset + perPage, rows.length) }} /
          {{ rows.length }}
          <button
            class="control-btn"
            :disabled="review.offset + perPage >= rows.length"
            @click="navigate({ index: review.offset + perPage })"
          >
            下一组
          </button>
        </footer>
      </div>
    </div>
    <div
      v-else-if="entries.length"
      class="empty content-wrap"
    >
      <span
        v-if="review.filter === 'spacing'"
        class="item-text"
        >当前范围内没有可收紧的气泡</span
      >
      <span
        v-else
        class="item-text"
        >{{
          review.filter === 'issues' ? '当前范围内没有待核对的问题' : '没有匹配的成页文字'
        }}</span
      >
      <button
        class="control-btn"
        @click="reset()"
      >
        显示全部台词
      </button>
    </div>
    <div
      v-else
      class="empty content-wrap"
    >
      <strong class="emphasis-text">正稿还没有可校对的文字</strong>
      <span class="item-text"
        >在漫画页按 B 添加气泡或按 T 排字，台词就会按阅读顺序出现在这里。</span
      >
    </div>
  </section>
  <Teleport to="body">
    <ScriptReconcileDialog
      v-if="reconcile && reconcilePage && state"
      :page="reconcilePage"
      :assets="state.project.assets"
      :initial-id="reconcile.id"
      @close="reconcile = undefined"
    />
  </Teleport>
</template>

<script lang="ts" setup>
/** 集中校对整册台词，支持定位、查找替换、逐项确认和暂存未应用的修改。 */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Check, Replace, Search, X } from 'lucide-vue-next'

import { useCurrentRow } from '@/renderer/src/hook/workspace'
import { folioLabel } from '@/shared/book/book-spreads'
import {
  layoutBalloonText,
  proofLayer,
  proofRows,
  replacementEdit,
  reviewConflicts,
  reviewKey,
  type ReviewPage,
  type ReviewEdit,
} from '@/renderer/src/service/lettering'
import { editorFeedback, state, documentService } from '@/renderer/src/service/editor'
import {
  letteringSession,
  isApplyingLettering,
  letteringDrafts as drafts,
  review,
} from '@/renderer/src/store/lettering-session'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import LetteringLine from '@/renderer/src/view/lettering/LetteringLine.vue'
import LetteringProof from '@/renderer/src/view/lettering/LetteringProof.vue'
import ScriptReconcileDialog from '@/renderer/src/view/script/ScriptReconcileDialog.vue'

const props = defineProps<{ pages: ReviewPage[] }>()
const reconcile = ref<{ pageId: string; id: string }>()
const reconcilePage = computed(
  () => props.pages.find((p) => p.page.id === reconcile.value?.pageId)?.page,
)
const search = ref<HTMLInputElement>()
const replaceField = ref<HTMLInputElement>()
const list = ref<HTMLOListElement>()
useCurrentRow(list)
const isReplacing = ref(false)
const isPreview = ref(false)
const excluded = ref(new Set<string>())
const perPage = 40
const isBusy = computed(() => !!state.value?.busy || isApplyingLettering.value)
const entries = computed(() =>
  props.pages.flatMap((page) =>
    proofRows(page, layoutBalloonText, state.value?.project.binding?.direction),
  ),
)
const index = computed(() => new Map(entries.value.map((entry) => [entry.key, entry])))
const problems = computed(() =>
  reviewConflicts(
    props.pages.map(({ page }) => page),
    drafts.values(),
  ),
)
const missing = computed(() => [...drafts].filter(([key]) => !index.value.has(key)))
const pageOptions = computed(() => [
  { value: '', label: '所有正稿页' },
  ...props.pages.map(({ page, start, end }) => ({
    value: page.id,
    label: folioLabel(start, end) + ' · ' + page.name,
  })),
])
const speakers = computed(() => [
  { value: '', label: '所有说话人' },
  ...[...new Set(entries.value.map((row) => row.speaker).filter(Boolean))].map((name) => ({
    value: name,
    label: name,
  })),
])
watch(
  [pageOptions, speakers],
  ([pages, people]) => {
    if (!pages.some((p) => p.value === review.page)) {
      letteringSession.updateView({ page: '' })
    }
    if (!people.some((s) => s.value === review.speaker)) {
      letteringSession.updateView({ speaker: '' })
    }
  },
  { immediate: true },
)
const results = computed(() =>
  entries.value.filter((row) => {
    if (review.page && row.page.id !== review.page) return false
    if (review.speaker && row.speaker !== review.speaker) return false
    if (!review.find) return true
    const after = drafts.get(row.key)?.after
    return [...row.parts, row.speaker, ...(after?.parts ?? []), after?.speaker ?? ''].some((part) =>
      part.includes(review.find),
    )
  }),
)
const needsReview = computed(() =>
  results.value.filter((row) => row.issues.length || problems.value.has(row.key)),
)
const roomy = computed(() => results.value.filter((row) => row.spacing))
const visible = computed(() => {
  if (review.filter === 'spacing') return roomy.value
  if (review.filter === 'issues') return needsReview.value
  if (review.filter === 'drafts') return results.value.filter((row) => drafts.has(row.key))
  return results.value
})
const changes = computed(() => {
  if (!isReplacing.value || !review.find) return []
  return visible.value.flatMap((row) => {
    if (problems.value.has(row.key)) return []
    const result = replacementEdit({
      row,
      term: review.find,
      value: review.replacement,
      draft: drafts.get(row.key),
    })
    return result ? [result] : []
  })
})
const selected = computed(() =>
  changes.value.filter((change) => !change.invalid && !excluded.value.has(change.row.key)),
)
const editableCount = computed(() => changes.value.filter((change) => !change.invalid).length)
const count = computed(() => selected.value.reduce((sum, change) => sum + change.count, 0))
const skipped = computed(
  () =>
    visible.value.filter(
      (row) =>
        (row.locked || problems.value.has(row.key)) &&
        row.parts.some((part) => part.includes(review.find)),
    ).length,
)
const previewEdits = computed(() => {
  const edits = new Map(drafts)
  if (isPreview.value) {
    for (const change of selected.value) {
      if (!change.invalid) {
        edits.set(change.row.key, change.edit)
      }
    }
  }
  return edits
})
const rows = computed(() =>
  isPreview.value ? changes.value.map((entry) => entry.row) : visible.value,
)
const current = computed(
  () =>
    rows.value.find((row) => row.key === review.current) ??
    rows.value[review.offset] ??
    rows.value[0],
)
const at = computed(() => (current.value ? rows.value.indexOf(current.value) : -1))
const windowRows = computed(() => rows.value.slice(review.offset, review.offset + perPage))
const windowChanges = computed(() => changes.value.slice(review.offset, review.offset + perPage))
const paper = computed(() => {
  const source = current.value?.page
  if (!source) return undefined
  const edits = previewEdits.value
  if (!edits.size) return source
  return {
    ...source,
    layers: source.layers.map((layer) => {
      const after = edits.get(reviewKey(source.id, layer.id))?.after
      return after && !problems.value.has(reviewKey(source.id, layer.id))
        ? proofLayer(layer, after)
        : layer
    }),
  }
})
const filtersChanged = () => {
  isPreview.value = false
  letteringSession.updateView({ offset: 0 })
  letteringSession.updateView({ current: '' })
  if (list.value) {
    list.value.scrollTop = 0
  }
}
watch(
  () => [review.page, review.speaker, review.filter, review.find, review.replacement],
  filtersChanged,
)
watch(
  () => drafts.size,
  (count) => {
    if (!count && review.filter === 'drafts') {
      letteringSession.updateView({ filter: 'all' })
    }
  },
)
watch(
  rows,
  (next) => {
    const index = next.findIndex((row) => row.key === review.current)
    const preferred = index >= 0 ? index : Math.min(review.offset, Math.max(0, next.length - 1))
    letteringSession.updateView({ offset: Math.floor(preferred / perPage) * perPage })
    letteringSession.updateView({ current: next[preferred]?.key ?? '' })
  },
  { immediate: true },
)

const reset = (filter: 'all' | 'drafts' = 'all') => {
  isPreview.value = false
  letteringSession.updateView({ find: '', page: '', speaker: '', filter })
}
const filter = (value: 'issues' | 'drafts' | 'spacing') => {
  letteringSession.updateView({ filter: review.filter === value ? 'all' : value })
}
const navigate = async ({
  index: i,
  isFocusRequested = true,
}: {
  index: number
  isFocusRequested?: boolean
}) => {
  const row = rows.value[i]
  if (!row) return
  letteringSession.updateView({ current: row.key })
  letteringSession.updateView({ offset: Math.floor(i / perPage) * perPage })
  await nextTick()
  const target = list.value?.querySelector<HTMLElement>('[data-review-key="' + row.key + '"]')
  target?.scrollIntoView({ block: 'nearest' })
  if (isFocusRequested) {
    target?.querySelector<HTMLElement>('textarea, input')?.focus({ preventScroll: true })
  }
}
const pick = (id: string) => {
  if (!current.value) return
  const key = reviewKey(current.value.page.id, id)
  void navigate({ index: rows.value.findIndex((row) => row.key === key) })
}

const toggleReplace = async () => {
  isReplacing.value = !isReplacing.value
  isPreview.value = false
  await nextTick()
  if (isReplacing.value) {
    ;(review.find ? replaceField : search).value?.focus()
  }
}
const startPreview = () => {
  if (!changes.value.length) return
  excluded.value = new Set()
  isPreview.value = true
  void nextTick(() => navigate({ index: 0, isFocusRequested: false }))
}
// 即使其他编辑器修改了工程，确认时也必须核对作者预览过的那批匹配项。
watch(
  () => state.value?.project.revision,
  () => {
    if (!isPreview.value || isApplyingLettering.value) return
    isPreview.value = false
    excluded.value.clear()
    editorFeedback.notify('原稿已变化，请重新预览替换范围')
  },
)
const include = ({ key, isChecked }: { key: string; isChecked: boolean }) => {
  if (isChecked) {
    excluded.value.delete(key)
  } else {
    excluded.value.add(key)
  }
}
const replace = async () => {
  const edits: ReviewEdit[] = []
  for (const change of selected.value) {
    if (!change.invalid) {
      edits.push(change.edit)
    }
  }
  if (!edits.length || isBusy.value) return
  if (
    await documentService.applyLettering(
      edits,
      `已替换 ${edits.length} 条文字，共 ${count.value} 处`,
    )
  ) {
    isPreview.value = false
    isReplacing.value = false
    letteringSession.updateView({ find: '' })
    letteringSession.updateView({ replacement: '' })
  }
}
const apply = async () => {
  if (isBusy.value || problems.value.size) return
  await documentService.applyLettering([...drafts.values()])
}
const shortcut = (e: KeyboardEvent) => {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    e.keyCode === 229 ||
    document.querySelector('dialog[open]')
  )
    return
  const isModified = e.ctrlKey || e.metaKey
  if (isModified && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    search.value?.focus()
    search.value?.select()
  } else if (e.altKey && !isModified && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault()
    void navigate({ index: at.value + (e.key === 'ArrowUp' ? -1 : 1) })
  } else if (isModified && e.key === 'Enter' && !isPreview.value) {
    e.preventDefault()
    void apply()
  } else if (e.key === 'Escape' && isPreview.value) {
    e.preventDefault()
    isPreview.value = false
  }
}
onMounted(() => {
  window.addEventListener('keydown', shortcut)
  if (at.value >= 0) {
    void navigate({ index: at.value, isFocusRequested: false })
  }
})
onUnmounted(() => window.removeEventListener('keydown', shortcut))
const pageModel = computed({
  get: () => review.page,
  set: (value: string) => letteringSession.updateView({ page: value }),
})
const speakerModel = computed({
  get: () => review.speaker,
  set: (value: string) => letteringSession.updateView({ speaker: value }),
})
const findModel = computed({
  get: () => review.find,
  set: (value: string) => letteringSession.updateView({ find: value }),
})
const replacementModel = computed({
  get: () => review.replacement,
  set: (value: string) => letteringSession.updateView({ replacement: value }),
})

const toggleAllChanges = (event: Event) => {
  const isChecked = (event.target as HTMLInputElement).checked
  excluded.value = isChecked ? new Set() : new Set(changes.value.map(({ row }) => row.key))
}
</script>

<style lang="less" scoped>
:where(.view--manuscript-lettering) {
  &.lettering-panel {
    container-type: inline-size;
    margin-bottom: 16px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
  }

  .lettering-tools,
  .replace-tools,
  .problems,
  .problems > .content-wrap,
  .lettering-nav,
  .section-footer,
  .empty,
  .search,
  .field-label {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    margin: 0;
  }

  .lettering-tools,
  .replace-tools,
  .problems {
    flex-wrap: wrap;
    padding: 12px 16px;
    border-bottom: 1px solid var(--line);
  }

  .lettering-tools .control-btn[aria-pressed='true'] {
    border-color: var(--line-strong);
    background: var(--control-hover);
    color: var(--text);
  }

  .lettering-tools .field {
    width: 140px;
  }

  .lettering-tools > .primary {
    margin-left: auto;
  }

  .search {
    flex: 1 0 180px;
    max-width: 420px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-sunken);
    color: var(--text-muted);

    .field-input {
      padding: 7px 0;
      border: 0;
    }

    .control-btn {
      min-height: 22px;
      padding: 0;
      border: none;
      background: transparent;
    }
  }

  .replace-tools,
  .problems,
  .section-footer,
  .lettering-nav {
    color: var(--text-muted);
  }

  .replace-tools > .field-input {
    width: min(100%, 320px);
  }

  .field-input[type='checkbox'] {
    width: 14px;
    height: 14px;
    margin: 0;
    accent-color: var(--text);
  }

  .problems {
    color: #ebc896;

    > .content-wrap {
      width: 100%;
      white-space: nowrap;
    }
  }

  .lettering-work {
    display: grid;
    grid-template-columns: minmax(345px, 43%) minmax(0, 1fr);
    height: clamp(320px, calc(100vh - 322px), 1024px);
  }

  .replace-tools ~ .lettering-work {
    height: clamp(320px, calc(100vh - 379px), 1024px);
  }

  .lettering-content {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .lettering-nav {
    padding: 10px 16px;
    border-bottom: 1px solid var(--line);
    font-variant-numeric: tabular-nums;

    .item-text:where(:first-child) {
      margin-right: auto;
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
    }

    .control-btn {
      min-height: 24px;
      padding: 4px;
    }
  }

  .lettering-rows {
    flex: 1;
    padding: 0;
    margin: 0;
    overflow: auto;
    overscroll-behavior: contain;
    list-style: none;
  }

  .replacement {
    display: grid;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr);
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    cursor: pointer;

    &.is-current {
      background: var(--surface-raised);
    }

    .field-label {
      cursor: pointer;
    }

    .change-preview {
      display: grid;
      justify-content: stretch;
      gap: 6px;
      grid-template-columns: minmax(0, 1fr);
      width: 100%;
      min-height: 0;
      padding: 0 0 0 22px;
      border: 0;
      background: transparent;
      text-align: left;
      white-space: normal;

      &:hover {
        background: var(--control-hover);
      }
    }

    .removed-text,
    .added-text {
      font-size: 14px;
      line-height: 1.6;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }

    .removed-text {
      color: var(--text-muted);
    }

    .added-text {
      color: var(--success-text);
      text-decoration: none;
    }

    .item-text {
      color: #ebc896;
    }
  }

  .section-footer {
    justify-content: center;
    padding: 8px;
    border-top: 1px solid var(--line);
  }

  .empty {
    flex-direction: column;
    justify-content: center;
    min-height: 230px;
    padding: 48px 12px;
    color: var(--text-muted);

    .emphasis-text {
      font-size: 15px;
      color: var(--text);
    }
  }

  @container (width < 930px) {
    .lettering-work {
      grid-template-columns: 40% minmax(0, 1fr);
    }
  }

  @container (width < 720px) {
    .lettering-work {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: 280px 400px;
      height: auto;
    }
  }
}
</style>
