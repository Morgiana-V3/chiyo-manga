<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import {
  LayoutGrid,
  BookOpen,
  Plus,
  Copy,
  Star,
  Trash2,
  ImagePlus,
  MapPin,
  ArrowLeftRight,
  LayoutDashboard,
} from 'lucide-vue-next'
import { adoptedPages, isAdoptedPage, pageVariants, type Page } from '../../../shared/model'
import { bookSpreads, defaultBinding } from '../../../shared/book-spreads'
import { artworkLayers } from '../../../shared/layers'
import {
  adoptPageVariant,
  duplicatePageVariant,
  execute,
  importDraftPage,
  removePageVariant,
  state,
} from '../editor'
import { openBoardTab, openPageTab } from '../session'
import PanelClips from './PanelClips.vue'
import LayerArtwork from './LayerArtwork.vue'

const mode = ref<'grid' | 'spread'>('grid')
const cardScale = ref<'sm' | 'md' | 'lg'>('md')
const draggedId = ref('')
const dropTarget = ref<{ id: string; side: 'before' | 'after' }>()
const visibleIds = ref(new Set<string>())
const container = ref<HTMLElement>()
let observer: IntersectionObserver | undefined

const project = computed(() => state.value?.project)
const binding = computed(() => project.value?.binding ?? defaultBinding)

const formalPages = computed(() => (project.value ? adoptedPages(project.value) : []))

const spreads = computed(() => {
  if (!project.value) {
    return []
  }
  return bookSpreads(project.value, binding.value).map(([leftIndex, rightIndex]) => ({
    left: leftIndex !== null ? project.value!.pages[leftIndex] : null,
    right: rightIndex !== null ? project.value!.pages[rightIndex] : null,
  }))
})

function variantsOf(entry: Page): Page[] {
  if (!project.value) {
    return [entry]
  }
  return pageVariants(project.value, entry)
}

function formalNumber(entry: Page): number {
  return formalPages.value.findIndex((p) => p.id === entry.id) + 1
}

function observeCard(el: Element | null, id: string): void {
  if (!el || !observer) {
    return
  }
  el.setAttribute('data-page-id', id)
  observer.observe(el)
}

