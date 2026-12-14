<script setup lang="ts">
import { panelProgress, panelReviewProgress } from '../../../shared/preflight'
import { checkManuscript } from '../../../shared/book-checks'
import BookCheckList from './BookCheckList.vue'
import { layoutBalloonText } from '../balloon-text'
import { ensureFont } from '../font-loader'
import { computed, nextTick, ref, watch } from 'vue'
import {
  ChevronDown,
  Folders,
  Ellipsis,
  Plus,
  BookOpen,
  Bookmark,
  Clapperboard,
  Download,
  Upload,
  BookOpenCheck,
  MessageSquareText,
  ScanText,
  ScrollText,
} from 'lucide-vue-next'
import { contextMenu, type MenuItem } from '../context-menu'
import {
  manuscriptPageRows,
  isAdoptedPage,
  pageVariants,
  maxBookPages,
  maxPageVersions,
  type Page,
} from '../../../shared/model'
import PageWorkspaceDialog from './PageWorkspaceDialog.vue'
import {
  blankBookPage,
  bookLayout,
  defaultBinding,
  folioLabel,
  bookPaperSize,
} from '../../../shared/book-spreads'
import {
  adoptPageVariant,
  duplicatePageVariant,
  error,
  execute,
  manuscriptExportFormat,
  importDraftPage,
  notifyUndo,
  state,
} from '../editor'
import {
  locateComposition,
  pagePlacement,
  placeBookSpread,
  requestedStoryBatch,
  openBoardTab,
} from '../session'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import ManuscriptLettering from './ManuscriptLettering.vue'
import { letteringDrafts, review } from '../lettering-session'
import PromptModal from './PromptModal.vue'
import StoryBatchDialog from './StoryBatchDialog.vue'
import PsdImport from './PsdImport.vue'
import AppSelect from './AppSelect.vue'
import { artworkPages } from '../../../shared/artwork-pages'
import { isReference } from '../../../shared/draft-studio'
import { isBlankPage } from '../../../shared/model'
import { assetUrl, importAssets, page as activePage } from '../editor'

