<template>
  <dialog
    v-if="current"
    ref="dialog"
    class="view--script-reconcile-dialog paper-dialog script-reconcile dialog-panel"
    aria-label="核对剧本"
    tabindex="-1"
    @keydown.stop="shortcut"
    @cancel.prevent="requestCancel"
    @contextmenu.prevent
  >
    <header class="section-heading-row">
      <BookOpenCheck :size="18" />
      <h2 class="section-title">核对剧本</h2>
      <span class="item-text">{{ paper.name }} · {{ issues.length }} 处待核对</span>
      <div
        class="segmented"
        role="group"
        aria-label="预览范围"
      >
        <button
          class="control-btn"
          :aria-pressed="!!panel && !isWhole"
          :disabled="!panel"
          @click="isWhole = false"
        >
          画格
        </button>
        <button
          class="control-btn"
          :aria-pressed="!panel || isWhole"
          @click="isWhole = true"
        >
          整页
        </button>
      </div>
      <button
        class="icon-button control-btn"
        aria-label="关闭核对"
        :disabled="isApplying"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <div class="order-body">
      <section class="content-section">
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
        <p
          class="desc-text"
          :class="{ 'is-warning': !!fit }"
        >
          {{ fit || (decision === 'literal' && !preview.problem ? '采用剧本后' : '当前成页') }} ·
          {{ panel?.name ?? paper.name }}
        </p>
      </section>
      <aside class="side-content">
        <div class="queue">
          <strong class="emphasis-text">成页台词</strong><span class="item-text">↑ ↓ 切换</span>
        </div>
        <ol
          ref="list"
          class="sequence-list"
          aria-label="待核对台词"
        >
          <li
            v-for="(row, i) in issues"
            :key="row.link.id"
            class="list-item"
            :aria-current="active === i"
          >
            <button
              class="control-btn"
              @click="select(i)"
              @focus="select(i)"
            >
              <span class="row-title item-text">
                <span class="summary item-text">{{ printed(row) }}</span>
                <LockKeyhole
                  v-if="row.locked"
                  :size="14"
                  aria-label="已锁定"
                />
                <small
                  v-else-if="choices[row.link.id]"
                  class="chosen tip-text"
                  ><Check :size="12" />{{ labels[choices[row.link.id].mode] }}</small
                >
              </span>
              <small class="tip-text">{{ row.issue }}</small>
            </button>
          </li>
        </ol>
        <div
          :key="link.id"
          class="compare"
        >
          <Dropdown
            v-if="current.visible"
            aria-label="选择当前剧本原句"
            :model-value="from"
            :disabled="!!blocked || isApplying || !available.length"
            :options="options"
            @update:model-value="choose"
            >{{ sourceCaption }}</Dropdown
          >
          <dl class="term-list">
            <template v-if="original !== printed(current) && original !== revised">
              <dt class="term-name">原句</dt>
              <dd class="term-value">{{ original }}</dd>
            </template>
            <dt class="term-name">成页</dt>
            <dd class="term-value">
              <span
                v-for="(run, i) in comparison.printed"
                :key="i"
                class="item-text"
                :class="{ 'is-prior': run.changed }"
                >{{ run.text }}</span
              >
            </dd>
            <template v-if="source && current.visible">
              <dt class="term-name">剧本</dt>
              <dd class="term-value">
                <span
                  v-for="(run, i) in comparison.script"
                  :key="i"
                  class="item-text"
                  :class="{ 'is-revised': run.changed }"
                  >{{ run.text }}</span
                >
              </dd>
            </template>
          </dl>
          <div class="resolve">
            <button
              v-for="(label, mode) in labels"
              :key="mode"
              class="control-btn"
              :aria-pressed="decision === mode"
              :disabled="
                isApplying || !!blocked || (mode !== 'unlink' && (!source || !current.visible))
              "
              @click="decide(mode)"
            >
              {{ label }}
            </button>
          </div>
          <p
            class="desc-text"
            role="status"
          >
            {{ hint }}
          </p>
        </div>
      </aside>
    </div>
    <footer class="section-footer">
      <span
        class="item-text"
        :class="{ 'is-warning': !!message }"
        :title="message"
        role="status"
        >{{
          message || '已选择 ' + edits.length + ' / ' + issues.length + ' 处，应用后可一起撤销'
        }}</span
      >
      <button
        class="control-btn"
        :disabled="isApplying"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary control-btn"
        title="应用核对（Ctrl+Enter）"
        :disabled="!canApply"
        @click="apply"
      >
        应用核对
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 对照修订后的剧本和已有分镜台词，逐项确认需要同步的变化。 */
import { computed, onMounted, ref } from 'vue'
import { BookOpenCheck, Check, LockKeyhole, X } from 'lucide-vue-next'

import { outcome } from '@/shared/outcome'
import { letteringParts, speakerName } from '@/shared/lettering/dialogue'
import type { Asset, Page, ScriptCorrection } from '@/shared/model'
import { scriptEntries, type ScriptEntry } from '@/shared/script/script-lines'
import { reconcileScript, scriptDifferences } from '@/shared/script/script-reconcile'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { layoutBalloonText, proofFit, reviewKey } from '@/renderer/src/service/lettering'
import { useCurrentRow } from '@/renderer/src/hook/workspace'
import {
  cloneEditorSnapshot,
  state,
  commandService,
  editorFeedback,
} from '@/renderer/src/service/editor'
import { letteringDrafts, scriptDrafts } from '@/renderer/src/store/lettering-session'
import { readerCrop } from '@/shared/book/reader-frames'
import { compareDialogue } from '@/renderer/src/tool/script-comparison'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import ReaderFrame from '@/renderer/src/view/book/ReaderFrame.vue'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'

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
const isWhole = ref(false)
const isApplying = ref(false)
const failure = ref('')
const selections = ref<Record<string, string>>({})
const choices = ref<Record<string, ScriptCorrection>>({})
const edits = computed(() => Object.values(choices.value))
const decision = computed(() => choices.value[link.value.id]?.mode)
const labels = { literal: '采用剧本', adapt: '保留成页', unlink: '解除对应' } as const

