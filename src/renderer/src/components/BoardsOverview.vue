<script setup lang="ts">
import {
  Plus,
  BookOpen,
  Ellipsis,
  Folder,
  Frame,
  ImagePlus,
  Library,
  Pencil,
  Search,
  Trash2,
  PanelsTopLeft,
} from 'lucide-vue-next'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import BlockingMap from '../board/BlockingMap.vue'
import CameraPreview from '../board/CameraPreview.vue'
import { cameraScene } from '../../../shared/board'
import { computed, ref, watch } from 'vue'
import { findCanvasBoard, type BoardElement } from '../../../shared/board'
import { assetUrl, execute, importAssets, referenceLibrary, state } from '../editor'
import { contextMenu, openMenu, type MenuItem } from '../context-menu'
import {
  createBoard,
  deleteBoard,
  openBoardTab,
  quoteLibraryTechnique,
  overviewMode,
  pageNumbers,
  tabs,
} from '../session'
import { outputAsset } from '../board/nai-v5'
import TechniqueLibrary from './TechniqueLibrary.vue'
import ManuscriptOverview from './ManuscriptOverview.vue'
import PromptModal from './PromptModal.vue'

const sections = [
  { id: 'manuscript', label: '书稿', icon: BookOpen },
  { id: 'boards', label: '画布', icon: Frame },
  { id: 'library', label: '资料库', icon: Library },
] as const
import { reviewRows, reviewProgress, reviewLabels } from '../../../shared/page-review'
const search = ref('')
const overview = ref<HTMLElement>()
watch(overviewMode, () => overview.value?.scrollTo(0, 0))
const selectedGroup = ref<string | null>()
const labels = {
  blocking: '站位图',
  camera: '3D 镜头',
  review: '验收单',
  portal: '联动',
  page: '构图',
  'nai-v5': 'V5 生图',
  'gpt-image': 'GPT 生图',
  image: '图片',
  text: '文字',
} as const
function summarize(items: BoardElement[]) {
  let pending = 0
  let done = 0
  const stats = { pass: 0, pending: 0, reject: 0 }
  let unlinked = 0
  const pages = new Set(items.flatMap((i) => (i.kind === 'page' ? [i.pageId] : [])))
  const counts = new Map<BoardElement['kind'], number>()
  for (const item of items) {
    if (item.kind === 'review') {
      if (!item.review.pageId || !pages.has(item.review.pageId)) unlinked++
      else stats[reviewProgress(item.review).status]++
      continue
    }
    if (item.kind === 'text' && item.note) {
      if (item.note.done) done++
      else pending++
      continue
    }
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1)
  }
  const summary = [...counts].map(([kind, count]) => count + ' ' + labels[kind])
  if (done) summary.push(done + ' 已处理')
  if (pending) summary.unshift(pending + ' 待修改')
  if (unlinked) summary.unshift(unlinked + ' 份待关联')
  for (const key of ['pass', 'pending', 'reject'] as const) {
    if (stats[key]) summary.unshift(stats[key] + ' 份' + reviewLabels[key])
  }
  return summary.join(' · ') || '空画布'
}
const boards = computed(() =>
  tabs.value
    .filter((tab) => tab.kind === 'board')
    .map((tab) => {
      const project = state.value!.project
      const board = findCanvasBoard(project, tab.boardId)
      const items = board?.items ?? []
      const home = board?.homePageId
      const formal = home && items.find((i) => i.kind === 'page' && i.pageId === home)
      const previews = (formal ? [formal] : items)
        .map((item) => ({
          id: item.id,
          asset: outputAsset(item),
          layout: item.kind === 'blocking' ? item.layout : undefined,
          shot: item.kind === 'camera' ? cameraScene(project, item) : undefined,
          excerpt: item.kind === 'text' ? item.text.trim().slice(0, 100) : undefined,
          page:
            item.kind === 'page'
              ? project.pages.find((page) => page.id === item.pageId)
              : undefined,
        }))
        .filter(
          (preview) =>
            preview.asset || preview.page || preview.excerpt || preview.layout || preview.shot,
        )
        .slice(0, 4)
      return {
        ...tab,
        position: home ? pageNumbers.value.get(home)?.start : undefined,
        group: board?.group,
        summary: summarize(items),
        notes: items.flatMap((i) => {
          if (i.kind === 'review')
            return [
              '验收单',
              i.title,
              ...reviewRows(i.review).flatMap((row) => [
                row.label + ' ' + reviewLabels[row.status],
                row.reason,
              ]),
            ]
          return i.kind === 'text' && i.note ? [i.title, i.text] : []
        }),
        previews,
      }
    })
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)),
)
type BoardCard = (typeof boards.value)[number]
const groups = computed(() => [
  ...new Set(boards.value.map((board) => board.group).filter((group): group is string => !!group)),
])
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  return boards.value.filter((board) => {
    const inGroup =
      selectedGroup.value === undefined || (board.group ?? null) === selectedGroup.value
    return (
      inGroup &&
      [board.name, board.group, board.folio, board.summary, ...board.notes].some((text) =>
        text?.toLowerCase().includes(query),
      )
    )
  })
})
function resetFilters() {
  search.value = ''
  selectedGroup.value = undefined
}
watch(groups, (names) => {
  if (selectedGroup.value && !names.includes(selectedGroup.value)) {
    selectedGroup.value = undefined
  }
})
const editing = ref<{ board: BoardCard; group: boolean }>()
function menu(event: MouseEvent, board: BoardCard) {
  const disabled = state.value?.busy
  const entries: MenuItem[] = [
    { label: '打开画布', icon: Frame, run: () => openBoardTab(board.boardId) },
    {
      label: '重命名',
      icon: Pencil,
      disabled,
      run: () => {
        editing.value = { board, group: false }
      },
    },
    {
      label: '设置分组…',
      icon: Folder,
      disabled,
      run: () => {
        editing.value = { board, group: true }
      },
    },
  ]
  const id = board.boardId
  if (id) {
    entries.push({
      label: '删除画布',
      icon: Trash2,
      dividerBefore: true,
      danger: true,
      disabled,
      run: () => deleteBoard(id, board.name),
    })
  }
  if (event.type === 'click') {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    contextMenu.value = { x: rect.left, y: rect.bottom + 4, items: entries }
    return
  }
  openMenu(event, entries)
}
async function submit(value: string) {
  if (!editing.value) {
    return
  }
  const { board, group } = editing.value
  editing.value = undefined
  await execute({
    type: 'board.rename',
    boardId: board.boardId,
    name: group ? board.name : value,
    group: group ? value || null : undefined,
  })
}
async function add() {
  const tab = await createBoard()
  if (tab?.kind === 'board') {
    openBoardTab(tab.boardId)
  }
}
</script>
<template>
  <section
    ref="overview"
    class="boards-overview"
  >
    <header class="overview-heading">
      <h1>作品总览</h1>
      <nav aria-label="总览视图">
        <button
          v-for="section in sections"
          :key="section.id"
          :aria-pressed="overviewMode === section.id"
          @click="overviewMode = section.id"
        >
          <component
            :is="section.icon"
            :size="16"
          />
          {{ section.label }}
        </button>
      </nav>
      <div
        v-if="overviewMode === 'boards'"
        class="board-actions"
      >
        <button
          :disabled="state?.busy"
          @click="importAssets('artwork', undefined, 'reference')"
        >
          <ImagePlus :size="15" />导入全局素材
        </button>
        <button
          class="primary"
          :disabled="state?.busy"
          @click="add"
        >
          <Plus :size="16" />新建画布
        </button>
      </div>
    </header>
    <ManuscriptOverview v-if="overviewMode === 'manuscript'" />
    <TechniqueLibrary
      v-else-if="overviewMode === 'library'"
      @quote="quoteLibraryTechnique"
    />
    <template v-else>
      <div class="board-filters">
        <span>{{ boards.length }} 张画布 · {{ referenceLibrary.length }} 个全局素材</span>
        <label class="search-field">
          <Search :size="15" />
          <input
            v-model="search"
            type="search"
            aria-label="搜索画布"
            placeholder="搜索画布、分组、备注或验收"
          />
        </label>
      </div>
      <nav
        v-if="groups.length"
        class="group-filter"
        aria-label="画布分组"
      >
        <button
          :aria-pressed="selectedGroup === undefined"
          @click="selectedGroup = undefined"
        >
          全部
        </button>
        <button
          v-for="group in groups"
          :key="group"
          :title="group"
          :aria-pressed="selectedGroup === group"
          @click="selectedGroup = group"
        >
          {{ group }}
        </button>
        <button
          :aria-pressed="selectedGroup === null"
          @click="selectedGroup = null"
        >
          未分组
        </button>
      </nav>
      <div
        v-if="filtered.length"
        class="boards-grid"
      >
        <article
          v-for="board in filtered"
          :key="board.id"
          class="overview-card"
          @contextmenu.stop="menu($event, board)"
        >
          <button
            class="open-board"
            :aria-label="'打开画布 ' + board.name"
            @click="openBoardTab(board.boardId)"
          >
            <span
              class="overview-preview"
              :class="{
                'preview-grid': board.previews.length > 1,
                'two-up': board.previews.length === 2,
              }"
            >
              <PanelsTopLeft
                v-if="!board.previews.length"
                :size="36"
                :stroke-width="1.25"
              />
              <template
                v-for="preview in board.previews"
                :key="preview.id"
              >
                <img
                  v-if="preview.asset"
                  :src="assetUrl(preview.asset)"
                  alt=""
                  loading="lazy"
                />
                <CameraPreview
                  v-else-if="preview.shot"
                  :scene="preview.shot"
                />
                <BlockingMap
                  v-else-if="preview.layout"
                  :layout="preview.layout"
                />
                <ManuscriptThumbnail
                  v-else-if="preview.page && state"
                  :page="preview.page"
                  :assets="state.project.assets"
                  storyboard-guides
                />
                <span
                  v-else
                  class="preview-note"
                  >{{ preview.excerpt }}</span
                >
              </template>
            </span>
            <span class="card-caption">
              <strong :title="board.name"
                >{{ board.folio ? board.folio + ' · ' : '' }}{{ board.name }}</strong
              >
              <small
                v-if="board.group"
                :title="board.group"
                >{{ board.group }}</small
              >
            </span>
            <span
              class="card-count"
              :title="board.summary"
              >{{ board.summary }}</span
            >
          </button>
          <button
            class="icon-button board-menu"
            :aria-label="board.name + '的画布操作'"
            aria-haspopup="menu"
            @click="menu($event, board)"
          >
            <Ellipsis :size="17" />
          </button>
        </article>
      </div>
      <div
        v-else
        class="empty-state"
        role="status"
      >
        <Search :size="24" />
        没有匹配的画布
        <button @click="resetFilters">清除筛选</button>
      </div>
    </template>
    <PromptModal
      v-if="editing"
      :title="editing.group ? '设置分组' : '重命名画布'"
      :label="editing.group ? '分组名（留空移除）' : '画布名称'"
      :initial-value="editing.group ? (editing.board.group ?? '') : editing.board.name"
      :max-length="editing.group ? 60 : 100"
      :allow-empty="editing.group"
      @close="editing = undefined"
      @submit="submit"
    />
  </section>
