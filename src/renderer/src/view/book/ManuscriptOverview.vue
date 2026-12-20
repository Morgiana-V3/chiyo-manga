<template>
  <section
    v-if="project"
    class="view--manuscript-overview content-section"
    aria-label="书稿"
  >
    <header class="book-tools section-heading-row">
      <div
        class="segmented content-wrap"
        role="group"
        aria-label="书稿视图"
        @keydown="navigateChoices({ event: $event })"
      >
        <button
          class="control-btn"
          :aria-pressed="!review.open && view === 'single'"
          @click="selectView('single')"
        >
          <BookOpenCheck :size="14" />正稿 · {{ layout?.total }} 页
        </button>
        <button
          class="control-btn"
          :aria-pressed="!review.open && view === 'spread'"
          @click="selectView('spread')"
        >
          <BookOpen :size="14" />对页预览
        </button>
        <button
          class="control-btn"
          :aria-pressed="review.open"
          @click="letteringSession.updateView({ open: true })"
        >
          <MessageSquareText :size="14" />台词校对{{
            letteringDrafts.size ? ' · ' + letteringDrafts.size : ''
          }}
        </button>
        <button
          v-if="view === 'variants'"
          class="control-btn"
          :aria-pressed="!review.open"
          @click="selectView('variants')"
        >
          备选 · {{ variants.length }}
        </button>
      </div>
      <div class="book-commands content-wrap">
        <button
          class="primary control-btn"
          :disabled="state?.busy || !canAppend"
          @click="addPage({ isSpread: false })"
        >
          <Plus :size="15" />新建空白页
        </button>
        <button
          class="control-btn"
          :disabled="state?.busy || !canAppend"
          @click="addPage({ isSpread: true })"
        >
          <BookOpen :size="15" />新建跨页
        </button>
        <button
          class="control-btn"
          :disabled="state?.busy || !formalPages.length || !canAppend"
          @click="startStoryBatch"
        >
          <ScrollText :size="15" />剧本分镜
        </button>
        <button
          class="control-btn"
          aria-haspopup="menu"
          :disabled="state?.busy"
          @click="importMenu"
        >
          <Upload :size="14" />导入 <ChevronDown :size="13" />
        </button>
        <button
          v-if="hasDrafts"
          class="control-btn"
          :disabled="state?.busy"
          @click="pageDialog = { mode: 'assign' }"
        >
          <Plus :size="14" />从画布加入
        </button>
        <button
          class="control-btn"
          :disabled="state?.busy"
          title="按正式页整理画布、备选和镜头配方"
          @click="pageDialog = { mode: 'organize' }"
        >
          <Folders :size="14" />按页整理
        </button>
        <button
          class="control-btn"
          :disabled="isChecking"
          :aria-pressed="isIssueListVisible"
          @click="toggleIssueList"
        >
          <ScanText :size="14" />整话预检
        </button>
        <button
          class="control-btn"
          :disabled="state?.busy"
          @click="editorReview.openExport('cbz')"
        >
          <Download :size="15" />导出书稿
        </button>
        <button
          class="control-btn"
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
      v-if="isIssueListVisible"
      class="preflight-results"
      aria-label="整话预检结果"
      :issues="results"
      :disabled="state?.busy"
      collapsible
      @close="isIssueListVisible = false"
      @locate="
        workspaceService.locateComposition({
          pageId: $event.pageId,
          annotationId: $event.annotationId,
          layerId: $event.layerId,
        })
      "
    />
    <fieldset
      v-if="isInserting && anchor"
      class="batch-pages field-group"
      :disabled="isBusy || state?.busy"
    >
      <div class="button-row content-wrap">
        <button
          class="control-btn"
          @click="isInserting = false"
        >
          收起</button
        ><button
          class="control-btn"
          @click="loadFiles"
        >
          导入画稿文件…
        </button>
      </div>
      <p class="desc-text">每张画稿单独成页，原画层默认锁定。可在上方添加对白、拟声字或修正层。</p>
      <div
        v-if="works.length"
        class="works content-wrap"
      >
        <label
          v-for="a in works"
          :key="a.id"
          class="field-label"
        >
          <input
            v-model="ids"
            class="field-input"
            type="checkbox"
            :value="a.id"
          />
          <img
            class="media-img"
            :width="a.width"
            :height="a.height"
            :src="assetUrl(a.id)"
            alt=""
            loading="lazy"
          />
          <span class="item-text">{{ a.name }} · {{ a.width }} × {{ a.height }}</span>
        </label>
      </div>
      <label class="field-label"
        >页面尺寸
        <Dropdown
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
      <label
        v-if="isBlankPage(anchor)"
        class="field-label"
        ><input
          v-model="isBlankPageUsed"
          class="field-input"
          type="checkbox"
        />从当前空白页开始</label
      >
      <p
        v-else
        class="desc-text"
      >
        插入「{{ anchor.name }}」之后
      </p>
      <ol
        v-if="ids.length"
        class="sequence-list"
        aria-label="成页顺序"
      >
        <li
          v-for="(id, index) in ids"
          :key="id"
          class="list-item"
        >
          <span class="item-text">{{ works.find((a) => a.id === id)?.name }}</span>
          <button
            class="control-btn"
            :disabled="index === 0"
            @click="move(index, -1)"
          >
            前移
          </button>
          <button
            class="control-btn"
            :disabled="index === ids.length - 1"
            @click="move(index, 1)"
          >
            后移
          </button>
        </li>
      </ol>
      <p
        v-if="message || (ids.length && plan.message)"
        class="desc-text"
        role="alert"
      >
        {{ message || plan.message }}
      </p>
      <button
        class="primary control-btn"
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
      class="binding-options content-wrap"
    >
      <button
        class="control-btn"
        :disabled="state?.busy"
        @click="toggleDirection"
      >
        翻页方向 · {{ binding.direction === 'rtl' ? '从右向左' : '从左向右' }}
      </button>
      <label class="single-cover field-label">
        <input
          class="field-input"
          type="checkbox"
          :checked="binding.firstPageSingle"
          :disabled="state?.busy"
          @change="changeFirstPage"
        />
        首页单独成页
      </label>
    </div>
    <div
      v-if="!review.open && view === 'spread'"
      class="spread-grid content-wrap"
    >
      <article
        v-for="spread in spreads"
        :key="spread.label"
        class="content-item"
      >
        <strong class="emphasis-text">{{ spread.label }}</strong>
        <div
          class="spread-leaves content-wrap"
          :class="{ 'is-native': spread.native }"
        >
          <div
            v-for="(slot, side) in spread.slots"
            :key="side"
            class="content-wrap"
          >
            <button
              v-if="slot"
              class="thumb control-btn"
              :aria-label="
                '定位到画布 · ' + folioLabel(slot.start, slot.end) + ' · ' + slot.page.name
              "
              :disabled="state?.busy"
              @click="workspaceService.locateComposition({ pageId: slot.page.id })"
            >
              <ManuscriptThumbnail
                :page="slot.page"
                :assets="project.assets"
                :storyboard-guides="isStoryboardGuideVisible"
                :align="side === 0 ? 'xMaxYMid' : 'xMinYMid'"
              />
            </button>
            <small
              v-if="slot"
              class="tip-text"
              >{{ folioLabel(slot.start, slot.end) }} · {{ slot.page.name }} ·
              {{ panelProgress(slot.page) }}</small
            >
          </div>
        </div>
        <button
          v-if="spread.pageIds"
          class="control-btn"
          :disabled="state?.busy"
          @click="workspaceService.placeBookSpread(spread.pageIds)"
        >
          并排放到当前画布
        </button>
      </article>
    </div>
    <div
      v-else-if="!review.open"
      ref="grid"
      class="book-grid content-wrap"
    >
      <article
        v-for="{ page, number, end, progress } in visibleRows"
        :key="page.id"
        class="content-item"
        :data-page-id="page.id"
        :class="{ 'is-native-page': page.spread }"
        :draggable="isAdoptedPage(page) && !state?.busy"
        :data-drop="dropTarget?.id === page.id ? dropTarget.side : undefined"
        @dragstart="dragStart($event, page.id)"
        @dragover="handlePageDragOver($event, page)"
        @drop="drop($event, page.id)"
        @dragend="clearDrag"
      >
        <header class="section-heading-row">
          <small class="folio tip-text">{{ rowLabel(number, end) }}</small>
          <strong
            class="emphasis-text"
            :title="page.name"
            >{{ page.name }}</strong
          >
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
            class="page-options control-btn"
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
          class="thumb control-btn"
          :aria-label="'打开页面 · ' + page.name"
          :title="pageDestinationTitle(page)"
          :disabled="state?.busy"
          @click="workspaceService.locateComposition({ pageId: page.id })"
        >
          <ManuscriptThumbnail
            :page="page"
            :assets="project.assets"
            :storyboard-guides="isStoryboardGuideVisible"
          />
        </button>
        <div class="book-actions content-wrap">
          <button
            v-if="progress.first"
            class="pending-approval control-btn"
            :title="progress.label + ' · 去复核「' + progress.first.name + '」'"
            :aria-label="page.name + ' · ' + progress.count + ' 格待复核'"
            :disabled="state?.busy"
            @click="
              workspaceService.locateComposition({
                pageId: page.id,
                annotationId: undefined,
                layerId: progress.first.id,
              })
            "
          >
            {{ progress.count }} 格待复核
          </button>
          <small
            v-else
            class="tip-text"
            :title="`${page.width} × ${page.height} · ${page.annotations?.length ?? 0} 条批注`"
            >{{ isBlankPage(page) ? '空白页' : progress.label }}</small
          >
          <button
            v-if="view === 'variants'"
            class="control-btn"
            :disabled="state?.busy"
            @click="adopt(page)"
          >
            {{ number ? '替换正稿 P' + number : '加入正稿' }}
          </button>
          <button
            v-else-if="page.variantGroupId && pageVariants(project, page).length > 1"
            class="control-btn"
            :disabled="state?.busy"
            @click="pageDialog = { mode: 'assign', slotId: page.id }"
          >
            {{ pageVariants(project, page).length }} 版 · 选稿
          </button>
          <button
            v-else
            class="control-btn"
            :disabled="state?.busy"
            @click="
              workspaceService.locateComposition({
                pageId: page.id,
                annotationId: undefined,
                layerId: undefined,
                isOpenTechniques: true,
              })
            "
          >
            <Clapperboard :size="14" />分镜起稿
          </button>
        </div>
      </article>
    </div>
    <PromptDialog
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

