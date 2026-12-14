<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { BookOpenCheck, Check, LockKeyhole, X } from 'lucide-vue-next'
import { letteringParts, speakerName } from '../../../shared/lettering'
import type { Asset, Page, ScriptCorrection } from '../../../shared/model'
import { scriptEntries, type ScriptEntry } from '../../../shared/script-lines'
import { reconcileScript, scriptDifferences } from '../../../shared/script-reconcile'
import { useAnimatedDialog } from '../backdrop-close'
import { layoutBalloonText } from '../balloon-text'
import { useCurrentRow } from '../board/use-current-row'
import { cloneEditorSnapshot, error, execute, notifyUndo, state } from '../editor'
import { proofFit, reviewKey } from '../lettering-review'
import { letteringDrafts, scriptDrafts } from '../lettering-session'
import { readerCrop } from '../reader-frames'
import { compareDialogue } from '../script-comparison'
import AppSelect from './AppSelect.vue'
import ReaderFrame from './ReaderFrame.vue'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{ page: Page; assets: Asset[]; initialId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLOListElement>()
const reveal = useCurrentRow(list)
const close = useAnimatedDialog(dialog, () => emit('close'))
const revision = state.value?.project.revision
const paper = cloneEditorSnapshot(props.page)
const issues = scriptDifferences(paper)
const lines = scriptEntries(paper)
const active = ref(
  Math.max(
    0,
    issues.findIndex((i) => i.link.id === props.initialId),
  ),
)
const current = computed(() => issues[active.value])
const link = computed(() => current.value.link)
const whole = ref(false)
const applying = ref(false)
const failure = ref('')
const selections = ref<Record<string, string>>({})
const choices = ref<Record<string, ScriptCorrection>>({})
const edits = computed(() => Object.values(choices.value))
const decision = computed(() => choices.value[link.value.id]?.mode)
const labels = { literal: '采用剧本', adapt: '保留成页', unlink: '解除对应' } as const

function line(speaker: string | undefined, text: string) {
  return (speaker ? speaker + ' · ' : '') + text
}
function printed(row: (typeof issues)[number]) {
  if (!row.layer) return '成页文字已移除'
  return line(speakerName(row.layer), letteringParts(row.layer).join(' / ') || '（空白）')
}
const available = computed(() => {
  const row = current.value
  const taken = new Set(
    edits.value.flatMap((edit) =>
      edit.id !== row.link.id && edit.mode !== 'unlink' ? [edit.from] : [],
    ),
  )
  const candidates: { entry: ScriptEntry; label: string }[] = lines.flatMap((entry, i) => {
    if (
      entry.from === row.excerpt?.from ||
      taken.has(entry.from) ||
      (entry.placed && entry.linkId !== row.link.id)
    )
      return []
    return [{ entry, label: '第 ' + (i + 1) + ' 句 · ' + line(entry.speaker, entry.text) }]
  })
  if (row.excerpt) candidates.unshift({ entry: row.excerpt, label: '原选段 · ' + row.excerpt.text })
  return candidates
})
const options = computed(() => [
  { value: '', label: available.value.length ? '选择要对应的剧本原句' : '没有可选的剧本原句' },
  ...available.value.map(({ entry, label }) => ({ value: String(entry.from), label })),
])
const from = computed(() => {
  const id = link.value.id
  const value = selections.value[id] ?? String(current.value.entry?.from ?? '')
  return options.value.some((o) => o.value === value) ? value : ''
})
const source = computed(
  () => available.value.find(({ entry }) => String(entry.from) === from.value)?.entry,
)
const original = computed(() => line(link.value.scriptSpeaker, link.value.anchor.text))
const revised = computed(() => source.value && line(source.value.speaker, source.value.text))
const comparison = computed(() => {
  const prior = printed(current.value)
  return compareDialogue(prior, revised.value ?? prior)
})
const sourceCaption = computed(() => {
  if (!source.value) return options.value[0].label
  if (source.value === current.value.excerpt) return '剧本原选段'
  return '对应剧本 · 第 ' + (lines.findIndex((l) => l.from === source.value?.from) + 1) + ' 句'
})
const stale = computed(
  () =>
    !applying.value && (props.page.id !== paper.id || state.value?.project.revision !== revision),
)
const blocked = computed(() => {
  if (stale.value) return '原稿已变化，请关闭后重新核对'
  if (scriptDrafts.has(paper.id)) return '请先处理本页的剧本草稿'
  if (current.value.locked) return '请先解锁对应图层'
  if (letteringDrafts.has(reviewKey(paper.id, link.value.targetId)))
    return '请先处理这条台词的校对草稿'
  return ''
})
const preview = computed(() => {
  if (!edits.value.length) return { page: paper }
  try {
    return { page: reconcileScript(paper, props.assets, edits.value) }
  } catch (e) {
    return { page: paper, problem: e instanceof Error ? e.message : '请重新选择原句' }
  }
})
const layer = computed(() => preview.value.page.layers.find((l) => l.id === link.value.targetId))
const panel = computed(() =>
  preview.value.page.layers.find((l) => l.kind === 'panel' && l.id === layer.value?.parentId),
)
const area = computed(() =>
  !whole.value && panel.value
    ? readerCrop(preview.value.page, panel.value)
    : { x: 0, y: 0, width: paper.width, height: paper.height },
)
const fit = computed(() => {
  if (!current.value.visible || !layer.value) return ''
  const result = proofFit(layer.value, layoutBalloonText)
  if (result.overflow) return '文字溢出，应用后请调整气泡或字号'
  if (result.size < layer.value.fontSize) return '文字已自动缩至 ' + Math.round(result.size) + ' px'
  return ''
})
const hint = computed(() => {
  if (blocked.value) return blocked.value
  if (!current.value.visible) return '文字已移除或未出稿，只能解除对应。'
  if (decision.value === 'unlink') return '只解除对应，保留成页上的文字和气泡。'
  if (decision.value === 'adapt') return '保留成页文字和说话人，将此句标为已改写。'
  if (decision.value === 'literal') return '沿用原来的位置和样式，更新文字和对白角色。'
  if (!source.value) return '原句无法确定，请选一句新原文，或解除对应。'
  return '选择处理方式后可在左侧预览。再次点击可取消选择。'
})
const message = computed(
  () => failure.value || preview.value.problem || (stale.value ? '原稿已变化，请重新核对' : ''),
)
const canApply = computed(
  () =>
    !!edits.value.length &&
    !stale.value &&
    !applying.value &&
    !state.value?.busy &&
    !preview.value.problem &&
    !scriptDrafts.has(paper.id) &&
    !edits.value.some((edit) => {
      const row = issues.find((i) => i.link.id === edit.id)
      return !row || letteringDrafts.has(reviewKey(paper.id, row.link.targetId))
    }),
)
function select(index: number) {
  if (index < 0 || index >= issues.length) return
  active.value = index
  reveal()
}
function choose(value: string) {
  if (from.value === value) return
  selections.value[link.value.id] = value
  delete choices.value[link.value.id]
  failure.value = ''
}
function decide(mode: ScriptCorrection['mode']) {
  if (applying.value || blocked.value) return
  failure.value = ''
  const id = link.value.id
  if (decision.value === mode) delete choices.value[id]
  else if (mode === 'unlink') choices.value[id] = { id, mode }
  else if (source.value && current.value.visible)
    choices.value[id] = { id, mode, from: source.value.from }
}
async function apply() {
  if (!canApply.value) return
  applying.value = true
  const updates = edits.value
  try {
    await execute({ type: 'story.reconcile', pageId: paper.id, edits: updates }, revision)
    if (error.value) {
      failure.value = error.value
      applying.value = false
      return
    }
    notifyUndo('已核对 ' + updates.length + ' 处台词')
    close()
  } catch (e) {
    failure.value = e instanceof Error ? e.message : '未能应用核对'
    applying.value = false
  }
}
function shortcut(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void apply()
  else if (e.key === 'ArrowUp') select(active.value - 1)
  else if (e.key === 'ArrowDown') select(active.value + 1)
  else return
  e.preventDefault()
}
onMounted(() => {
  if (!issues.length) {
    emit('close')
    return
  }
  dialog.value?.showModal()
  dialog.value?.focus()
  reveal()
})
</script>
<template>
  <dialog
    v-if="current"
    ref="dialog"
    class="paper-dialog script-reconcile"
    aria-label="核对剧本"
    tabindex="-1"
    @keydown.stop="shortcut"
    @cancel.prevent="!applying && close()"
    @contextmenu.prevent
  >
    <header>
      <BookOpenCheck :size="18" />
      <h2>核对剧本</h2>
      <span>{{ paper.name }} · {{ issues.length }} 处待核对</span>
      <div
        class="segmented"
        role="group"
        aria-label="预览范围"
      >
        <button
          :aria-pressed="!!panel && !whole"
          :disabled="!panel"
          @click="whole = false"
        >
          画格
        </button>
        <button
          :aria-pressed="!panel || whole"
          @click="whole = true"
        >
          整页
        </button>
      </div>
      <button
        class="icon-button"
        aria-label="关闭核对"
        :disabled="applying"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <div class="order-body">
      <section>
        <ReaderFrame
          v-if="layer"
          class="proof"
          :page="preview.page"
          :frame="panel ?? layer"
          :assets="assets"
          :area="area"
          :fit-width="false"
          aria-label="成页文字预览"
        />
        <ManuscriptThumbnail
          v-else
          :page="preview.page"
          :assets="assets"
          eager
        />
        <p :class="{ warning: !!fit }">
          {{ fit || (decision === 'literal' && !preview.problem ? '采用剧本后' : '当前成页') }} ·
          {{ panel?.name ?? paper.name }}
        </p>
      </section>
      <aside>
        <div class="queue"><strong>成页台词</strong><span>↑ ↓ 切换</span></div>
        <ol
          ref="list"
          aria-label="待核对台词"
        >
          <li
            v-for="(row, i) in issues"
            :key="row.link.id"
            :aria-current="active === i"
          >
            <button
              @click="select(i)"
              @focus="select(i)"
            >
              <span class="row-title">
                <span class="summary">{{ printed(row) }}</span>
                <LockKeyhole
                  v-if="row.locked"
                  :size="14"
                  aria-label="已锁定"
                />
                <small
                  v-else-if="choices[row.link.id]"
                  class="chosen"
                  ><Check :size="12" />{{ labels[choices[row.link.id].mode] }}</small
                >
              </span>
              <small>{{ row.issue }}</small>
            </button>
          </li>
        </ol>
        <div
          :key="link.id"
          class="compare"
        >
          <AppSelect
            v-if="current.visible"
            aria-label="选择当前剧本原句"
            :model-value="from"
            :disabled="!!blocked || applying || !available.length"
            :options="options"
            @update:model-value="choose"
            >{{ sourceCaption }}</AppSelect
          >
          <dl>
            <template v-if="original !== printed(current) && original !== revised">
              <dt>原句</dt>
              <dd>{{ original }}</dd>
            </template>
            <dt>成页</dt>
            <dd>
              <span
                v-for="(run, i) in comparison.printed"
                :key="i"
                :class="{ prior: run.changed }"
                >{{ run.text }}</span
              >
            </dd>
            <template v-if="source && current.visible">
              <dt>剧本</dt>
              <dd>
                <span
                  v-for="(run, i) in comparison.script"
                  :key="i"
                  :class="{ revised: run.changed }"
                  >{{ run.text }}</span
                >
              </dd>
            </template>
          </dl>
          <div class="resolve">
            <button
              v-for="(label, mode) in labels"
              :key="mode"
              :aria-pressed="decision === mode"
              :disabled="
                applying || !!blocked || (mode !== 'unlink' && (!source || !current.visible))
              "
              @click="decide(mode)"
            >
              {{ label }}
            </button>
          </div>
          <p role="status">{{ hint }}</p>
        </div>
      </aside>
    </div>
    <footer>
      <span
        :class="{ warning: !!message }"
        :title="message"
        role="status"
        >{{
          message || '已选择 ' + edits.length + ' / ' + issues.length + ' 处，应用后可一起撤销'
        }}</span
      >
      <button
        :disabled="applying"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary"
        title="应用核对（Ctrl+Enter）"
        :disabled="!canApply"
        @click="apply"
      >
        应用核对
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.script-reconcile {
  width: min(1040px, 94vw);
}

.script-reconcile .order-body {
  grid-template-columns: minmax(0, 1fr) clamp(365px, 42%, 458px);
}

.proof {
  cursor: default;
}

.script-reconcile aside {
  grid-template-rows: auto minmax(68px, 1fr) auto;
  gap: 10px;
  overflow: auto;
}

.queue,
.row-title,
.chosen,
.resolve {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.queue span,
dt,
small {
  font-size: 12px;
  color: var(--text-muted);
}

li button {
  width: 100%;
  min-width: 0;
  display: grid;
  justify-items: start;
  justify-content: stretch;
  gap: 4px;
  background: transparent;
  border: 0;
  text-align: left;
  padding: 1px 4px;
}

li button:where(:hover) {
  background: transparent;
}

.row-title {
  width: 100%;
  min-width: 0;
}

.summary {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.row-title > :last-child:not(:first-child) {
  flex: none;
}

.chosen {
  color: var(--success-text);
  gap: 3px;
}

.compare {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  overflow: auto;
  max-height: min(50vh, 430px);
  border-top: 1px solid var(--line);
  padding: 14px 0 0;
}

dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 8px 14px;
  line-height: 1.6;
  margin: 0;
}

dt {
  padding-top: 1px;
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  max-height: 5em;
  overflow: auto;
  user-select: text;
  font-size: 14px;
}

.prior,
.revised {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.prior {
  color: #ebc896;
}

.revised {
  color: var(--success-text);
}

.compare .app-select {
  background: var(--surface-raised);
}

.resolve button {
  flex: 1;
}

.resolve button[aria-pressed='true'] {
  background: var(--text);
  color: var(--surface);
}
</style>