const line = (speaker: string | undefined, text: string) => {
  return (speaker ? speaker + ' · ' : '') + text
}
const printed = (row: (typeof issues)[number]) => {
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
  if (row.excerpt) {
    candidates.unshift({ entry: row.excerpt, label: '原选段 · ' + row.excerpt.text })
  }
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
const isStale = computed(
  () =>
    !isApplying.value && (props.page.id !== paper.id || state.value?.project.revision !== revision),
)
const blocked = computed(() => {
  if (isStale.value) return '原稿已变化，请关闭后重新核对'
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
    return { page: paper, problem: outcome.fromIssue(e, '请重新选择原句').message }
  }
})
const layer = computed(() => preview.value.page.layers.find((l) => l.id === link.value.targetId))
const panel = computed(() =>
  preview.value.page.layers.find((l) => l.kind === 'panel' && l.id === layer.value?.parentId),
)
const area = computed(() =>
  !isWhole.value && panel.value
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
  () => failure.value || preview.value.problem || (isStale.value ? '原稿已变化，请重新核对' : ''),
)
const canApply = computed(
  () =>
    !!edits.value.length &&
    !isStale.value &&
    !isApplying.value &&
    !state.value?.busy &&
    !preview.value.problem &&
    !scriptDrafts.has(paper.id) &&
    !edits.value.some((edit) => {
      const row = issues.find((i) => i.link.id === edit.id)
      return !row || letteringDrafts.has(reviewKey(paper.id, row.link.targetId))
    }),
)
const select = (index: number) => {
  if (index < 0 || index >= issues.length) return
  active.value = index
  reveal()
}
const choose = (value: string) => {
  if (from.value === value) return
  selections.value[link.value.id] = value
  delete choices.value[link.value.id]
  failure.value = ''
}
const decide = (mode: ScriptCorrection['mode']) => {
  if (isApplying.value || blocked.value) return
  failure.value = ''
  const id = link.value.id
  if (decision.value === mode) {
    delete choices.value[id]
  } else if (mode === 'unlink') {
    choices.value[id] = { id, mode }
  } else if (source.value && current.value.visible) {
    choices.value[id] = { id, mode, from: source.value.from }
  }
}
const apply = async () => {
  if (!canApply.value) return
  isApplying.value = true
  const updates = edits.value
  try {
    const operationResult = await commandService.execute(
      { type: 'story.reconcile', pageId: paper.id, edits: updates },
      revision,
    )
    if (!operationResult.success) {
      failure.value = operationResult.message
      isApplying.value = false
      return
    }
    editorFeedback.notifyUndo('已核对 ' + updates.length + ' 处台词')
    close()
  } catch (e) {
    failure.value = outcome.fromIssue(e, '未能应用核对').message
    isApplying.value = false
  }
}
const shortcut = (e: KeyboardEvent) => {
  if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    void apply()
  } else if (e.key === 'ArrowUp') {
    select(active.value - 1)
  } else if (e.key === 'ArrowDown') {
    select(active.value + 1)
  } else {
    return
  }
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

const requestCancel = createCancelHandler(isApplying, close)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--script-reconcile-dialog) {
  &.script-reconcile {
    width: min(1040px, 94vw);
  }

  &.script-reconcile .order-body {
    grid-template-columns: minmax(0, 1fr) clamp(365px, 42%, 458px);
  }

  .proof {
    cursor: default;
  }

  &.script-reconcile .side-content {
    gap: 10px;
    grid-template-rows: auto minmax(68px, 1fr) auto;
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

  .queue .item-text,
  .term-name,
  .tip-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .list-item .control-btn {
    display: grid;
    justify-content: stretch;
    gap: 4px;
    justify-items: start;
    width: 100%;
    min-width: 0;
    padding: 1px 4px;
    border: 0;
    background: transparent;
    text-align: left;
  }

  .list-item .control-btn:where(:hover) {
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
    gap: 3px;
    color: var(--success-text);
  }

  .compare {
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(0, 1fr);
    max-height: min(50vh, 430px);
    padding: 14px 0 0;
    overflow: auto;
    border-top: 1px solid var(--line);
  }

  .term-list {
    display: grid;
    gap: 8px 14px;
    grid-template-columns: auto minmax(0, 1fr);
    margin: 0;
    line-height: 1.6;
  }

  .term-name {
    padding-top: 1px;
  }

  .term-value {
    max-height: 5em;
    margin: 0;
    overflow: auto;
    font-size: 14px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  :where(.item-text).is-prior,
  :where(.item-text).is-revised {
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  :where(.item-text).is-prior {
    color: #ebc896;
  }

  :where(.item-text).is-revised {
    color: var(--success-text);
  }

  .compare .app-select {
    background: var(--surface-raised);
  }

  .resolve .control-btn {
    flex: 1;
  }

  .resolve .control-btn[aria-pressed='true'] {
    background: var(--text);
    color: var(--surface);
  }
}
</style>
