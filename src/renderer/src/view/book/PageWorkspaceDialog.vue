<template>
  <dialog
    ref="dialog"
    class="view--page-workspace-dialog work-dialog dialog-panel"
    :aria-label="mode === 'organize' ? '按页整理画布' : '选用画布页面'"
    @cancel.prevent="requestCancel"
    @keydown.stop
  >
    <header class="section-heading-row">
      <h2 class="section-title"><Layers :size="17" />{{ workspaceTitle }}</h2>
      <button
        type="button"
        class="icon-button control-btn"
        aria-label="关闭"
        :disabled="isBusy"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <template v-if="mode === 'organize'">
      <p
        v-if="plan.pending.length"
        class="desc-text"
      >
        每个正式页使用一张画布，备选版本放在同一处。镜头配方、同组素材和用到的工作图跟着页面走。全局素材和未绑定的独立素材留在原处。
      </p>
      <p
        v-else
        class="desc-text"
      >
        页面与镜头已整理到各自的画布。
      </p>
      <div class="summary content-wrap">
        <div class="content-wrap">
          <strong class="emphasis-text">{{ plan.rows.length }}</strong> 正式页
        </div>
        <div class="content-wrap">
          <strong class="emphasis-text">{{ plan.create }}</strong> 新增画布
        </div>
        <div class="content-wrap">
          <strong class="emphasis-text">{{ plan.recipes }}</strong> 移动镜头
        </div>
      </div>
      <div class="plans content-wrap">
        <div
          v-for="row in plan.pending"
          :key="row.page.id"
          class="content-wrap"
        >
          <b class="key-text">{{ folioLabel(row.start, row.end) }}</b
          ><strong class="emphasis-text">{{ row.page.name }}</strong>
          <span class="plan-info item-text"
            >{{ row.versions.length }} 版 · {{ row.home ? '沿用画布' : '新画布' }}</span
          >
        </div>
      </div>
      <p class="desc-text">书稿顺序与页面内容不变。原画布上的节点位置和分组会调整，可一次撤销。</p>
    </template>
    <template v-else>
      <p class="desc-text">
        {{
          slotId
            ? '选择本页备选或其他画布的独立草稿。原正稿会留作备选，章节和书稿位置保留。'
            : '将独立草稿加入书稿，之后可拖动页卡调整顺序。'
        }}
      </p>
      <label
        v-if="candidates.length > 1"
        class="search field-label"
        ><Search :size="15" /><input
          v-model="query"
          class="field-input"
          type="search"
          aria-label="搜索画布、节点或页面"
          placeholder="搜索画布、节点或页面"
      /></label>
      <div
        class="versions content-wrap"
        :class="{ 'is-compare': results.length <= 2 }"
      >
        <button
          v-for="r in results"
          :key="r.page.id"
          class="control-btn"
          type="button"
          :aria-pressed="selected === r.page.id"
          :disabled="r.formal || r.blocked || isBusy"
          @click="selected = r.page.id"
        >
          <span class="paper item-text"
            ><ManuscriptThumbnail
              :page="r.page"
              :assets="project.assets"
          /></span>
          <span class="item-text"
            ><b class="key-text">{{ workspacePageState(r) }}</b
            ><Check
              v-if="selected === r.page.id"
              :size="15"
          /></span>
          <strong
            class="emphasis-text"
            :title="r.page.name"
            >{{ r.title || r.page.name }}</strong
          ><small
            class="tip-text"
            :title="r.board"
            >{{ r.board ?? '尚未放入画布' }}</small
          >
        </button>
      </div>
      <p
        v-if="slot && pick && !!slot.page.spread !== !!pick.page.spread"
        class="desc-text"
        role="status"
      >
        {{ pick.page.spread ? '改为跨页，后续页码会加 1。' : '改为单页，后续页码会减 1。' }}
      </p>
      <p
        v-if="!results.some((r) => !r.formal)"
        class="empty desc-text"
      >
        {{
          query ? '未找到可选方案' : '暂无其他版本。右键点击画布上的漫画页，选择「复制为备选」。'
        }}
      </p>
    </template>
    <p
      v-if="failure"
      class="desc-text"
      role="alert"
    >
      {{ failure }}
    </p>
    <footer class="section-footer">
      <button
        class="control-btn"
        type="button"
        :disabled="isBusy"
        @click="close()"
      >
        取消
      </button>
      <button
        type="button"
        class="primary control-btn"
        :disabled="isBusy || (mode === 'organize' ? !plan.pending.length : !pick)"
        @click="apply"
      >
        {{ workspaceActionLabel }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 预览按正式页拆分画布的结果，在同一工作区保留备选、镜头和配方。 */
import { computed, onMounted, ref } from 'vue'
import { Check, Layers, Search, X } from 'lucide-vue-next'

import { folioLabel } from '@/shared/book/book-spreads'
import {
  isAdoptedPage,
  publicationPages,
  pageVariants,
  type Page,
  type Project,
} from '@/shared/model'
import { pageBoardPlan } from '@/shared/book/page-workspaces'
import { state, commandService, editorFeedback } from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{ project: Project; mode: 'organize' | 'assign'; slotId?: string }>()
const emit = defineEmits<{ close: []; selected: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const isBusy = ref(false)
const failure = ref('')
const query = ref('')
const selected = ref('')
const original = props.project.id
const revision = props.project.revision
const slot = computed(() => publicationPages(props.project).find((s) => s.page.id === props.slotId))
const label = computed(() => (slot.value ? folioLabel(slot.value.start, slot.value.end) : ''))
const plan = computed(() => pageBoardPlan(props.project, props.slotId ? [props.slotId] : undefined))
const candidates = computed(() => {
  const alternatives = slot.value ? pageVariants(props.project, slot.value.page) : []
  const current = slot.value && workspaceService.getPagePlacement(slot.value.page.id)
  const drafts = props.project.pages.filter((p) => !p.variantGroupId && !isAdoptedPage(p))
  const local = (page: Page) => {
    const place = workspaceService.getPagePlacement(page.id)
    return !!(current && place && place.boardId === current.boardId)
  }
  const pages = [
    ...alternatives.sort((a, b) => Number(isAdoptedPage(b)) - Number(isAdoptedPage(a))),
    ...drafts.sort((a, b) => Number(local(b)) - Number(local(a))),
  ]
  return pages.map((page) => ({
    page,
    board: workspaceService.getPagePlacement(page.id)?.name,
    title: workspaceService.getPagePlacement(page.id)?.title,
    formal: isAdoptedPage(page),
    blocked: !!page.spread && slot.value?.page.chapter === 'cover',
  }))
})
const results = computed(() =>
  candidates.value.filter(({ page, board, title }) =>
    [page.name, board, title].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const pick = computed(() =>
  results.value.find((r) => r.page.id === selected.value && !r.formal && !r.blocked),
)
const stateText = (page: Page) => {
  if (isAdoptedPage(page)) return '当前正稿'
  return page.variantGroupId ? '本页备选' : '独立草稿'
}
const apply = async () => {
  if (isBusy.value || state.value?.busy || state.value?.project.id !== original) return
  const page = pick.value?.page
  if (props.mode === 'assign' && !page) return
  isBusy.value = true
  try {
    let operationResult: Awaited<ReturnType<typeof commandService.execute>>
    if (page) {
      operationResult = await commandService.execute(
        props.slotId
          ? { type: 'page.assign', pageId: page.id, slotId: props.slotId }
          : { type: 'page.adopt-variant', pageId: page.id },
        revision,
      )
    } else {
      operationResult = await commandService.execute(
        { type: 'board.organize-pages', pageIds: props.slotId ? [props.slotId] : undefined },
        revision,
      )
    }
    if (!operationResult.success) {
      failure.value = operationResult.message
      return
    }
    const message = props.slotId ? '已替换正稿，原版留作备选' : '已加入书稿'
    editorFeedback.notifyUndo(page ? message : '已按页整理画布和镜头配方')
    close(() => {
      emit('close')
      if (page) {
        emit('selected', page.id)
      }
    })
  } finally {
    isBusy.value = false
  }
}
onMounted(() => dialog.value?.showModal())

const workspaceTitle = computed(() => {
  if (props.mode === 'organize') return '按页整理画布'
  return props.slotId ? '为 ' + label.value + ' 选用页面' : '从画布加入书稿'
})

const workspacePageState = (row: (typeof results.value)[number]) => {
  if (row.blocked) return '封面仅可用单页'
  return stateText(row.page) + (row.page.spread ? ' · 跨页' : '')
}

const workspaceActionLabel = computed(() => {
  if (props.mode === 'organize') return '整理画布'
  return props.slotId ? '设为 ' + label.value + ' 正稿' : '加入书稿'
})

const requestCancel = createCancelHandler(isBusy, close)
</script>

<style lang="less" scoped>
:where(.view--page-workspace-dialog) {
  &.work-dialog {
    width: min(710px, 93vw);
    max-height: 88dvh;
    padding: 20px 24px;
  }

  &.work-dialog[open] {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-heading-row,
  .section-footer,
  .section-title,
  .search,
  .versions .control-btn > .item-text:not(.paper) {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .section-heading-row,
  .versions .control-btn > .item-text:not(.paper) {
    justify-content: space-between;
  }

  .section-title {
    margin: 0;
    font-size: 16px;
  }

  .section-footer {
    justify-content: flex-end;
    padding-top: 14px;
    border-top: 1px solid var(--line);
  }

  .desc-text,
  .tip-text,
  .plan-info,
  .summary {
    margin: 0;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.75;
  }

  .desc-text[role='alert'] {
    color: var(--accent);
  }

  .search {
    flex-direction: row;
    margin: 0;
    font-size: 13px;
  }

  .search .field-input {
    flex: 1;
  }

  .plans,
  .versions {
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .plans > .content-wrap {
    display: grid;
    align-items: center;
    grid-template-columns: 80px minmax(0, 1fr) auto;
    padding: 9px;
    border-bottom: 1px solid var(--line);
    font-size: 13px;
  }

  .plans .key-text {
    font-weight: 500;
    color: var(--text-muted);
  }

  .summary {
    display: flex;
    justify-content: space-evenly;
    gap: 18px;
    padding: 10px;
    border-radius: 8px;
    background: var(--surface-sunken);
  }

  .summary .emphasis-text {
    margin-right: 4px;
    font-size: 18px;
    color: var(--text);
  }

  .versions {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(min(175px, 100%), 1fr));
  }

  .versions.is-compare {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .versions .control-btn {
    display: grid;
    gap: 5px;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    padding: 9px;
    font-size: 12px;
    text-align: left;
  }

  .versions .control-btn[aria-pressed='true'] {
    border-color: var(--text);
  }

  .versions .control-btn:disabled {
    background: var(--surface-sunken);
    opacity: 1;
  }

  .versions .key-text {
    font-weight: 500;
    color: var(--text-muted);
  }

  .paper {
    display: block;
    height: clamp(152px, 25dvh, 240px);
    overflow: hidden;
  }

  :where(.versions).is-compare .paper {
    height: clamp(170px, 40dvh, 390px);
  }

  .versions .emphasis-text,
  .versions .tip-text,
  .plans .emphasis-text {
    overflow: hidden;
    font-weight: 500;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