const project = computed(() => state.value?.project)
const pageDialog = ref<{ mode: 'organize' | 'assign'; slotId?: string }>()
const canAppend = computed(
  () =>
    formalPages.value.length < maxBookPages && (project.value?.pages.length ?? 0) < maxPageVersions,
)
const hasDrafts = computed(() =>
  project.value?.pages.some((p) => !isAdoptedPage(p) && !p.variantGroupId),
)
const storyAnchorPage = ref<Page>()
const chapterEdit = ref<{ page: Page; revision: number }>()
async function changeChapter(page: Page, revision: number, chapter: Page['chapter']) {
  await execute({ type: 'page.update', pageId: page.id, patch: { chapter } }, revision)
}
async function saveChapter(title: string) {
  const edit = chapterEdit.value
  chapterEdit.value = undefined
  if (edit) await changeChapter(edit.page, edit.revision, title ? { title } : null)
}
watch(
  () => project.value?.id,
  () => {
    storyAnchorPage.value = undefined
    pageDialog.value = undefined
    chapterEdit.value = undefined
  },
)
const checking = ref(false)
const showIssues = ref(false)
const psdImport = ref<InstanceType<typeof PsdImport>>()
const results = computed(() =>
  project.value && showIssues.value ? checkManuscript(project.value, layoutBalloonText) : [],
)
async function checkBook() {
  checking.value = true
  try {
    await Promise.all((project.value?.fonts ?? []).map(ensureFont))
    showIssues.value = true
  } catch (e) {
    error.value = String(e)
  } finally {
    checking.value = false
  }
}
const binding = computed(() => project.value?.binding ?? defaultBinding)
const layout = computed(() => project.value && bookLayout(project.value))
const formalPages = computed(() => layout.value?.pages.map(({ page }) => page) ?? [])
const view = ref<'single' | 'spread' | 'variants'>('single')
function selectView(mode: typeof view.value) {
  review.open = false
  view.value = mode
}
const showStoryboardGuides = ref(true)
const hasStoryboardGuides = computed(() =>
  project.value?.pages.some((page) =>
    page.layers.some((layer) => layer.storyboardTechniques?.length),
  ),
)
const spreads = computed(() => {
  return (
    layout.value?.spreads.map((group) => {
      const [left, right] = group.slots
      const pageIds: [string, string] | undefined =
        left && right ? [left.page.id, right.page.id] : undefined
      let label = folioLabel(group.start, group.end)
      if (group.native) {
        label += ' · 跨页'
      } else if (group.start === 1 && binding.value.firstPageSingle) {
        label = '封面/首页 P1'
      }
      return { ...group, pageIds, label }
    }) ?? []
  )
})
const variants = computed(() =>
  project.value ? manuscriptPageRows(project.value).filter(({ page }) => !isAdoptedPage(page)) : [],
)
const visibleRows = computed(() =>
  (view.value === 'variants'
    ? variants.value
    : (layout.value?.pages.map(({ page, start, end }) => ({ page, number: start, end })) ?? [])
  ).map((row) => ({ ...row, progress: panelReviewProgress(row.page) })),
)
function rowLabel(start: number, end: number) {
  if (!start) {
    return '独立备选'
  }
  const range = folioLabel(start, end)
  return view.value === 'variants' ? range + ' 的备选' : range
}
watch(variants, (rows) => {
  if (!rows.length && view.value === 'variants') view.value = 'single'
})
const grid = ref<HTMLElement>()
async function revealPage(id: string, mode: 'single' | 'variants') {
  selectView(mode)
  await nextTick()
  const button = grid.value?.querySelector<HTMLButtonElement>(
    `[data-page-id="${CSS.escape(id)}"] .thumb`,
  )
  button?.focus({ preventScroll: true })
  button?.scrollIntoView({ block: 'nearest' })
}
const draggedId = ref('')
const dropTarget = ref<{ id: string; side: 'before' | 'after' }>()
const inserting = ref(false)
const anchor = ref<Page>()
const projectId = ref('')
function openBatch() {
  anchor.value = activePage.value
  if (!anchor.value || !project.value) return
  projectId.value = project.value.id
  useBlank.value = isBlankPage(anchor.value)
  ids.value = []
  message.value = ''
  inserting.value = true
}
const paper = ref<'source' | 'page'>('source')
const useBlank = ref(false)
const ids = ref<string[]>([])
const busy = ref(false)
const works = computed(() => {
  const project = state.value!.project
  return project.assets.filter((a) => !isReference(project, a))
})
const plan = computed(() => {
  try {
    return {
      action: artworkPages(
        state.value!.project,
        anchor.value!.id,
        ids.value,
        paper.value,
        useBlank.value,
      ),
    }
  } catch (e) {
    return { message: e instanceof Error ? e.message : String(e) }
  }
})
const message = ref('')
async function loadFiles() {
  if (busy.value) return
  busy.value = true
  const existing = new Set(works.value.map((a) => a.id))
  try {
    await importAssets('artwork', undefined, 'work')
    message.value = error.value
    ids.value.push(...works.value.filter((a) => !existing.has(a.id)).map((a) => a.id))
  } finally {
    busy.value = false
  }
}
function move(index: number, by: number) {
  const [id] = ids.value.splice(index, 1)
  ids.value.splice(index + by, 0, id)
}
async function insert() {
  const action = plan.value.action
  if (!action || busy.value || state.value?.project.id !== projectId.value) return
  busy.value = true
  try {
    await execute(action)
    if (error.value) message.value = error.value
    else inserting.value = false
  } finally {
    busy.value = false
  }
}
function canLeave(page: Page) {
  return (
    !isAdoptedPage(page) ||
    formalPages.value.length > 1 ||
    (!!project.value && pageVariants(project.value, page).length > 1)
  )
}
async function remove(page: Page) {
  await execute({ type: 'page.remove', pageId: page.id })
  if (!error.value) notifyUndo('已删除页面「' + page.name + '」')
}
async function addPage(spread: boolean) {
  if (!project.value) {
    return
  }
  const paper = formalPages.value.at(-1)
  if (!paper || !layout.value) {
    return
  }
  const page = blankBookPage(paper, layout.value.total + 1, spread)
  await execute({ type: 'page.add', page, pageBoards: true })
  if (!error.value) {
    await revealPage(page.id, 'single')
  }
}