function addPage(anchor?: Page, side: 'before' | 'after' = 'after'): void {
  if (!project.value) {
    return
  }
  const refPage = anchor ?? formalPages.value[formalPages.value.length - 1]
  const id = crypto.randomUUID()
  void execute({
    type: 'page.add',
    anchor: anchor ? { id: anchor.id, side } : undefined,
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

async function createVariant(entry: Page): Promise<void> {
  const createdId = await duplicatePageVariant(entry.id)
  if (createdId) {
    openPageTab(createdId)
  }
}

async function compareOnBoard(entry: Page): Promise<void> {
  if (!project.value) {
    return
  }
  const group = variantsOf(entry)
  const existing = project.value.board?.items ?? []
  const groupIds = new Set(group.map((variant) => variant.id))
  const existingGroupCards = existing.filter(
    (item) => item.kind === 'page' && groupIds.has(item.pageId),
  )
  let maxZ = Math.max(0, ...existing.map((item) => item.z))
  let offsetX = existingGroupCards.length
    ? Math.max(...existingGroupCards.map((item) => item.x + item.width + 36))
    : 100
  const baseY = existingGroupCards.length ? existingGroupCards[0].y : 90
  for (const variant of group) {
    if (existing.some((item) => item.kind === 'page' && item.pageId === variant.id)) {
      continue
    }
    maxZ += 1
    await execute({
      type: 'board.item.add',
      item: {
        id: crypto.randomUUID(),
        kind: 'page',
        pageId: variant.id,
        x: Math.min(50000, offsetX),
        y: baseY,
        width: 360,
        height: 540,
        z: maxZ,
      },
    })
    offsetX += 400
  }
  openBoardTab()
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

onMounted(() => {
  // Pre-seed visible set with first 16 pages so initial paint is instant.
  for (const p of (project.value?.pages ?? []).slice(0, 16)) {
    visibleIds.value.add(p.id)
  }
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const id = entry.target.getAttribute('data-page-id')
        if (id && entry.isIntersecting) {
          visibleIds.value.add(id)
        }
      }
    },
    { root: container.value, rootMargin: '240px' },
  )
})

onUnmounted(() => {
  observer?.disconnect()
})
</script>

<template>
  <section
    v-if="project"
    ref="container"
    class="overview-stage"
    aria-label="漫画页面总览"
  >
    <header class="overview-toolbar">
      <div class="toolbar-left">
        <h2>页面总览 · 共 {{ formalPages.length }} 页正式成稿</h2>
        <div class="mode-switch">
          <button
            type="button"
            :class="{ active: mode === 'grid' }"
            @click="mode = 'grid'"
          >
            <LayoutGrid :size="14" />纵向网格
          </button>
          <button
            type="button"
            :class="{ active: mode === 'spread' }"
            @click="mode = 'spread'"
          >
            <BookOpen :size="14" />跨页对开
          </button>
        </div>
        <div
          v-if="mode === 'grid'"
          class="size-switch"
        >
          <button
            type="button"
            :class="{ active: cardScale === 'sm' }"
            @click="cardScale = 'sm'"
          >
            小
          </button>
          <button
            type="button"
            :class="{ active: cardScale === 'md' }"
            @click="cardScale = 'md'"
          >
            中
          </button>
          <button
            type="button"
            :class="{ active: cardScale === 'lg' }"
            @click="cardScale = 'lg'"
          >
            大
          </button>
        </div>
        <button
          v-if="mode === 'spread'"
          type="button"
          @click="toggleDirection"
        >
          <ArrowLeftRight :size="13" />
          {{ binding.direction === 'rtl' ? '日式右开（从右往左翻）' : '左开（从左往右翻）' }}
        </button>
      </div>
      <div class="toolbar-right">
        <button
          type="button"
          :disabled="state?.busy"
          @click="importDraftPage"
        >
          <ImagePlus :size="14" />导入 NAI 底稿页
        </button>
        <button
          type="button"
          class="primary"
          :disabled="state?.busy || project.pages.length >= 100"
          @click="addPage()"
        >
          <Plus :size="14" />新建正式页
        </button>
      </div>
    </header>

    <div
      v-if="mode === 'grid'"
      class="overview-grid"
      :class="`scale-${cardScale}`"
    >
      <article
        v-for="entry in formalPages"
        :key="entry.id"
        :ref="(el) => observeCard(el as Element | null, entry.id)"
        class="page-card"
        :data-drop="dropTarget?.id === entry.id ? dropTarget.side : undefined"
        :draggable="!state?.busy"
        @dragstart="dragStart($event, entry.id)"
        @dragover="dragOver($event, entry.id)"
        @drop="drop($event, entry.id)"
        @dragend="clearDrag"
      >
        <div class="card-head">
          <span class="page-num">P{{ formalNumber(entry) }}</span>
          <strong class="card-title">{{ entry.name }}</strong>
          <span
            v-if="entry.annotations?.length"
            class="ann-pill"
            title="批注数量"
          >
            <MapPin :size="11" />{{ entry.annotations.length }}
          </span>
        </div>

        <button
          type="button"
          class="card-thumb"
          @click="openPageTab(entry.id)"
        >
          <svg
            v-if="visibleIds.has(entry.id)"
            :viewBox="`0 0 ${entry.width} ${entry.height}`"
          >
            <rect
              :width="entry.width"
              :height="entry.height"
              fill="#ffffff"
            />
            <PanelClips
              :panels="entry.layers.filter((item) => item.kind === 'panel')"
              :prefix="`ov-${entry.id}-`"
            />
            <LayerArtwork
              :layers="artworkLayers(entry.layers, 'final')"
              :clip-prefix="`ov-${entry.id}-`"
            />
          </svg>
          <span
            v-else
            class="muted"
          >
            预览加载中…
          </span>
        </button>

        <div class="card-actions">
          <button
            type="button"
            class="compact-btn"
            @click="openPageTab(entry.id)"
          >
            编辑此页
          </button>
          <button
            type="button"
            class="compact-btn"
            title="复制一个备选方案页并排对比修改"
            :disabled="state?.busy || project.pages.length >= 100"
            @click="createVariant(entry)"
          >
            <Copy :size="12" />复制方案
          </button>
          <button
            type="button"
            class="compact-btn board-compare-btn"
            :title="
              variantsOf(entry).length > 1
                ? '将该页所有备选方案摆上无限工作板并排对比'
                : '将该页摆上无限工作板'
            "
            :disabled="state?.busy"
            @click="compareOnBoard(entry)"
          >
            <LayoutDashboard :size="12" />{{
              variantsOf(entry).length > 1 ? '全部方案上板对比' : '摆上工作板'
            }}
          </button>
        </div>

        <div
          v-if="variantsOf(entry).length > 1"
          class="variants-box"
        >
          <div class="variants-header">
            <span>同页备选方案（{{ variantsOf(entry).length }} 份）</span>
          </div>
          <div
            v-for="variant in variantsOf(entry)"
            :key="variant.id"
            class="variant-row"
            :class="{ adopted: isAdoptedPage(variant) }"
          >
            <button
              type="button"
              class="variant-open"
              @click="openPageTab(variant.id)"
            >
              <Star
                v-if="isAdoptedPage(variant)"
                :size="11"
                class="star-icon"
              />
              <span>{{ variant.name }}</span>
            </button>
            <button
              v-if="!isAdoptedPage(variant)"
              type="button"
              class="mini-btn"
              title="切换为本页正式采用版本"
              :disabled="state?.busy"
              @click="adoptPageVariant(variant.id)"
            >
              采用
            </button>
            <button
              v-if="!isAdoptedPage(variant)"
              type="button"
              class="icon-button mini-del"
              title="删除此备选方案"
              aria-label="删除此备选方案"
              :disabled="state?.busy"
              @click="removePageVariant(variant.id)"
            >
              <Trash2 :size="12" />
            </button>
          </div>
        </div>
      </article>
    </div>

    <div
      v-else
      class="spread-list"
    >
      <div
        v-for="(pair, idx) in spreads"
        :key="idx"
        class="spread-row"
      >
        <div
          v-for="(slot, sideIdx) in [pair.left, pair.right]"
          :key="sideIdx"
          class="spread-slot"
        >
          <template v-if="slot">
            <button
              type="button"
              class="spread-page-btn"
              @click="openPageTab(slot.id)"
            >
              <svg :viewBox="`0 0 ${slot.width} ${slot.height}`">
                <rect
                  :width="slot.width"
                  :height="slot.height"
                  fill="#ffffff"
                />
                <PanelClips
                  :panels="slot.layers.filter((item) => item.kind === 'panel')"
                  :prefix="`sp-${slot.id}-`"
                />
                <LayerArtwork
                  :layers="artworkLayers(slot.layers, 'final')"
                  :clip-prefix="`sp-${slot.id}-`"
                />
              </svg>
              <span class="spread-caption">P{{ formalNumber(slot) }} · {{ slot.name }}</span>
            </button>
          </template>
          <div
            v-else
            class="spread-empty"
          >
            <span>留空位</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped lang="less">
.overview-stage {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  background: #1b1c20;
}

.overview-toolbar {
  position: sticky;
  top: 0;
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 18px;
  background: #232429;
  border-bottom: 1px solid var(--line);
}

.toolbar-left,
.toolbar-right,
.mode-switch,
.size-switch {
  display: flex;
  align-items: center;
  gap: 6px;
}

.overview-grid {
  display: grid;
  gap: 16px;
  padding: 18px;
  align-items: start;
}

.scale-sm {
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
}

.scale-md {
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
}

.scale-lg {
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
}

.page-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: #25262c;
  border: 1px solid var(--line);
  border-radius: 8px;

  &[data-drop='before'] {
    box-shadow: -3px 0 0 var(--accent);
  }

  &[data-drop='after'] {
    box-shadow: 3px 0 0 var(--accent);
  }
}

