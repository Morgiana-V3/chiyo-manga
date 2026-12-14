<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Layers, Search, X } from 'lucide-vue-next'
import { folioLabel } from '../../../shared/book-spreads'
import {
  isAdoptedPage,
  publicationPages,
  pageVariants,
  type Page,
  type Project,
} from '../../../shared/model'
import { pageBoardPlan } from '../../../shared/page-workspaces'
import { execute, error, notifyUndo, state } from '../editor'
import { pagePlacement } from '../session'
import { useAnimatedDialog } from '../backdrop-close'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
const props = defineProps<{ project: Project; mode: 'organize' | 'assign'; slotId?: string }>()
const emit = defineEmits<{ close: []; selected: [id: string] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const busy = ref(false)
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
  const current = slot.value && pagePlacement(slot.value.page.id)
  const drafts = props.project.pages.filter((p) => !p.variantGroupId && !isAdoptedPage(p))
  function local(page: Page) {
    const place = pagePlacement(page.id)
    return !!(current && place && place.boardId === current.boardId)
  }
  const pages = [
    ...alternatives.sort((a, b) => Number(isAdoptedPage(b)) - Number(isAdoptedPage(a))),
    ...drafts.sort((a, b) => Number(local(b)) - Number(local(a))),
  ]
  return pages.map((page) => ({
    page,
    board: pagePlacement(page.id)?.name,
    title: pagePlacement(page.id)?.title,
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
function stateText(page: Page) {
  if (isAdoptedPage(page)) return '当前正稿'
  return page.variantGroupId ? '本页备选' : '独立草稿'
}
async function apply() {
  if (busy.value || state.value?.busy || state.value?.project.id !== original) return
  const page = pick.value?.page
  if (props.mode === 'assign' && !page) return
  busy.value = true
  try {
    if (page) {
      await execute(
        props.slotId
          ? { type: 'page.assign', pageId: page.id, slotId: props.slotId }
          : { type: 'page.adopt-variant', pageId: page.id },
        revision,
      )
    } else {
      await execute(
        { type: 'board.organize-pages', pageIds: props.slotId ? [props.slotId] : undefined },
        revision,
      )
    }
    if (error.value) {
      failure.value = error.value
      return
    }
    const message = props.slotId ? '已替换正稿，原版留作备选' : '已加入书稿'
    notifyUndo(page ? message : '已按页整理画布和镜头配方')
    close(() => {
      emit('close')
      if (page) emit('selected', page.id)
    })
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="work-dialog"
    :aria-label="mode === 'organize' ? '按页整理画布' : '选用画布页面'"
    @cancel.prevent="!busy && close()"
    @keydown.stop
  >
    <header>
      <h2>
        <Layers :size="17" />{{
          mode === 'organize'
            ? '按页整理画布'
            : slotId
              ? '为 ' + label + ' 选用页面'
              : '从画布加入书稿'
        }}
      </h2>
      <button
        type="button"
        class="icon-button"
        aria-label="关闭"
        :disabled="busy"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </header>
    <template v-if="mode === 'organize'">
      <p v-if="plan.pending.length">
        每个正式页使用一张画布，备选版本放在同一处。镜头配方、同组素材和用到的工作图跟着页面走。全局素材和未绑定的独立素材留在原处。
      </p>
      <p v-else>页面与镜头已整理到各自的画布。</p>
      <div class="summary">
        <div>
          <strong>{{ plan.rows.length }}</strong> 正式页
        </div>
        <div>
          <strong>{{ plan.create }}</strong> 新增画布
        </div>
        <div>
          <strong>{{ plan.recipes }}</strong> 移动镜头
        </div>
      </div>
      <div class="plans">
        <div
          v-for="row in plan.pending"
          :key="row.page.id"
        >
          <b>{{ folioLabel(row.start, row.end) }}</b
          ><strong>{{ row.page.name }}</strong>
          <span class="plan-info"
            >{{ row.versions.length }} 版 · {{ row.home ? '沿用画布' : '新画布' }}</span
          >
        </div>
      </div>
      <p>书稿顺序与页面内容不变。原画布上的节点位置和分组会调整，可一次撤销。</p>
    </template>
    <template v-else>
      <p>
        {{
          slotId
            ? '选择本页备选或其他画布的独立草稿。原正稿会留作备选，章节和书稿位置保留。'
            : '将独立草稿加入书稿，之后可拖动页卡调整顺序。'
        }}
      </p>
      <label
        v-if="candidates.length > 1"
        class="search"
        ><Search :size="15" /><input
          v-model="query"
          type="search"
          aria-label="搜索画布、节点或页面"
          placeholder="搜索画布、节点或页面"
      /></label>
      <div
        class="versions"
        :class="{ compare: results.length <= 2 }"
      >
        <button
          v-for="r in results"
          :key="r.page.id"
          type="button"
          :aria-pressed="selected === r.page.id"
          :disabled="r.formal || r.blocked || busy"
          @click="selected = r.page.id"
        >
          <span class="paper"
            ><ManuscriptThumbnail
              :page="r.page"
              :assets="project.assets"
          /></span>
          <span
            ><b>{{
              r.blocked ? '封面仅可用单页' : stateText(r.page) + (r.page.spread ? ' · 跨页' : '')
            }}</b
            ><Check
              v-if="selected === r.page.id"
              :size="15"
          /></span>
          <strong :title="r.page.name">{{ r.title || r.page.name }}</strong
          ><small :title="r.board">{{ r.board ?? '尚未放入画布' }}</small>
        </button>
      </div>
      <p
        v-if="slot && pick && !!slot.page.spread !== !!pick.page.spread"
        role="status"
      >
        {{ pick.page.spread ? '改为跨页，后续页码会加 1。' : '改为单页，后续页码会减 1。' }}
      </p>
      <p
        v-if="!results.some((r) => !r.formal)"
        class="empty"
      >
        {{
          query ? '未找到可选方案' : '暂无其他版本。右键点击画布上的漫画页，选择「复制为备选」。'
        }}
      </p>
    </template>
    <p
      v-if="failure"
      role="alert"
    >
      {{ failure }}
    </p>
    <footer>
      <button
        type="button"
        :disabled="busy"
        @click="close()"
      >
        取消
      </button>
      <button
        type="button"
        class="primary"
        :disabled="busy || (mode === 'organize' ? !plan.pending.length : !pick)"
        @click="apply"
      >
        {{ mode === 'organize' ? '整理画布' : slotId ? '设为 ' + label + ' 正稿' : '加入书稿' }}
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.work-dialog {
  width: min(710px, 93vw);
  padding: 20px 24px;
  max-height: 88dvh;
}

.work-dialog[open] {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

header,
footer,
h2,
.search,
.versions button > span:not(.paper) {
  display: flex;
  align-items: center;
  gap: 10px;
}

header,
.versions button > span:not(.paper) {
  justify-content: space-between;
}

h2 {
  font-size: 16px;
  margin: 0;
}

footer {
  justify-content: flex-end;
  border-top: 1px solid var(--line);
  padding-top: 14px;
}

p,
small,
.plan-info,
.summary {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.75;
  margin: 0;
}

p[role='alert'] {
  color: var(--accent);
}

.search {
  flex-direction: row;
  font-size: 13px;
  margin: 0;
}

.search input {
  flex: 1;
}

.plans,
.versions {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.plans > div {
  display: grid;
  align-items: center;
  grid-template-columns: 80px minmax(0, 1fr) auto;
  border-bottom: 1px solid var(--line);
  padding: 9px;
  font-size: 13px;
}

.plans b {
  color: var(--text-muted);
  font-weight: 500;
}

.summary {
  display: flex;
  gap: 18px;
  justify-content: space-evenly;
  background: var(--surface-sunken);
  border-radius: 8px;
  padding: 10px;
}

.summary strong {
  font-size: 18px;
  color: var(--text);
  margin-right: 4px;
}

.versions {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(175px, 100%), 1fr));
  gap: 12px;
}

.versions.compare {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.versions button {
  display: grid;
  text-align: left;
  gap: 5px;
  padding: 9px;
  font-size: 12px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}

.versions button[aria-pressed='true'] {
  border-color: var(--text);
}

.versions button:disabled {
  opacity: 1;
  background: var(--surface-sunken);
}

.versions b {
  color: var(--text-muted);
  font-weight: 500;
}

.paper {
  height: clamp(152px, 25dvh, 240px);
  display: block;
  overflow: hidden;
}

.compare .paper {
  height: clamp(170px, 40dvh, 390px);
}

.versions strong,
.versions small,
.plans strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 500;
}
</style>
