<template>
  <section
    ref="overview"
    class="view--boards-overview boards-overview content-section"
  >
    <header class="overview-heading section-heading-row">
      <h1 class="view-title">作品总览</h1>
      <nav
        class="item-nav"
        aria-label="总览视图"
        @keydown="navigateChoices({ event: $event })"
      >
        <button
          v-for="section in sections"
          :key="section.id"
          class="control-btn"
          :aria-pressed="overviewMode === section.id"
          :tabindex="overviewMode === section.id ? 0 : -1"
          @click="workspaceService.openBoardsOverview(section.id)"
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
          class="control-btn"
          :disabled="state?.busy"
          @click="
            assetService.importAssets({ kind: 'artwork', familyId: undefined, role: 'reference' })
          "
        >
          <ImagePlus :size="15" />导入全局素材
        </button>
        <button
          class="primary control-btn"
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
      @quote="workspaceService.quoteLibraryTechnique"
    />
    <template v-else>
      <div class="board-filters">
        <span class="item-text"
          >{{ boards.length }} 张画布 · {{ referenceLibrary.length }} 个全局素材</span
        >
        <label class="search-field field-label">
          <Search :size="15" />
          <input
            v-model="search"
            class="field-input"
            type="search"
            aria-label="搜索画布"
            placeholder="搜索画布、分组、备注或验收"
          />
        </label>
      </div>
      <nav
        v-if="groups.length"
        class="group-filter item-nav"
        aria-label="画布分组"
      >
        <button
          class="control-btn"
          :aria-pressed="selectedGroup === undefined"
          @click="selectedGroup = undefined"
        >
          全部
        </button>
        <button
          v-for="group in groups"
          :key="group"
          class="control-btn"
          :title="group"
          :aria-pressed="selectedGroup === group"
          @click="selectedGroup = group"
        >
          {{ group }}
        </button>
        <button
          class="control-btn"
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
            class="open-board control-btn"
            :aria-label="'打开画布 ' + board.name"
            @click="workspaceService.openBoardTab(board.boardId)"
          >
            <span
              class="overview-preview item-text"
              :class="{
                'is-preview-grid': board.previews.length > 1,
                'is-two-up': board.previews.length === 2,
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
                  class="media-img"
                  :width="thumbnailSize(preview.asset)?.width"
                  :height="thumbnailSize(preview.asset)?.height"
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
                  class="preview-note item-text"
                  >{{ preview.excerpt }}</span
                >
              </template>
            </span>
            <span class="card-caption item-text">
              <strong
                class="emphasis-text"
                :title="board.name"
                >{{ board.folio ? board.folio + ' · ' : '' }}{{ board.name }}</strong
              >
              <small
                v-if="board.group"
                class="tip-text"
                :title="board.group"
                >{{ board.group }}</small
              >
            </span>
            <span
              class="card-count item-text"
              :title="board.summary"
              >{{ board.summary }}</span
            >
          </button>
          <button
            class="icon-button board-menu control-btn"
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
        <button
          class="control-btn"
          @click="resetFilters"
        >
          清除筛选
        </button>
      </div>
    </template>
    <PromptDialog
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

<script lang="ts" setup>
/** 汇总工程画布、书稿和素材，支持从总览定位到具体节点与画页。 */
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
import { computed, ref, watch } from 'vue'

import { menuService, type MenuItem } from '@/renderer/src/store/context-menu'
import { workspaceService, overviewMode, pageNumbers, tabs } from '@/renderer/src/store/workspace'
import {
  thumbnailSize,
  assetUrl,
  referenceLibrary,
  state,
  commandService,
  assetService,
} from '@/renderer/src/service/editor'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { cameraScene, findCanvasBoard, type BoardElement } from '@/shared/board/element'
import { outputAsset } from '@/renderer/src/service/agent'
import { reviewRows, reviewProgress, reviewLabels } from '@/shared/review/page-review'
import PromptDialog from '@/renderer/src/component/PromptDialog.vue'
import BlockingMap from '@/renderer/src/view/blocking/BlockingMap.vue'
import CameraPreview from '@/renderer/src/view/camera/CameraPreview.vue'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'
import TechniqueLibrary from '@/renderer/src/view/library/TechniqueLibrary.vue'
import ManuscriptOverview from '@/renderer/src/view/book/ManuscriptOverview.vue'