.card-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.page-num {
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 700;
  color: #191a1e;
  background: var(--accent);
  border-radius: 10px;
}

.card-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ann-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  font-size: 10px;
  color: #8cc9f8;
  background: #223b52;
  border-radius: 8px;
}

.card-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 2 / 3;
  padding: 6px;
  background: #17181c;
  border: 1px solid #32343d;
  border-radius: 5px;

  svg {
    max-width: 100%;
    max-height: 100%;
    box-shadow: 0 4px 12px rgb(0 0 0 / 45%);
  }
}

.card-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.board-compare-btn {
  grid-column: 1 / -1;
}

.compact-btn {
  min-height: 26px;
  padding: 3px 8px;
  font-size: 11px;
}

.variants-box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 6px;
  border-top: 1px dashed #3e404a;
}

.variants-header {
  font-size: 10px;
  color: var(--text-muted);
}

.variant-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 4px;
  border-radius: 4px;
  background: #1f2025;

  &.adopted {
    background: #2f2a30;
    border: 1px solid #59444f;
  }
}

.variant-open {
  flex: 1;
  min-width: 0;
  justify-content: flex-start;
  min-height: 22px;
  padding: 2px 4px;
  font-size: 11px;
  background: transparent;
  border: 0;

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.star-icon {
  color: #e8b86d;
  flex-shrink: 0;
}

.mini-btn {
  min-height: 22px;
  padding: 1px 6px;
  font-size: 10px;
}

.mini-del {
  min-width: 22px;
  min-height: 22px;
}

.spread-list {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
  padding: 24px;
}

.spread-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(220px, 420px));
  gap: 6px;
  padding: 12px;
  background: #24252a;
  border: 1px solid var(--line);
  border-radius: 8px;
}

.spread-slot {
  display: flex;
  flex-direction: column;
}

.spread-page-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px;
  background: #18191d;

  svg {
    width: 100%;
    max-height: 62vh;
  }
}

.spread-caption {
  font-size: 11px;
  color: var(--text-muted);
}

.spread-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 240px;
  color: #5b5d69;
  border: 1px dashed #353740;
  border-radius: 6px;
}
</style>