<script lang="ts" setup>
/** 按书稿顺序展示正稿与备选，提供页面管理和返回画布的入口。 */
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

import { outcome } from '@/shared/outcome'
import { workspaceService, requestedStoryBatch } from '@/renderer/src/store/workspace'
import { menuService, type MenuItem } from '@/renderer/src/store/context-menu'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { panelProgress, panelReviewProgress } from '@/shared/book/preflight'
import { checkManuscript } from '@/shared/book/book-checks'
import { layoutBalloonText, fontLoader } from '@/renderer/src/service/lettering'
import {
  manuscriptPageRows,
  isAdoptedPage,
  pageVariants,
  maxBookPages,
  maxPageVersions,
  type Page,
  isBlankPage,
} from '@/shared/model'
import {
  blankBookPage,
  bookLayout,
  defaultBinding,
  folioLabel,
  bookPaperSize,
} from '@/shared/book/book-spreads'
import {
  state,
  pageService,
  commandService,
  assetService,
  editorFeedback,
  editorReview,
  assetUrl,
  page as activePage,
} from '@/renderer/src/service/editor'
import { letteringSession, letteringDrafts, review } from '@/renderer/src/store/lettering-session'
import { artworkPages } from '@/shared/artwork/artwork-pages'
import { isReference } from '@/shared/script/draft-studio'
import PromptDialog from '@/renderer/src/component/PromptDialog.vue'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import StoryBatchDialog from '@/renderer/src/view/script/StoryBatchDialog.vue'
import PsdImport from '@/renderer/src/view/asset/PsdImport.vue'

