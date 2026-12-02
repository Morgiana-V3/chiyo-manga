<script setup lang="ts">
import { preflight, panelProgress } from '../../../shared/preflight'
import { layoutBalloonText } from '../balloon-text'
import { ensureFont } from '../font-loader'
import { computed, ref } from 'vue'
import {
  manuscriptPageRows,
  adoptedPages,
  isAdoptedPage,
  pageVariants,
  type Page,
} from '../../../shared/model'
import { bookSpreads, defaultBinding } from '../../../shared/book-spreads'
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
import { locateComposition, pagePlacement, placeBookSpread } from '../session'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import ManuscriptLettering from './ManuscriptLettering.vue'
import PsdImport from './PsdImport.vue'
import AppSelect from './AppSelect.vue'
import { artworkPages } from '../../../shared/artwork-pages'
import { isReference } from '../../../shared/draft-studio'
import { isBlankPage } from '../../../shared/model'
import { assetUrl, importAssets, page as activePage } from '../editor'

const project = computed(() => state.value?.project)
const checking = ref(false)
const showIssues = ref(false)
const showLettering = ref(false)
const psdImport = ref<InstanceType<typeof PsdImport>>()
const results = computed(() =>
  project.value && showIssues.value ? preflight(project.value, layoutBalloonText) : [],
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
const formalPages = computed(() => (project.value ? adoptedPages(project.value) : []))
const view = ref<'single' | 'spread'>('single')
const showStoryboardGuides = ref(true)
const hasStoryboardGuides = computed(() =>
  project.value?.pages.some((page) =>
    page.layers.some((layer) => layer.storyboardTechniques?.length),
  ),
)
const spreads = computed(() => {
  const book = project.value
  if (!book || view.value !== 'spread') return []
  const numbers = new Map(formalPages.value.map((page, index) => [page.id, index + 1]))
  return bookSpreads(book, binding.value).map((pair, index) => {
    const slots = pair.map((slot) => {
      if (slot === null) return null
      const page = book.pages[slot]
      return { page, number: numbers.get(page.id)! }
    })
    const [left, right] = slots
    const pageIds: [string, string] | undefined =
      left && right ? [left.page.id, right.page.id] : undefined
    const label =
      index === 0 && binding.value.firstPageSingle
        ? '封面/首页 P1'
        : slots
            .flatMap((slot) => (slot ? [slot.number] : []))
            .sort((a, b) => a - b)
            .map((n) => 'P' + n)
            .join(' — ')
    return { slots, pageIds, label }
  })
})
const groupedPages = computed(() => (project.value ? manuscriptPageRows(project.value) : []))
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
function addPage(): void {
  if (!project.value) {
    return
  }
  const refPage = formalPages.value.at(-1)
  const id = crypto.randomUUID()
  void execute({
    type: 'page.add',
    page: {
      id,
      name: `第 ${formalPages.value.length + 1} 页`,
      width: refPage?.width ?? 1200,
      height: refPage?.height ?? 1800,
      dpi: refPage?.dpi ?? 300,
      margin: refPage?.margin ?? 60,
      printRenderer: 'software-v1',
      layers: [],
    },
  })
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
      <strong>{{ formalPages.length }} 页书稿</strong
      ><button
        :disabled="checking"
        @click="checkBook"
      >
        整话预检
      </button>
      <button
        :aria-pressed="showLettering"
        @click="showLettering = !showLettering"
      >
        整话台词
      </button>
      <div
        class="book-view"
        role="group"
        aria-label="书稿视图"
      >
        <button
          :aria-pressed="view === 'single'"
          @click="view = 'single'"
        >
          单页
        </button>
        <button
          :aria-pressed="view === 'spread'"
          @click="view = 'spread'"
        >
          对页
        </button>
      </div>
      <button
        v-if="hasStoryboardGuides"
        :aria-pressed="showStoryboardGuides"
        @click="showStoryboardGuides = !showStoryboardGuides"
      >
        分镜指引
      </button>
      <button
        :aria-pressed="binding.firstPageSingle"
        :disabled="state?.busy"
        @click="
          execute({
            type: 'project.binding',
            binding: { ...binding, firstPageSingle: !binding.firstPageSingle },
          })
        "
      >
        首页单页
      </button>
      <button
        :disabled="state?.busy"
        @click="toggleDirection"
      >
        {{ binding.direction === 'rtl' ? '日漫 · RTL' : '常规 · LTR' }}
      </button>
      <button
        :disabled="state?.busy || project.pages.length >= 100"
        @click="addPage()"
      >
        新建空白页
      </button>
      <button
        :disabled="state?.busy"
        @click="importDraftPage"
      >
        导入底稿
      </button>
      <button
        :disabled="state?.busy"
        @click="openBatch"
      >
        从图片批量建页
      </button>
      <button
        :disabled="state?.busy"
        @click="psdImport?.choose()"
      >
        导入 PSD…
      </button>
      <button
        :disabled="state?.busy"
        @click="manuscriptExportFormat = 'cbz'"
      >
        书稿出稿…
      </button>
    </header>
    <PsdImport
      :key="project.id"
      ref="psdImport"
    />
    <ManuscriptLettering
      v-if="showLettering"
      :key="project.id"
      :pages="formalPages"
    />
    <aside
      v-if="showIssues"
      class="preflight-results"
      aria-label="整话预检结果"
    >
      <header>
        <strong>预检完成 · {{ results.length }} 项问题</strong
        ><button @click="showIssues = false">收起</button>
      </header>
      <button
        v-for="issue in results"
        :key="[issue.pageId, issue.kind, issue.layerId, issue.annotationId].join('/')"
        @click="locateComposition(issue.pageId, issue.annotationId, issue.layerId)"
      >
        {{ issue.label }}
      </button>
    </aside>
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
    <div
      v-if="view === 'spread'"
      class="spread-grid"
    >
      <article
        v-for="spread in spreads"
        :key="spread.label"
      >
        <strong>{{ spread.label }}</strong>
        <div class="spread-leaves">
          <div
            v-for="(slot, side) in spread.slots"
            :key="side"
          >
            <button
              v-if="slot"
              class="thumb"
              :aria-label="'定位到画布 · P' + slot.number + ' · ' + slot.page.name"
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
              >P{{ slot.number }} · {{ slot.page.name }} · {{ panelProgress(slot.page) }}</small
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
      v-else
      class="book-grid"
    >
      <article
        v-for="{ page, number } in groupedPages"
        :key="page.id"
        :draggable="isAdoptedPage(page) && !state?.busy"
        :data-drop="dropTarget?.id === page.id ? dropTarget.side : undefined"
        @dragstart="dragStart($event, page.id)"
        @dragover="isAdoptedPage(page) && dragOver($event, page.id)"
        @drop="drop($event, page.id)"
        @dragend="clearDrag"
      >
        <header>
          <strong>{{ number ? 'P' + number : '备选' }} · {{ page.name }}</strong
          ><small v-if="number && !isAdoptedPage(page)">备选</small>
        </header>
        <button
          class="thumb"
          :aria-label="'定位到画布 · ' + page.name"
          :disabled="state?.busy"
          @click="locateComposition(page.id)"
        >
          <ManuscriptThumbnail
            :page="page"
            :assets="project.assets"
            :storyboard-guides="showStoryboardGuides"
          />
        </button>
        <small
          >{{ panelProgress(page) }} · {{ page.width }} × {{ page.height }} ·
          {{ page.annotations?.length ?? 0 }} 条批注</small
        >
        <span :class="{ unplaced: !pagePlacement(page.id) }">{{
          pagePlacement(page.id)?.name ?? '未放置在画布上'
        }}</span>
        <div class="book-actions">
          <button
            :disabled="state?.busy"
            @click="locateComposition(page.id, undefined, undefined, true)"
          >
            分镜起稿
          </button>
          <button
            :disabled="state?.busy"
            @click="locateComposition(page.id)"
          >
            {{ pagePlacement(page.id) ? '定位到画布' : '放到当前画布' }}
          </button>
          <button
            :disabled="state?.busy || project.pages.length >= 100"
            @click="duplicatePageVariant(page.id)"
          >
            复制备选
          </button>
          <button
            v-if="isAdoptedPage(page)"
            :disabled="state?.busy || !canLeave(page)"
            @click="execute({ type: 'page.withdraw', pageId: page.id })"
          >
            转为备选
          </button>
          <button
            v-else
            :disabled="state?.busy"
            @click="adoptPageVariant(page.id)"
          >
            采用方案
          </button>
          <button
            :disabled="state?.busy || !canLeave(page)"
            @click="remove(page)"
          >
            删除页面
          </button>
        </div>
      </article>
    </div>
  </section>
</template>
<style scoped lang="less">
.preflight-results {
  display: grid;
  gap: 5px;
  padding: 10px;
  margin-bottom: 10px;
  max-height: 32vh;
  overflow: auto;
  border: 1px solid var(--line);
  background: var(--surface);
}

.preflight-results button {
  text-align: left;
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
.book-actions,
article header {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.book-tools {
  padding: 12px 0 18px;
}

.book-view {
  display: inline-flex;
  gap: 2px;
}

.book-tools button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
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

.spread-leaves > div + div {
  border-left: 1px dashed var(--text-muted);
}

.book-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 14px;
}

article {
  display: grid;
  align-content: start;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface);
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

.book-tools strong {
  margin-right: auto;
}

article small,
article span {
  color: var(--text-muted);
}

article .unplaced {
  color: var(--accent);
}

.thumb {
  width: 100%;
  height: 180px;
  padding: 6px;
  background: var(--surface-raised);
}

.book-actions button {
  font-size: 11px;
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

.preflight-results header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
</style>
