<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { findCanvasBoard, type BoardElement } from '../../../shared/board'
import { assetUrl, execute, importAssets, referenceLibrary, state } from '../editor'
import { openMenu, type MenuItem } from '../context-menu'
import {
  createBoard,
  deleteBoard,
  openBoardTab,
  quoteLibraryTechnique,
  overviewMode,
  tabs,
} from '../session'
import { outputAsset } from '../board/nai-v5'
import TechniqueLibrary from './TechniqueLibrary.vue'
import ManuscriptOverview from './ManuscriptOverview.vue'
import PromptModal from './PromptModal.vue'

const selectedGroup = ref<string | null>()
const labels = {
  page: '构图',
  'nai-v5': 'V5 生图',
  'gpt-image': 'GPT 生图',
  image: '图片',
  text: '文字',
} as const
function summarize(items: BoardElement[]) {
  const counts = new Map<BoardElement['kind'], number>()
  for (const item of items) {
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1)
  }
  return [...counts].map(([kind, count]) => count + ' ' + labels[kind]).join(' · ') || '空画布'
}
const boards = computed(() =>
  tabs.value
    .filter((tab) => tab.kind === 'board')
    .map((tab) => {
      const project = state.value!.project
      const board = findCanvasBoard(project, tab.boardId)
      const items = board?.items ?? []
      const previews = items
        .map((item) => ({
          id: item.id,
          asset: outputAsset(item),
          page:
            item.kind === 'page'
              ? project.pages.find((page) => page.id === item.pageId)
              : undefined,
        }))
        .filter((preview) => preview.asset || preview.page)
        .slice(0, 4)
      return { ...tab, group: board?.group, summary: summarize(items), previews }
    }),
)
type BoardCard = (typeof boards.value)[number]
const groups = computed(() => [
  ...new Set(boards.value.map((board) => board.group).filter((group): group is string => !!group)),
])
const filtered = computed(() =>
  boards.value.filter(
    (board) => selectedGroup.value === undefined || (board.group ?? null) === selectedGroup.value,
  ),
)
watch(groups, (names) => {
  if (selectedGroup.value && !names.includes(selectedGroup.value)) {
    selectedGroup.value = undefined
  }
})
const editing = ref<{ board: BoardCard; group: boolean }>()
function menu(event: MouseEvent, board: BoardCard) {
  const disabled = state.value?.busy
  const entries: MenuItem[] = [
    { label: '打开画布', run: () => openBoardTab(board.boardId) },
    {
      label: '重命名',
      disabled,
      run: () => {
        editing.value = { board, group: false }
      },
    },
    {
      label: '设置分组…',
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
      dividerBefore: true,
      danger: true,
      disabled,
      run: () => deleteBoard(id, board.name),
    })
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
  <section class="boards-overview">
    <header class="overview-heading">
      <h1>总览</h1>
      <nav
        class="segmented"
        aria-label="总览视图"
      >
        <button
          :aria-pressed="overviewMode === 'boards'"
          @click="overviewMode = 'boards'"
        >
          画布
        </button>
        <button
          :aria-pressed="overviewMode === 'manuscript'"
          @click="overviewMode = 'manuscript'"
        >
          书稿
        </button>
        <button
          :aria-pressed="overviewMode === 'library'"
          @click="overviewMode = 'library'"
        >
          资料库
        </button>
      </nav>
      <span v-if="overviewMode === 'boards'"
        >{{ boards.length }} 张画布 · {{ referenceLibrary.length }} 个全局素材</span
      >
      <button
        v-if="overviewMode === 'boards'"
        :disabled="state?.busy"
        @click="importAssets('artwork', undefined, 'reference')"
      >
        导入全局素材
      </button>
    </header>
    <ManuscriptOverview v-if="overviewMode === 'manuscript'" />
    <TechniqueLibrary
      v-else-if="overviewMode === 'library'"
      @quote="quoteLibraryTechnique"
    />
    <template v-else>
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
      <div class="boards-grid">
        <button
          v-for="board in filtered"
          :key="board.id"
          class="overview-card"
          @click="openBoardTab(board.boardId)"
          @contextmenu.stop="menu($event, board)"
        >
          <span
            class="overview-preview"
            :class="{ 'preview-grid': board.previews.length > 1 }"
          >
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
              <svg
                v-else-if="preview.page"
                :viewBox="'0 0 ' + preview.page.width + ' ' + preview.page.height"
                aria-hidden="true"
              >
                <rect
                  width="100%"
                  height="100%"
                  fill="#bbbac0"
                />
                <rect
                  v-for="layer in preview.page.layers.filter(
                    (layer) => layer.kind === 'panel' && layer.visible,
                  )"
                  :key="layer.id"
                  :x="layer.x"
                  :y="layer.y"
                  :width="layer.width"
                  :height="layer.height"
                  fill="#e0dfe2"
                  stroke="#424047"
                  stroke-width="6"
                />
              </svg>
            </template>
          </span>
          <span class="card-caption"
            ><strong>{{ board.name }}</strong
            ><small v-if="board.group">{{ board.group }}</small></span
          >
          <span class="card-count">{{ board.summary }}</span>
        </button>
        <button
          class="create-board"
          aria-label="新建画布"
          data-tooltip="新建画布"
          :disabled="state?.busy"
          @click="add"
        >
          <Plus
            :size="28"
            :stroke-width="1.5"
          />
        </button>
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
  width: 100%;
  overflow: auto;
  padding: 20px 28px 32px;
}

.overview-heading {
  display: flex;
  gap: 14px;
  align-items: baseline;
  flex-wrap: wrap;
}

.overview-heading h1 {
  font-size: 22px;
}

.overview-heading span,
.card-count {
  color: var(--text-muted);
  font-size: 12px;
}

.overview-heading > button {
  margin-left: auto;
}

.group-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 12px 0 0;
}

.group-filter button {
  min-height: 26px;
  padding: 2px 12px;
  border-radius: 20px;
  background: transparent;
}

.group-filter [aria-pressed='true'] {
  background: var(--surface-raised);
  color: var(--accent);
}

.boards-grid {
  margin-top: 14px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(215px, 1fr));
  gap: 16px;
}

.overview-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 0;
  overflow: hidden;
  padding: 0;
  text-align: left;
  background: var(--surface);
  border-radius: 10px;
}

.overview-preview {
  display: grid;
  gap: 3px;
  width: 100%;
  min-height: 0;
  flex: none;
  contain: size;
  overflow: hidden;
  aspect-ratio: 16/9;
  border-bottom: 1px solid var(--line);
  padding: 10px;
  background-color: #191a1d;
  background-image: radial-gradient(#fff2 1px, transparent 1px);
  background-size: 12px 12px;
}

.preview-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: minmax(0, 1fr);
}

.overview-preview img,
.overview-preview svg {
  max-width: 100%;
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
}

.card-caption {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 12px 12px 4px;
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
  padding: 0 12px 12px;
}

.create-board {
  min-height: 144px;
  border-radius: 10px;
  border-style: dashed;
  color: var(--text-muted);
  background: transparent;
}

.create-board:hover {
  color: var(--text);
  border-color: var(--accent);
  background: var(--surface);
}
</style>