function buttonMenu(event: MouseEvent, items: MenuItem[]) {
  const anchor = (event.currentTarget as HTMLElement).getBoundingClientRect()
  contextMenu.value = { x: anchor.left, y: anchor.bottom + 4, items }
}
function startStoryBatch() {
  if (activePage.value && formalPages.value.length && project.value && canAppend.value) {
    storyAnchorPage.value = isAdoptedPage(activePage.value)
      ? activePage.value
      : formalPages.value.at(-1)
  }
}
watch(
  requestedStoryBatch,
  (projectId) => {
    if (projectId && projectId === project.value?.id) {
      requestedStoryBatch.value = undefined
      startStoryBatch()
    }
  },
  { immediate: true },
)
function importMenu(event: MouseEvent) {
  buttonMenu(event, [
    { label: '导入整页底稿…', run: importDraftPage },
    {
      label: '从剧本批量建页…',
      disabled: !formalPages.value.length || !canAppend.value,
      run: startStoryBatch,
    },
    { label: '从图片批量建页…', run: openBatch },
    { label: '导入分层 PSD…', run: () => psdImport.value?.choose() },
  ])
}
function bookMenu(event: MouseEvent) {
  const items: MenuItem[] = [
    {
      label: '从画布加入书稿…',
      disabled: !hasDrafts.value,
      run: () => {
        pageDialog.value = { mode: 'assign' }
      },
    },
    {
      label: '查看备选与草稿（' + variants.value.length + '）',
      disabled: !variants.value.length,
      run: () => selectView('variants'),
    },
    { label: '整话预检', disabled: checking.value, run: checkBook },
    {
      label: review.open ? '收起整话台词' : '整话台词',
      run: () => {
        review.open = !review.open
      },
    },
  ]
  if (hasStoryboardGuides.value)
    items.push({
      label: showStoryboardGuides.value ? '隐藏分镜指引' : '显示分镜指引',
      run: () => {
        showStoryboardGuides.value = !showStoryboardGuides.value
      },
    })
  buttonMenu(event, items)
}
async function adopt(page: Page) {
  await adoptPageVariant(page.id)
  if (!error.value) await revealPage(page.id, 'single')
}
async function duplicate(page: Page) {
  const id = await duplicatePageVariant(page.id)
  if (id) await locateComposition(id)
}
function pageMenu(event: MouseEvent, page: Page) {
  const revision = project.value!.revision
  const disabled = state.value?.busy
  const items: MenuItem[] = [
    {
      label: '复制备选',
      disabled: disabled || (project.value?.pages.length ?? 0) >= maxPageVersions,
      run: () => duplicate(page),
    },
  ]
  if (isBlankPage(page)) {
    items.push({
      label: page.spread ? '转为单页' : '转为跨页',
      disabled,
      run: () =>
        execute(
          {
            type: 'page.update',
            pageId: page.id,
            patch: {
              spread: !page.spread,
              ...bookPaperSize(page, !page.spread),
            },
          },
          revision,
        ),
    })
  }
  if (isAdoptedPage(page)) {
    const index = formalPages.value.findIndex((p) => p.id === page.id)
    const placement = pagePlacement(page.id)
    items.unshift(
      {
        label: '选用画布页面…',
        disabled,
        run: () => {
          pageDialog.value = { mode: 'assign', slotId: page.id }
        },
      },
      {
        label: placement?.home ? '打开本页画布' : '单独整理这一页…',
        disabled,
        run: () => {
          if (placement?.home) openBoardTab(placement.boardId)
          else pageDialog.value = { mode: 'organize', slotId: page.id }
        },
      },
    )
    if (page.chapter === 'cover') {
      items.push({
        label: '取消试读封面',
        disabled,
        run: () => changeChapter(page, revision, null),
      })
    } else {
      if (index === 0 && !page.spread && binding.value.firstPageSingle && !page.chapter) {
        items.push({
          label: '设为试读封面',
          disabled,
          run: () => changeChapter(page, revision, 'cover'),
        })
      }
      items.push({
        label: page.chapter ? '编辑章节…' : '从此页开始新章节…',
        disabled,
        run: () => {
          chapterEdit.value = { page, revision }
        },
      })
    }
    const moveBeside = (anchor: Page, side: 'before' | 'after') =>
      execute({ type: 'page.move', id: page.id, anchor: { id: anchor.id, side } })
    const before = formalPages.value[index - 1]
    const after = formalPages.value[index + 1]
    items.push(
      { label: '前移一页', disabled: disabled || !before, run: () => moveBeside(before, 'before') },
      { label: '后移一页', disabled: disabled || !after, run: () => moveBeside(after, 'after') },
      {
        label: '转为备选',
        disabled: disabled || !canLeave(page),
        run: async () => {
          await execute({ type: 'page.withdraw', pageId: page.id })
          if (!error.value) await revealPage(page.id, 'variants')
        },
      },
    )
  } else {
    items.push({
      label: '分镜起稿',
      disabled,
      run: () => locateComposition(page.id, undefined, undefined, true),
    })
  }
  items.push({
    label: '删除页面',
    dividerBefore: true,
    danger: true,
    disabled: disabled || !canLeave(page),
    run: () => remove(page),
  })
  buttonMenu(event, items)
}