</template>
<style scoped lang="less">
.boards-overview {
  --overview-pad: clamp(24px, 3vw, 64px);

  width: 100%;
  overflow: auto;
  padding: 0 var(--overview-pad) 32px;
  scroll-padding-top: 95px;
  background: var(--workspace);
}

.overview-heading,
.overview-heading nav,
.board-actions,
.board-filters {
  display: flex;
  gap: 10px;
  align-items: center;
}

.overview-heading {
  position: sticky;
  top: 0;
  z-index: 4;
  height: 76px;
  margin-bottom: 22px;
  border-bottom: 1px solid var(--line);
  background: var(--workspace);
}

.overview-heading h1 {
  margin: 0 20px 0 0;
  font-size: 21px;
  letter-spacing: 0.025em;
}

.overview-heading nav {
  gap: 2px;
}

.board-actions {
  margin-left: auto;
}

.board-actions button {
  height: 34px;
  padding-inline: 14px;
}

.board-filters {
  justify-content: space-between;
  color: var(--text-muted);
  font-size: 13px;
  margin-bottom: 18px;
}

.search-field {
  margin: 0;
  width: 248px;
}

.group-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 18px;
}

.group-filter button {
  max-width: 220px;
  overflow-wrap: anywhere;
  min-height: 28px;
  padding: 2px 12px;
  border-radius: 20px;
  background: transparent;
}