import BookCheckList from './BookCheckList.vue'
import PageWorkspaceDialog from './PageWorkspaceDialog.vue'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import ManuscriptLettering from './ManuscriptLettering.vue'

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
const changeChapter = async (page: Page, revision: number, chapter: Page['chapter']) => {
  await commandService.execute(
    { type: 'page.update', pageId: page.id, patch: { chapter } },
    revision,
  )
}
const saveChapter = async (title: string) => {
  const edit = chapterEdit.value
  chapterEdit.value = undefined
  if (edit) {
    await changeChapter(edit.page, edit.revision, title ? { title } : null)
  }
}
watch(
  () => project.value?.id,
  () => {
    storyAnchorPage.value = undefined
    pageDialog.value = undefined
    chapterEdit.value = undefined
  },
)
const isChecking = ref(false)
const isIssueListVisible = ref(false)
const psdImport = ref<InstanceType<typeof PsdImport>>()
const results = computed(() =>
  project.value && isIssueListVisible.value
    ? checkManuscript({ project: project.value, layout: layoutBalloonText })
    : [],
)
const checkBook = async () => {
  isChecking.value = true
  try {
    await Promise.all((project.value?.fonts ?? []).map(fontLoader.ensureFont))
    isIssueListVisible.value = true
  } catch (e) {
    editorFeedback.reportError(outcome.fromIssue(e, '无法更新当前页面，请重新选择。').message)
  } finally {
    isChecking.value = false
  }
}
const binding = computed(() => project.value?.binding ?? defaultBinding)
const layout = computed(() => project.value && bookLayout(project.value))
const formalPages = computed(() => layout.value?.pages.map(({ page }) => page) ?? [])
const view = ref<'single' | 'spread' | 'variants'>('single')
const selectView = (mode: typeof view.value) => {
  letteringSession.updateView({ open: false })
  view.value = mode
}
const isStoryboardGuideVisible = ref(true)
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
const rowLabel = (start: number, end: number) => {
  if (!start) {
    return '独立备选'
  }
  const range = folioLabel(start, end)
  return view.value === 'variants' ? range + ' 的备选' : range
}
watch(variants, (rows) => {
  if (!rows.length && view.value === 'variants') {
    view.value = 'single'
  }
})
const grid = ref<HTMLElement>()
const revealPage = async (id: string, mode: 'single' | 'variants') => {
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
const isInserting = ref(false)
const anchor = ref<Page>()
const projectId = ref('')
const openBatch = () => {
  anchor.value = activePage.value
  if (!anchor.value || !project.value) return
  projectId.value = project.value.id
  isBlankPageUsed.value = isBlankPage(anchor.value)
  ids.value = []
  message.value = ''
  isInserting.value = true
}
const paper = ref<'source' | 'page'>('source')
const isBlankPageUsed = ref(false)
const ids = ref<string[]>([])
const isBusy = ref(false)
const works = computed(() => {
  const project = state.value!.project
  return project.assets.filter((a) => !isReference(project, a))
})
const plan = computed(() => {
  try {
    return {
      action: artworkPages({
        project: state.value!.project,
        anchorId: anchor.value!.id,
        orderedIds: ids.value,
        paper: paper.value,
        isBlankPageUsed: isBlankPageUsed.value,
      }),
    }
  } catch (e) {
    return { message: outcome.fromIssue(e, '无法更新当前页面，请重新选择。').message }
  }
})
const message = ref('')
const loadFiles = async () => {
  if (isBusy.value) return
  isBusy.value = true
  const existing = new Set(works.value.map((a) => a.id))
  try {
    const loaded = await assetService.importAssets({
      kind: 'artwork',
      familyId: undefined,
      role: 'work',
    })
    message.value = loaded.success ? '' : loaded.message
    ids.value.push(...works.value.filter((a) => !existing.has(a.id)).map((a) => a.id))
  } finally {
    isBusy.value = false
  }
}
const move = (index: number, by: number) => {
  const [id] = ids.value.splice(index, 1)
  ids.value.splice(index + by, 0, id)
}
const insert = async () => {
  const action = plan.value.action
  if (!action || isBusy.value || state.value?.project.id !== projectId.value) return
  isBusy.value = true
  try {
    const operationResult = await commandService.execute(action)
    if (!operationResult.success) {
      message.value = operationResult.message
    } else {
      isInserting.value = false
    }
  } finally {
    isBusy.value = false
  }
}
const canLeave = (page: Page) => {
  return (
    !isAdoptedPage(page) ||
    formalPages.value.length > 1 ||
    (!!project.value && pageVariants(project.value, page).length > 1)
  )
}
const remove = async (page: Page) => {
  const operationResult = await commandService.execute({ type: 'page.remove', pageId: page.id })
  if (operationResult.success) {
    editorFeedback.notifyUndo('已删除页面「' + page.name + '」')
  }
}
const addPage = async ({ isSpread }: { isSpread: boolean }) => {
  if (!project.value) {
    return
  }
  const paper = formalPages.value.at(-1)
  if (!paper || !layout.value) {
    return
  }
  const page = blankBookPage({ paper, start: layout.value.total + 1, isSpread: isSpread })
  const operationResult = await commandService.execute({ type: 'page.add', page, pageBoards: true })
  if (operationResult.success) {
    await revealPage(page.id, 'single')
  }
}

const buttonMenu = (event: MouseEvent, items: MenuItem[]) => {
  const anchor = (event.currentTarget as HTMLElement).getBoundingClientRect()
  menuService.openAt({ x: anchor.left, y: anchor.bottom + 4, items })
}
const startStoryBatch = () => {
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
      workspaceService.finishStoryBatchRequest()
      startStoryBatch()
    }
  },
  { immediate: true },
)
const importMenu = (event: MouseEvent) => {
  buttonMenu(event, [
    { label: '导入整页底稿…', run: assetService.importDraftPage },
    {
      label: '从剧本批量建页…',
      disabled: !formalPages.value.length || !canAppend.value,
      run: startStoryBatch,
    },
    { label: '从图片批量建页…', run: openBatch },
    { label: '导入分层 PSD…', run: () => psdImport.value?.choose() },
  ])
}
const bookMenu = (event: MouseEvent) => {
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
    { label: '整话预检', disabled: isChecking.value, run: checkBook },
    {
      label: review.open ? '收起整话台词' : '整话台词',
      run: () => {
        letteringSession.updateView({ open: !review.open })
      },
    },
  ]
  if (hasStoryboardGuides.value) {
    items.push({
      label: isStoryboardGuideVisible.value ? '隐藏分镜指引' : '显示分镜指引',
      run: () => {
        isStoryboardGuideVisible.value = !isStoryboardGuideVisible.value
      },
    })
  }
  buttonMenu(event, items)
}
const adopt = async (page: Page) => {
  const adoption = await pageService.adoptPageVariant(page.id)
  if (adoption.success) {
    await revealPage(page.id, 'single')
  }
}
const duplicate = async (page: Page) => {
  const id = await pageService.duplicatePageVariant(page.id)
  if (id) {
    await workspaceService.locateComposition({ pageId: id })
  }
}
const pageMenu = (event: MouseEvent, page: Page) => {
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
        commandService.execute(
          {
            type: 'page.update',
            pageId: page.id,
            patch: {
              spread: !page.spread,
              ...bookPaperSize({ page, isSpread: !page.spread }),
            },
          },
          revision,
        ),
    })
  }
  if (isAdoptedPage(page)) {
    const index = formalPages.value.findIndex((p) => p.id === page.id)
    const placement = workspaceService.getPagePlacement(page.id)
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
          if (placement?.home) {
            workspaceService.openBoardTab(placement.boardId)
          } else {
            pageDialog.value = { mode: 'organize', slotId: page.id }
          }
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
      commandService.execute({ type: 'page.move', id: page.id, anchor: { id: anchor.id, side } })
    const before = formalPages.value[index - 1]
    const after = formalPages.value[index + 1]
    items.push(
      { label: '前移一页', disabled: disabled || !before, run: () => moveBeside(before, 'before') },
      { label: '后移一页', disabled: disabled || !after, run: () => moveBeside(after, 'after') },
      {
        label: '转为备选',
        disabled: disabled || !canLeave(page),
        run: async () => {
          const operationResult = await commandService.execute({
            type: 'page.withdraw',
            pageId: page.id,
          })
          if (operationResult.success) {
            await revealPage(page.id, 'variants')
          }
        },
      },
    )
  } else {
    items.push({
      label: '分镜起稿',
      disabled,
      run: () =>
        workspaceService.locateComposition({
          pageId: page.id,
          annotationId: undefined,
          layerId: undefined,
          isOpenTechniques: true,
        }),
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

const toggleDirection = (): void => {
  if (!project.value) {
    return
  }
  void commandService.execute({
    type: 'project.binding',
    binding: {
      ...binding.value,
      direction: binding.value.direction === 'rtl' ? 'ltr' : 'rtl',
    },
  })
}

const dragStart = (event: DragEvent, id: string): void => {
  if (!event.dataTransfer || state.value?.busy) {
    return
  }
  draggedId.value = id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', id)
}

const dragOver = (event: DragEvent, id: string): void => {
  if (!draggedId.value || draggedId.value === id || state.value?.busy) {
    dropTarget.value = undefined
    return
  }
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  dropTarget.value = { id, side: event.clientX < rect.left + rect.width / 2 ? 'before' : 'after' }
}

const drop = (event: DragEvent, id: string): void => {
  if (dropTarget.value?.id === id && draggedId.value && !state.value?.busy) {
    event.preventDefault()
    void commandService.execute({
      type: 'page.move',
      id: draggedId.value,
      anchor: { id, side: dropTarget.value.side },
    })
  }
  draggedId.value = ''
  dropTarget.value = undefined
}

const clearDrag = (): void => {
  draggedId.value = ''
  dropTarget.value = undefined
}

const pageDestinationTitle = (page: Page) => {
  const target = workspaceService.getPagePlacement(page.id)
  if (target) return '在「' + target.name + '」中打开'
  return isAdoptedPage(page) ? '在独立画布中打开' : '打开备选稿'
}

const handlePageDragOver = (event: DragEvent, page: Page) => {
  if (isAdoptedPage(page)) {
    dragOver(event, page.id)
  }
}

const toggleIssueList = () => {
  if (!isIssueListVisible.value) return checkBook()
  isIssueListVisible.value = false
}

const changeFirstPage = (event: Event) =>
  commandService.execute({
    type: 'project.binding',
    binding: { ...binding.value, firstPageSingle: (event.target as HTMLInputElement).checked },
  })
</script>

<style lang="less" scoped>
:where(.view--manuscript-overview) {
  .preflight-results {
    margin-bottom: 16px;
  }

  .batch-pages {
    padding: 12px;
    margin-bottom: 12px;
    border: 1px solid var(--line);
    background: var(--surface);
  }

  .batch-pages .works,
  .batch-pages .sequence-list {
    max-height: 22vh;
    overflow: auto;
  }

  .batch-pages .works .field-label,
  .batch-pages .list-item {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }

  .batch-pages .media-img {
    width: 38px;
    height: 44px;
    object-fit: contain;
  }

  .book-tools,
  .book-commands,
  .binding-options,
  .book-actions,
  .content-item .section-heading-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .book-tools {
    justify-content: space-between;
    padding: 0 0 20px;
  }

  .book-commands .control-btn,
  .page-options,
  .single-cover {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .single-cover {
    gap: 6px;
    min-height: 30px;
    padding: 0 6px;
    margin: 0;
  }

  .binding-options {
    margin-bottom: 12px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .spread-grid {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  }

  .spread-leaves {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    background: var(--surface-raised);
  }

  .spread-leaves.is-native {
    grid-template-columns: minmax(0, 1fr);
  }

  .spread-leaves > .content-wrap + .content-wrap {
    border-left: 1px dashed var(--text-muted);
  }

  &.content-section {
    container-type: inline-size;
  }

  @container (min-width: 454px) {
    :where(.content-item).is-native-page {
      grid-column: span 2;
    }
  }

  .book-grid {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
  }

  .content-item {
    display: grid;
    gap: 8px;
    align-content: start;
    min-width: 0;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 11px;
    background: var(--surface);
    transition: border-color var(--motion-fast);
  }

  .content-item:hover {
    border-color: var(--line-strong);
  }

  .content-item[data-drop='before'] {
    box-shadow: -3px 0 var(--accent);
  }

  .content-item[data-drop='after'] {
    box-shadow: 3px 0 var(--accent);
  }

  .content-item .section-heading-row .emphasis-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .chapter-flag {
    flex: none;
    color: var(--text-muted);
  }

  .page-options {
    flex-shrink: 0;
    padding: 2px 5px;
    margin-left: auto;
    background: transparent;
  }

  .book-grid .section-heading-row {
    flex-wrap: nowrap;
  }

  .folio {
    padding: 3px 6px;
    border-radius: 5px;
    background: var(--accent-soft);
    color: var(--accent);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .book-actions {
    justify-content: space-between;
  }

  .content-item .tip-text {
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

  .thumb :where(.vector-img, .lucide) {
    filter: drop-shadow(0 3px 5px #0004);
  }

  .book-actions .control-btn {
    font-size: 12px;
  }

  .book-actions .pending-approval {
    padding: 3px 4px;
    border-color: transparent;
    background: transparent;
    color: #ebc896;
  }

  .book-actions .pending-approval:hover {
    background: var(--surface-raised);
  }

  .spread-leaves .thumb :where(.vector-img, .lucide) {
    filter: none;
  }

  .spread-leaves .thumb {
    display: block;
    padding: 0;
    border: 0;
  }

  .spread-leaves .tip-text {
    display: block;
    padding: 4px 8px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