function toggleDirection(): void {
  if (!project.value) {
    return
  }
  void execute({
    type: 'project.binding',
    binding: {
      ...binding.value,
      direction: binding.value.direction === 'rtl' ? 'ltr' : 'rtl',
    },
  })
}

function dragStart(event: DragEvent, id: string): void {
  if (!event.dataTransfer || state.value?.busy) {
    return
  }
  draggedId.value = id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', id)
}

function dragOver(event: DragEvent, id: string): void {
  if (!draggedId.value || draggedId.value === id || state.value?.busy) {
    dropTarget.value = undefined
    return
  }
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  dropTarget.value = { id, side: event.clientX < rect.left + rect.width / 2 ? 'before' : 'after' }
}

function drop(event: DragEvent, id: string): void {
  if (dropTarget.value?.id === id && draggedId.value && !state.value?.busy) {
    event.preventDefault()
    void execute({
      type: 'page.move',
      id: draggedId.value,
      anchor: { id, side: dropTarget.value.side },
    })
  }
  draggedId.value = ''
  dropTarget.value = undefined
}

function clearDrag(): void {
  draggedId.value = ''
  dropTarget.value = undefined
}
</script>
<template>
  <section
    v-if="project"
    aria-label="书稿"
  >
    <header class="book-tools">
      <div
        class="segmented"
        role="group"
        aria-label="书稿视图"
      >
        <button
          :aria-pressed="!review.open && view === 'single'"
          @click="selectView('single')"
        >
          <BookOpenCheck :size="14" />正稿 · {{ layout?.total }} 页
        </button>
        <button
          :aria-pressed="!review.open && view === 'spread'"
          @click="selectView('spread')"
        >
          <BookOpen :size="14" />对页预览
        </button>
        <button
          :aria-pressed="review.open"
          @click="review.open = true"
        >
          <MessageSquareText :size="14" />台词校对{{
            letteringDrafts.size ? ' · ' + letteringDrafts.size : ''
          }}
        </button>
        <button
          v-if="view === 'variants'"
          :aria-pressed="!review.open"
          @click="selectView('variants')"
        >
          备选 · {{ variants.length }}
        </button>
      </div>
      <div class="book-commands">
        <button
          class="primary"
          :disabled="state?.busy || !canAppend"
          @click="addPage(false)"
        >
          <Plus :size="15" />新建空白页
        </button>
        <button
          :disabled="state?.busy || !canAppend"
          @click="addPage(true)"
        >
          <BookOpen :size="15" />新建跨页
        </button>
        <button
          :disabled="state?.busy || !formalPages.length || !canAppend"
          @click="startStoryBatch"
        >
          <ScrollText :size="15" />剧本分镜
        </button>
        <button
          aria-haspopup="menu"
          :disabled="state?.busy"
          @click="importMenu"
        >
          <Upload :size="14" />导入 <ChevronDown :size="13" />
        </button>
        <button
          v-if="hasDrafts"
          :disabled="state?.busy"
          @click="pageDialog = { mode: 'assign' }"
        >
          <Plus :size="14" />从画布加入
        </button>
        <button
          :disabled="state?.busy"
          title="按正式页整理画布、备选和镜头配方"
          @click="pageDialog = { mode: 'organize' }"
        >
          <Folders :size="14" />按页整理
        </button>
        <button
          :disabled="checking"
          :aria-pressed="showIssues"
          @click="showIssues ? (showIssues = false) : checkBook()"
        >
          <ScanText :size="14" />整话预检
        </button>
        <button
          :disabled="state?.busy"
          @click="manuscriptExportFormat = 'cbz'"
        >
          <Download :size="15" />导出书稿
        </button>
        <button
          aria-haspopup="menu"
          aria-label="书稿工具"
          title="书稿工具"
          @click="bookMenu"
        >
          <Ellipsis :size="17" />
        </button>
      </div>
    </header>
    <PageWorkspaceDialog
      v-if="pageDialog"
      :key="project.id"
      v-bind="pageDialog"
      :project="project"
      @close="pageDialog = undefined"
      @selected="revealPage($event, 'single')"
    />
    <StoryBatchDialog
      v-if="storyAnchorPage"
      :key="project.id"
      :paper="storyAnchorPage"
      :direction="binding.direction"
      @close="storyAnchorPage = undefined"
      @inserted="revealPage($event, 'single')"
    />
    <PsdImport
      :key="project.id"
      ref="psdImport"
    />
    <BookCheckList
      v-if="showIssues"
      class="preflight-results"
      aria-label="整话预检结果"
      :issues="results"
      :disabled="state?.busy"
      collapsible
      @close="showIssues = false"
      @locate="locateComposition($event.pageId, $event.annotationId, $event.layerId)"
    />
    <fieldset
      v-if="inserting && anchor"
      class="batch-pages"
      :disabled="busy || state?.busy"
    >
      <div class="button-row">
        <button @click="inserting = false">收起</button
        ><button @click="loadFiles">导入画稿文件…</button>
      </div>
      <p>每张画稿单独成页，原画层默认锁定。可在上方添加对白、拟声字或修正层。</p>
      <div
        v-if="works.length"
        class="works"
      >
        <label
          v-for="a in works"
          :key="a.id"
        >
          <input
            v-model="ids"
            type="checkbox"
            :value="a.id"
          />
          <img
            :src="assetUrl(a.id)"
            alt=""
            loading="lazy"
          />
          <span>{{ a.name }} · {{ a.width }} × {{ a.height }}</span>
        </label>
      </div>
      <label
        >页面尺寸
        <AppSelect
          v-model="paper"
          aria-label="页面尺寸"
          :options="
            [
              { value: 'source', label: '按原图像素建页' },
              { value: 'page', label: '沿用当前纸张，等比缩小并居中' },
            ] as const
          "
        />
      </label>
      <label v-if="isBlankPage(anchor)"
        ><input
          v-model="useBlank"
          type="checkbox"
        />从当前空白页开始</label
      >
      <p v-else>插入「{{ anchor.name }}」之后</p>
      <ol
        v-if="ids.length"
        aria-label="成页顺序"
      >
        <li
          v-for="(id, index) in ids"
          :key="id"
        >
          <span>{{ works.find((a) => a.id === id)?.name }}</span>
          <button
            :disabled="index === 0"
            @click="move(index, -1)"
          >
            前移
          </button>
          <button
            :disabled="index === ids.length - 1"
            @click="move(index, 1)"
          >
            后移
          </button>
        </li>
      </ol>
      <p
        v-if="message || (ids.length && plan.message)"
        role="alert"
      >
        {{ message || plan.message }}
      </p>
      <button
        class="primary"
        :disabled="!plan.action"
        @click="insert"
      >
        插入 {{ ids.length }} 页
      </button>
    </fieldset>
    <ManuscriptLettering
      v-if="review.open && layout"
      :key="project.id"
      :pages="layout.pages"
    />
    <div
      v-else-if="view === 'spread'"
      class="binding-options"
    >
      <button
        :disabled="state?.busy"
        @click="toggleDirection"
      >
        翻页方向 · {{ binding.direction === 'rtl' ? '从右向左' : '从左向右' }}
      </button>
      <label class="single-cover">
        <input
          type="checkbox"
          :checked="binding.firstPageSingle"
          :disabled="state?.busy"
          @change="
            execute({
              type: 'project.binding',
              binding: { ...binding, firstPageSingle: !binding.firstPageSingle },
            })
          "
        />
        首页单独成页
      </label>
    </div>
    <div
      v-if="!review.open && view === 'spread'"
      class="spread-grid"
    >
      <article
        v-for="spread in spreads"
        :key="spread.label"
      >
        <strong>{{ spread.label }}</strong>
        <div
          class="spread-leaves"
          :class="{ native: spread.native }"
        >
          <div
            v-for="(slot, side) in spread.slots"
            :key="side"
          >
            <button
              v-if="slot"
              class="thumb"
              :aria-label="
                '定位到画布 · ' + folioLabel(slot.start, slot.end) + ' · ' + slot.page.name
              "
              :disabled="state?.busy"
              @click="locateComposition(slot.page.id)"
            >
              <ManuscriptThumbnail
                :page="slot.page"
                :assets="project.assets"
                :storyboard-guides="showStoryboardGuides"
                :align="side === 0 ? 'xMaxYMid' : 'xMinYMid'"
              />
            </button>
            <small v-if="slot"
              >{{ folioLabel(slot.start, slot.end) }} · {{ slot.page.name }} ·
              {{ panelProgress(slot.page) }}</small
            >
          </div>
        </div>
        <button
          v-if="spread.pageIds"
          :disabled="state?.busy"
          @click="placeBookSpread(spread.pageIds)"
        >
          并排放到当前画布
        </button>
      </article>
    </div>
    <div
      v-else-if="!review.open"
      ref="grid"
      class="book-grid"
    >
      <article
        v-for="{ page, number, end, progress } in visibleRows"
        :key="page.id"
        :data-page-id="page.id"
        :class="{ 'native-page': page.spread }"
        :draggable="isAdoptedPage(page) && !state?.busy"
        :data-drop="dropTarget?.id === page.id ? dropTarget.side : undefined"
        @dragstart="dragStart($event, page.id)"
        @dragover="isAdoptedPage(page) && dragOver($event, page.id)"
        @drop="drop($event, page.id)"
        @dragend="clearDrag"
      >
        <header>
          <small class="folio">{{ rowLabel(number, end) }}</small>
          <strong :title="page.name">{{ page.name }}</strong>
          <Bookmark
            v-if="page.chapter"
            :size="14"
            class="chapter-flag"
            role="img"
            :aria-label="page.chapter === 'cover' ? '试读封面' : '章节 · ' + page.chapter.title"
          >
            <title>
              {{ page.chapter === 'cover' ? '试读封面' : '章节 · ' + page.chapter.title }}
            </title>
          </Bookmark>
          <button
            class="page-options"
            aria-haspopup="menu"
            :aria-label="page.name + '的页面操作'"
            title="页面操作"
            :disabled="state?.busy"
            @click="pageMenu($event, page)"
          >
            <Ellipsis :size="16" />
          </button>
        </header>
        <button
          class="thumb"
          :aria-label="'打开页面 · ' + page.name"
          :title="
            pagePlacement(page.id)
              ? '在「' + pagePlacement(page.id)?.name + '」中打开'
              : isAdoptedPage(page)
                ? '在独立画布中打开'
                : '打开备选稿'
          "
          :disabled="state?.busy"
          @click="locateComposition(page.id)"
        >
          <ManuscriptThumbnail
            :page="page"
            :assets="project.assets"
            :storyboard-guides="showStoryboardGuides"
          />
        </button>
        <div class="book-actions">
          <button
            v-if="progress.first"
            class="pending-approval"
            :title="progress.label + ' · 去复核「' + progress.first.name + '」'"
            :aria-label="page.name + ' · ' + progress.count + ' 格待复核'"
            :disabled="state?.busy"
            @click="locateComposition(page.id, undefined, progress.first.id)"
          >
            {{ progress.count }} 格待复核
          </button>
          <small
            v-else
            :title="`${page.width} × ${page.height} · ${page.annotations?.length ?? 0} 条批注`"
            >{{ isBlankPage(page) ? '空白页' : progress.label }}</small
          >
          <button
            v-if="view === 'variants'"
            :disabled="state?.busy"
            @click="adopt(page)"
          >
            {{ number ? '替换正稿 P' + number : '加入正稿' }}
          </button>
          <button
            v-else-if="page.variantGroupId && pageVariants(project, page).length > 1"
            :disabled="state?.busy"
            @click="pageDialog = { mode: 'assign', slotId: page.id }"
          >
            {{ pageVariants(project, page).length }} 版 · 选稿
          </button>
          <button
            v-else
            :disabled="state?.busy"
            @click="locateComposition(page.id, undefined, undefined, true)"
          >
            <Clapperboard :size="14" />分镜起稿
          </button>
        </div>
      </article>
    </div>
    <PromptModal
      v-if="chapterEdit"
      :initial-value="
        chapterEdit.page.chapter && chapterEdit.page.chapter !== 'cover'
          ? chapterEdit.page.chapter.title
          : ''
      "
      :title="chapterEdit.page.chapter ? '编辑章节' : '从此页开始新章节'"
      :label="chapterEdit.page.chapter ? '章节名，留空可移除章节标记' : '章节名'"
      :allow-empty="!!chapterEdit.page.chapter"
      :max-length="60"
      @close="chapterEdit = undefined"
      @submit="saveChapter"
    />
  </section>