.group-filter [aria-pressed='true'] {
  background: var(--surface-raised);
  color: var(--accent);
}

.overview-heading nav button {
  min-height: 35px;
  padding-inline: 14px;
  color: var(--text-muted);
  font-size: 13px;
  background: transparent;
  border: 0;
}

.overview-heading nav button:hover {
  color: var(--text);
  background: var(--surface);
}

.overview-heading nav button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-soft);
}

.boards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 18px;
}

.overview-card {
  position: relative;
  min-width: 0;
}

.open-board {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  padding: 0;
  overflow: hidden;
  text-align: left;
  background: var(--surface);
  border-radius: 11px;
}

.overview-card:hover .open-board {
  border-color: var(--line-strong);
  background: var(--surface-raised);
}

.board-menu {
  position: absolute;
  bottom: 31px;
  right: 10px;
  color: var(--text-muted);
}

.overview-preview {
  display: grid;
  place-items: center;
  gap: 6px;
  min-height: 0;
  contain: size;
  overflow: hidden;
  aspect-ratio: 16/9;
  border-bottom: 1px solid var(--line);
  padding: 14px;
  background: radial-gradient(#fff2 0.8px, transparent 1px) 0 0 / 16px 16px #1b1b20;
  color: #827e8b;
}

.preview-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: repeat(2, minmax(0, 1fr));
}

.two-up {
  grid-template-rows: minmax(0, 1fr);
}

.overview-preview img,
.overview-preview > svg:not(.lucide) {
  width: 100%;
  height: 100%;
  min-height: 0;
  min-width: 0;
  object-fit: contain;
  transition: transform 220ms var(--ease-out);
}

.open-board:hover :is(img, svg) {
  transform: scale(1.04);
}

.preview-note {
  min-width: 0;
  max-height: 100%;
  overflow: hidden;
  padding: 6px;
  line-height: 1.6;
  background: var(--surface-raised);
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.card-caption {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 14px 42px 5px 14px;
  font-size: 14px;
}

.card-caption strong,
.card-caption small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-caption small {
  padding: 2px 7px;
  color: var(--text-muted);
  border-radius: 12px;
  background: var(--surface-raised);
}

.card-count {
  padding: 0 14px 14px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
