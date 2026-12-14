<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useCurrentRow } from '../board/use-current-row'
import { ArrowDown, ArrowUp, Check, Replace, Search, X } from 'lucide-vue-next'
import { folioLabel } from '../../../shared/book-spreads'
import { layoutBalloonText } from '../balloon-text'
import { applyLettering, notice, state } from '../editor'
import {
  proofLayer,
  proofRows,
  replacementEdit,
  reviewConflicts,
  reviewKey,
  type ReviewPage,
  type ReviewEdit,
} from '../lettering-review'
import { applyingLettering, letteringDrafts as drafts, review } from '../lettering-session'
import AppSelect from './AppSelect.vue'
import LetteringLine from './LetteringLine.vue'
import LetteringProof from './LetteringProof.vue'
import ScriptReconcileDialog from './ScriptReconcileDialog.vue'

const props = defineProps<{ pages: ReviewPage[] }>()
const reconcile = ref<{ pageId: string; id: string }>()
const reconcilePage = computed(
  () => props.pages.find((p) => p.page.id === reconcile.value?.pageId)?.page,
)
const search = ref<HTMLInputElement>()
const replaceField = ref<HTMLInputElement>()
const list = ref<HTMLOListElement>()
useCurrentRow(list)
const replacing = ref(false)
const preview = ref(false)
const excluded = ref(new Set<string>())
const perPage = 40
const busy = computed(() => !!state.value?.busy || applyingLettering.value)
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
    if (!pages.some((p) => p.value === review.page)) review.page = ''
    if (!people.some((s) => s.value === review.speaker)) review.speaker = ''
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
  if (!replacing.value || !review.find) return []
  return visible.value.flatMap((row) => {
    if (problems.value.has(row.key)) return []
    const result = replacementEdit(row, review.find, review.replacement, drafts.get(row.key))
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
  if (preview.value)
    for (const change of selected.value) {
      if (!change.invalid) edits.set(change.row.key, change.edit)
    }
  return edits
})
const rows = computed(() =>
  preview.value ? changes.value.map((entry) => entry.row) : visible.value,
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
function filtersChanged() {
  preview.value = false
  review.offset = 0
  review.current = ''
  if (list.value) list.value.scrollTop = 0
}
watch(
  () => [review.page, review.speaker, review.filter, review.find, review.replacement],
  filtersChanged,
)
watch(
  () => drafts.size,
  (count) => {
    if (!count && review.filter === 'drafts') review.filter = 'all'
  },
)
watch(
  rows,
  (next) => {
    const index = next.findIndex((row) => row.key === review.current)
    const preferred = index >= 0 ? index : Math.min(review.offset, Math.max(0, next.length - 1))
    review.offset = Math.floor(preferred / perPage) * perPage
    review.current = next[preferred]?.key ?? ''
  },
  { immediate: true },
)

function reset(filter: 'all' | 'drafts' = 'all') {
  preview.value = false
  Object.assign(review, { find: '', page: '', speaker: '', filter })
}
function filter(value: 'issues' | 'drafts' | 'spacing') {
  review.filter = review.filter === value ? 'all' : value
}
async function navigate(i: number, focus = true) {
  const row = rows.value[i]
  if (!row) return
  review.current = row.key
  review.offset = Math.floor(i / perPage) * perPage
  await nextTick()
  const target = list.value?.querySelector<HTMLElement>('[data-review-key="' + row.key + '"]')
  target?.scrollIntoView({ block: 'nearest' })
  if (focus) target?.querySelector<HTMLElement>('textarea, input')?.focus({ preventScroll: true })
}
function pick(id: string) {
  if (!current.value) return
  const key = reviewKey(current.value.page.id, id)
  void navigate(rows.value.findIndex((row) => row.key === key))
}

async function toggleReplace() {
  replacing.value = !replacing.value
  preview.value = false
  await nextTick()
  if (replacing.value) (review.find ? replaceField : search).value?.focus()
}
function startPreview() {
  if (!changes.value.length) return
  excluded.value = new Set()
  preview.value = true
  void nextTick(() => navigate(0, false))
}
// The author must see exactly the same matches when confirming as when
// previewing, even if the project is changed by another editor meanwhile.
watch(
  () => state.value?.project.revision,
  () => {
    if (!preview.value || applyingLettering.value) return
    preview.value = false
    excluded.value.clear()
    notice.value = '原稿已变化，请重新预览替换范围'
  },
)
function include(key: string, checked: boolean) {
  if (checked) excluded.value.delete(key)
  else excluded.value.add(key)
}
async function replace() {
  const edits: ReviewEdit[] = []
  for (const change of selected.value) if (!change.invalid) edits.push(change.edit)
  if (!edits.length || busy.value) return
  if (await applyLettering(edits, `已替换 ${edits.length} 条文字，共 ${count.value} 处`)) {
    preview.value = false
    replacing.value = false
    review.find = ''
    review.replacement = ''
  }
}
async function apply() {
  if (busy.value || problems.value.size) return
  await applyLettering([...drafts.values()])
}
function shortcut(e: KeyboardEvent) {
  if (
    e.defaultPrevented ||
    e.isComposing ||
    e.keyCode === 229 ||
    document.querySelector('dialog[open]')
  )
    return
  const modified = e.ctrlKey || e.metaKey
  if (modified && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    search.value?.focus()
    search.value?.select()
  } else if (e.altKey && !modified && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault()
    void navigate(at.value + (e.key === 'ArrowUp' ? -1 : 1))
  } else if (modified && e.key === 'Enter' && !preview.value) {
    e.preventDefault()
    void apply()
  } else if (e.key === 'Escape' && preview.value) {
    e.preventDefault()
    preview.value = false
  }
}
onMounted(() => {
  window.addEventListener('keydown', shortcut)
  if (at.value >= 0) void navigate(at.value, false)
})
onUnmounted(() => window.removeEventListener('keydown', shortcut))
</script>

<template>
  <section
    class="lettering-panel"
    aria-label="整话台词"
  >
    <header class="lettering-tools">
      <div class="search">
        <Search :size="15" />
        <input
          ref="search"
          v-model="review.find"
          aria-label="查找"
          placeholder="查找台词或说话人"
          maxlength="10000"
        />
        <button
          v-if="review.find"
          aria-label="清空查找"
          @click="review.find = ''"
        >
          <X :size="13" />
        </button>
      </div>
      <div class="field">
        <AppSelect
          v-model="review.page"
          aria-label="筛选页码"
          :options="pageOptions"
        />
      </div>
      <div class="field">
        <AppSelect
          v-model="review.speaker"
          aria-label="筛选说话人"
          :options="speakers"
        />
      </div>
      <button
        :aria-pressed="review.filter === 'issues'"
        @click="filter('issues')"
      >
        仅看问题 · {{ needsReview.length }}
      </button>
      <button
        v-if="roomy.length || review.filter === 'spacing'"
        :aria-pressed="review.filter === 'spacing'"
        data-tooltip="查看留白较大的气泡，在原稿上预览收紧效果"
        @click="filter('spacing')"
      >
        留白较多 · {{ roomy.length }}
      </button>
      <button
        v-if="drafts.size"
        :aria-pressed="review.filter === 'drafts'"
        @click="filter('drafts')"
      >
        待应用 · {{ drafts.size }}
      </button>
      <button
        :aria-pressed="replacing"
        aria-label="查找替换"
        @click="toggleReplace"
      >
        <Replace :size="14" />替换
      </button>
      <button
        v-if="drafts.size && !preview"
        class="primary"
        data-shortcut="Ctrl+Enter"
        data-tooltip="一次应用所有页面的校对修改"
        :disabled="busy || !!problems.size"
        @click="apply"
      >
        <Check :size="14" />应用全部 {{ drafts.size }} 条
      </button>
    </header>
    <div
      v-if="replacing"
      class="replace-tools"
    >
      <input
        ref="replaceField"
        v-model="review.replacement"
        maxlength="10000"
        aria-label="替换为"
        placeholder="替换为，留空会删除匹配文字"
        @keydown.enter.prevent="startPreview"
      />
      <button
        v-if="!preview"
        :disabled="!changes.length || busy"
        @click="startPreview"
      >
        预览替换 · {{ changes.length }} 条
      </button>
      <template v-else>
        <label
          ><input
            type="checkbox"
            :checked="!!editableCount && selected.length === editableCount"
            :indeterminate="!!selected.length && selected.length < editableCount"
            @change="
              excluded = ($event.target as HTMLInputElement).checked
                ? new Set()
                : new Set(changes.map(({ row }) => row.key))
            "
          />全选</label
        >
        <button
          class="primary"
          :disabled="busy || !selected.length"
          @click="replace"
        >
          替换 {{ selected.length }} 条 · {{ count }} 处
        </button>
        <button @click="preview = false">返回校对</button>
      </template>
      <span v-if="review.find && skipped">已跳过 {{ skipped }} 条锁定或冲突的文字</span>
      <span v-if="preview && selected.some(({ row }) => drafts.has(row.key))"
        >所选台词的草稿将一并应用</span
      >
    </div>
    <div
      v-if="problems.size"
      class="problems"
      role="alert"
    >
      <span>有 {{ problems.size }} 条修改需要处理</span>
      <button @click="reset('drafts')">查看草稿</button>
      <div
        v-for="[key, draft] in missing"
        :key="key"
      >
        {{ problems.get(key) }}
        <textarea
          :value="draft.after.parts.join('\n')"
          aria-label="保留的校对草稿"
          readonly
        />
        <button
          :disabled="busy"
          @click="drafts.delete(key)"
        >
          丢弃这条草稿
        </button>
      </div>
    </div>
    <div
      v-if="current && paper"
      class="lettering-work"
    >
      <LetteringProof
        :row="current"
        :page="paper"
        :can-adjust="!busy && !preview && !drafts.has(current.key)"
        @pick="pick"
      />
      <div class="lettering-content">
        <div class="lettering-nav">
          <span>{{ preview ? '替换预览' : '成页文字' }}</span>
          <span>{{ at + 1 }} / {{ rows.length }}</span>
          <button
            aria-label="上一条"
            data-tooltip="上一条"
            data-shortcut="Alt+↑"
            :disabled="at <= 0"
            @click="navigate(at - 1)"
          >
            <ArrowUp :size="14" />
          </button>
          <button
            aria-label="下一条"
            data-tooltip="下一条"
            data-shortcut="Alt+↓"
            :disabled="at >= rows.length - 1"
            @click="navigate(at + 1)"
          >
            <ArrowDown :size="14" />
          </button>
        </div>
        <ol
          ref="list"
          class="lettering-rows"
        >
          <template v-if="preview">
            <li
              v-for="change in windowChanges"
              :key="change.row.key"
              :data-review-key="change.row.key"
              class="replacement"
              :class="{ current: current.key === change.row.key }"
              @click="review.current = change.row.key"
              @focusin="review.current = change.row.key"
            >
              <label>
                <input
                  type="checkbox"
                  :disabled="change.invalid || busy"
                  :checked="!change.invalid && !excluded.has(change.row.key)"
                  @change="include(change.row.key, ($event.target as HTMLInputElement).checked)"
                />
                {{ change.row.folio }} · {{ change.row.speaker || change.row.kind }} ·
                {{ change.count }} 处
              </label>
              <del>{{ change.before.join(' / ') }}</del>
              <span v-if="change.invalid">单段超过 10000 字，无法替换</span>
              <ins v-else>{{ change.edit.after.parts.join(' / ') || '（空白）' }}</ins>
            </li>
          </template>
          <template v-else>
            <LetteringLine
              v-for="row in windowRows"
              :key="row.key"
              :row="row"
              :active="current.key === row.key"
              :conflict="problems.get(row.key)"
              @choose="review.current = row.key"
              @reconcile="reconcile = { pageId: row.page.id, id: $event }"
            />
          </template>
        </ol>
        <footer v-if="rows.length > perPage">
          <button
            :disabled="review.offset === 0"
            @click="navigate(review.offset - perPage)"
          >
            上一组
          </button>
          {{ review.offset + 1 }}–{{ Math.min(review.offset + perPage, rows.length) }} /
          {{ rows.length }}
          <button
            :disabled="review.offset + perPage >= rows.length"
            @click="navigate(review.offset + perPage)"
          >
            下一组
          </button>
        </footer>
      </div>
    </div>
    <div
      v-else-if="entries.length"
      class="empty"
    >
      <span v-if="review.filter === 'spacing'">当前范围内没有可收紧的气泡</span>
      <span v-else>{{
        review.filter === 'issues' ? '当前范围内没有待核对的问题' : '没有匹配的成页文字'
      }}</span>
      <button @click="reset()">显示全部台词</button>
    </div>
    <div
      v-else
      class="empty"
    >
      <strong>正稿还没有可校对的文字</strong>
      <span>在漫画页按 B 添加气泡或按 T 排字，台词就会按阅读顺序出现在这里。</span>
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

<style scoped lang="less">
.lettering-panel {
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  overflow: hidden;
  margin-bottom: 16px;
  container-type: inline-size;
}

.lettering-tools,
.replace-tools,
.problems,
.problems > div,
.lettering-nav,
footer,
.empty,
.search,
label {
  display: flex;
  align-items: center;
  flex-direction: row;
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

.lettering-tools button[aria-pressed='true'] {
  background: var(--control-hover);
  color: var(--text);
  border-color: var(--line-strong);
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
  border-radius: 7px;
  background: var(--surface-sunken);
  border: 1px solid var(--line);
  color: var(--text-muted);

  input {
    border: 0;
    padding: 7px 0;
  }

  button {
    min-height: 22px;
    padding: 0;
    border: none;
    background: transparent;
  }
}

.replace-tools,
.problems,
footer,
.lettering-nav {
  color: var(--text-muted);
}

.replace-tools > input {
  width: min(100%, 320px);
}

input[type='checkbox'] {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--text);
}

.problems {
  color: #ebc896;

  > div {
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
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.lettering-nav {
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  font-variant-numeric: tabular-nums;

  span:where(:first-child) {
    color: var(--text);
    font-size: 13px;
    margin-right: auto;
    font-weight: 600;
  }

  button {
    padding: 4px;
    min-height: 24px;
  }
}

.lettering-rows {
  margin: 0;
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0;
  list-style: none;
}

.replacement {
  display: grid;
  gap: 6px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--line);
  cursor: pointer;

  &.current {
    background: var(--surface-raised);
  }

  label {
    cursor: pointer;
  }

  del,
  ins {
    font-size: 14px;
    line-height: 1.6;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin-left: 22px;
  }

  del {
    color: var(--text-muted);
  }

  ins {
    color: var(--success-text);
    text-decoration: none;
  }

  span {
    color: #ebc896;
  }
}

footer {
  justify-content: center;
  padding: 8px;
  border-top: 1px solid var(--line);
}

.empty {
  justify-content: center;
  flex-direction: column;
  padding: 48px 12px;
  min-height: 230px;
  color: var(--text-muted);

  strong {
    color: var(--text);
    font-size: 15px;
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
</style>