</template>
<style scoped lang="less">
.preflight-results {
  margin-bottom: 16px;
}

.batch-pages {
  margin-bottom: 12px;
  padding: 12px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.batch-pages .works,
.batch-pages ol {
  max-height: 22vh;
  overflow: auto;
}

.batch-pages .works label,
.batch-pages li {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 8px;
}

.batch-pages img {
  width: 38px;
  height: 44px;
  object-fit: contain;
}

.book-tools,
.book-commands,
.binding-options,
.book-actions,
article header {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.book-tools {
  padding: 0 0 20px;
  justify-content: space-between;
}

.book-commands button,
.page-options,
.single-cover {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.binding-options {
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--text-muted);
}

.spread-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  gap: 14px;
}

.spread-leaves {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  background: var(--surface-raised);
}

.spread-leaves.native {
  grid-template-columns: minmax(0, 1fr);
}

.spread-leaves > div + div {
  border-left: 1px dashed var(--text-muted);
}

section {
  container-type: inline-size;
}

@container (min-width: 454px) {
  .native-page {
    grid-column: span 2;
  }
}

.book-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
  gap: 14px;
}

article {
  display: grid;
  align-content: start;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--line);
  min-width: 0;
  border-radius: 11px;
  background: var(--surface);
  transition: border-color var(--motion-fast);
}