const sections = [
  { id: 'manuscript', label: '书稿', icon: BookOpen },
  { id: 'boards', label: '画布', icon: Frame },
  { id: 'library', label: '资料库', icon: Library },
] as const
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
const summarize = (items: BoardElement[]) => {
  let pending = 0
  let done = 0
  const stats = { pass: 0, pending: 0, reject: 0 }
  let unlinked = 0
  const pages = new Set(items.flatMap((i) => (i.kind === 'page' ? [i.pageId] : [])))
  const counts = new Map<BoardElement['kind'], number>()
  for (const item of items) {
    if (item.kind === 'review') {
      if (!item.review.pageId || !pages.has(item.review.pageId)) {
        unlinked++
      } else {
        stats[reviewProgress(item.review).status]++
      }
      continue
    }
    if (item.kind === 'text' && item.note) {
      if (item.note.done) {
        done++
      } else {
        pending++
      }
      continue
    }
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1)
  }
  const summary = [...counts].map(([kind, count]) => count + ' ' + labels[kind])
  if (done) {
    summary.push(done + ' 已处理')
  }
  if (pending) {
    summary.unshift(pending + ' 待修改')
  }
  if (unlinked) {
    summary.unshift(unlinked + ' 份待关联')
  }
  for (const key of ['pass', 'pending', 'reject'] as const) {
    if (stats[key]) {
      summary.unshift(stats[key] + ' 份' + reviewLabels[key])
    }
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
    const isInGroup =
      selectedGroup.value === undefined || (board.group ?? null) === selectedGroup.value
    return (
      isInGroup &&
      [board.name, board.group, board.folio, board.summary, ...board.notes].some((text) =>
        text?.toLowerCase().includes(query),
      )
    )
  })
})
const resetFilters = () => {
  search.value = ''
  selectedGroup.value = undefined
}
watch(groups, (names) => {
  if (selectedGroup.value && !names.includes(selectedGroup.value)) {
    selectedGroup.value = undefined
  }
})
const editing = ref<{ board: BoardCard; group: boolean }>()
const menu = (event: MouseEvent, board: BoardCard) => {
  const disabled = state.value?.busy
  const entries: MenuItem[] = [
    { label: '打开画布', icon: Frame, run: () => workspaceService.openBoardTab(board.boardId) },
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
      run: () => workspaceService.deleteBoard(id, board.name),
    })
  }
  if (event.type === 'click') {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    menuService.openAt({ x: rect.left, y: rect.bottom + 4, items: entries })
    return
  }
  menuService.open(event, entries)
}
const submit = async (value: string) => {
  if (!editing.value) {
    return
  }
  const { board, group: isGroup } = editing.value
  editing.value = undefined
  await commandService.execute({
    type: 'board.rename',
    boardId: board.boardId,
    name: isGroup ? board.name : value,
    group: isGroup ? value || null : undefined,
  })
}
const add = async () => {
  const tab = await workspaceService.createBoard()
  if (tab?.kind === 'board') {
    workspaceService.openBoardTab(tab.boardId)
  }
}
</script>

<style lang="less" scoped>
:where(.view--boards-overview) {
  &.boards-overview {
    --overview-pad: clamp(24px, 3vw, 64px);

    width: 100%;
    padding: 0 var(--overview-pad) 32px;
    overflow: auto;
    scroll-padding-top: 95px;
    background: var(--workspace);
  }

  .overview-heading,
  .overview-heading .item-nav,
  .board-actions,
  .board-filters {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .overview-heading {
    position: sticky;
    z-index: 4;
    top: 0;
    height: 76px;
    margin-bottom: 22px;
    border-bottom: 1px solid var(--line);
    background: var(--workspace);
  }

  .overview-heading .view-title {
    margin: 0 20px 0 0;
    font-size: 21px;
    letter-spacing: 0.025em;
  }

  .overview-heading .item-nav {
    gap: 2px;
  }

  .board-actions {
    margin-left: auto;
  }

  .board-actions .control-btn {
    height: 34px;
    padding-inline: 14px;
  }

  .board-filters {
    justify-content: space-between;
    margin-bottom: 18px;
    font-size: 13px;
    color: var(--text-muted);
  }

  .search-field {
    width: 248px;
    margin: 0;
  }

  .group-filter {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 18px;
  }

  .group-filter .control-btn {
    max-width: 220px;
    min-height: 28px;
    padding: 2px 12px;
    border-radius: 20px;
    background: transparent;
    overflow-wrap: anywhere;
  }

  .group-filter [aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--accent);
  }

  .overview-heading .item-nav .control-btn {
    min-height: 35px;
    padding-inline: 14px;
    border: 0;
    background: transparent;
    font-size: 13px;
    color: var(--text-muted);
  }

  .overview-heading .item-nav .control-btn:hover {
    background: var(--surface);
    color: var(--text);
  }

  .overview-heading .item-nav .control-btn[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .boards-grid {
    display: grid;
    gap: 18px;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  }

  .overview-card {
    position: relative;
    min-width: 0;
  }

  .open-board {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    width: 100%;
    padding: 0;
    overflow: hidden;
    border-radius: 11px;
    background: var(--surface);
    text-align: left;
  }

  .overview-card:hover .open-board {
    border-color: var(--line-strong);
    background: var(--surface-raised);
  }

  .board-menu {
    position: absolute;
    right: 10px;
    bottom: 31px;
    color: var(--text-muted);
  }

  .overview-preview {
    display: grid;
    gap: 6px;
    place-items: center;
    contain: size;
    min-height: 0;
    aspect-ratio: 16/9;
    padding: 14px;
    overflow: hidden;
    border-bottom: 1px solid var(--line);
    background: radial-gradient(#fff2 0.8px, transparent 1px) 0 0 / 16px 16px #1b1b20;
    color: #827e8b;
  }

  :where(.overview-preview).is-preview-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: repeat(2, minmax(0, 1fr));
  }

  :where(.overview-preview).is-two-up {
    grid-template-rows: minmax(0, 1fr);
  }

  .overview-preview .media-img,
  .overview-preview > :where(.vector-img, .lucide):not(.lucide) {
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
    object-fit: contain;
    transition: transform 220ms var(--ease-out);
  }

  .open-board:hover :is(.media-img, :where(.vector-img, .lucide)) {
    transform: scale(1.04);
  }

  .preview-note {
    min-width: 0;
    max-height: 100%;
    padding: 6px;
    overflow: hidden;
    background: var(--surface-raised);
    color: var(--text-muted);
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  .card-caption {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 42px 5px 14px;
    font-size: 14px;
  }

  .card-caption .emphasis-text,
  .card-caption .tip-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .card-caption .tip-text {
    padding: 2px 7px;
    border-radius: 12px;
    background: var(--surface-raised);
    color: var(--text-muted);
  }

  .card-count {
    padding: 0 14px 14px;
    overflow: hidden;
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