article:hover {
  border-color: var(--line-strong);
}

article[data-drop='before'] {
  box-shadow: -3px 0 var(--accent);
}

article[data-drop='after'] {
  box-shadow: 3px 0 var(--accent);
}

article header strong {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.chapter-flag {
  flex: none;
  color: var(--text-muted);
}

.page-options {
  margin-left: auto;
  flex-shrink: 0;
  padding: 2px 5px;
  background: transparent;
}

.book-grid header {
  flex-wrap: nowrap;
}

.folio {
  padding: 3px 6px;
  border-radius: 5px;
  color: var(--accent);
  background: var(--accent-soft);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.book-actions {
  justify-content: space-between;
}

article small {
  color: var(--text-muted);
}

.thumb {
  width: 100%;
  height: clamp(210px, 28vh, 320px);
  padding: 12px;
  background: var(--surface-sunken);
}

.thumb:hover {
  border-color: var(--accent);
}

.thumb svg {
  filter: drop-shadow(0 3px 5px #0004);
}

.book-actions button {
  font-size: 12px;
}

.book-actions .pending-approval {
  background: transparent;
  border-color: transparent;
  color: #ebc896;
  padding: 3px 4px;
}

.book-actions .pending-approval:hover {
  background: var(--surface-raised);
}

.spread-leaves .thumb svg {
  filter: none;
}

.spread-leaves .thumb {
  display: block;
  padding: 0;
  border: 0;
}

.spread-leaves small {
  display: block;
  padding: 4px 8px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
