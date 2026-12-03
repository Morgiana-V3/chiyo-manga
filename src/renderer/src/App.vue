<script setup lang="ts">
import { restoreChatModel } from './board/workspace-chat-model'
import { useBackdropClose } from './backdrop-close'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { composition } from './board/composition-context'
import { allBoardItems } from '../../shared/board'
import AppTooltip from './components/AppTooltip.vue'
import AppMenu from './components/AppMenu.vue'
import TabBar from './components/TabBar.vue'
import BoardsOverview from './components/BoardsOverview.vue'
import WorkspaceShell from './components/WorkspaceShell.vue'
import AssetViewerTab from './components/AssetViewerTab.vue'
import PinnedReference from './components/PinnedReference.vue'
import ContextMenu from './components/ContextMenu.vue'
import CandidateReview from './components/CandidateReview.vue'
import { cardImageId, ownerAnnotation } from '../../shared/board'
import { annotatingCardId } from './editor'
import CardAnnotationEditor from './components/CardAnnotationEditor.vue'
import AnnotationReviewModal from './components/AnnotationReviewModal.vue'
import AiSettingsDialog from './components/AiSettingsDialog.vue'
import McpDialog from './components/McpDialog.vue'
import ManuscriptExport from './components/ManuscriptExport.vue'
import {
  activeRegionId,
  aiSettingsOpen,
  candidateReview,
  canUndoNotice,
  undoNotice,
  error,
  execute,
  file,
  mcpDialogOpen,
  manuscriptExportFormat,
  notice,
  page,
  reviewingAnnotation,
  run,
  selected,
  state,
} from './editor'
import { activeTab } from './session'
import { contextMenu, openMenu } from './context-menu'
import { renderWorkspacePage } from './print-page'

document.documentElement.spellcheck = false
watch(
  () => state.value?.project.name,
  (name) => {
    document.title = name ? name + ' · Chiyo Manga' : 'Chiyo Manga'
  },
  { immediate: true },
)
// Queue cancellation uses the existing preload API for all board deletion entry points,
// including redo and changes published by the host.
watch(
  () => state.value?.project,
  (project, previous) => {
    if (!previous || previous.id !== project?.id) {
      return
    }
    const running = new Map(
      allBoardItems(previous).flatMap((item) =>
        'recipe' in item && item.status === 'running'
          ? [[item.id, item.displayedAssetId] as const]
          : [],
      ),
    )
    if (running.size) {
      for (const item of allBoardItems(project)) {
        if (!('recipe' in item) || !running.has(item.id)) {
          continue
        }
        if (item.status === 'failed') {
          error.value = item.errorMessage || '生图失败'
        } else if (
          item.status === 'idle' &&
          item.displayedAssetId &&
          running.get(item.id) !== item.displayedAssetId
        ) {
          notice.value = (item.title || '生图') + ' · 已生成'
        }
      }
    }
  },
  { flush: 'sync' },
)
const workspace = ref<InstanceType<typeof WorkspaceShell>>()
let unsubscribe: (() => void) | undefined

const visibleNotice = computed(() => (notice.value.startsWith('已复制') ? '' : notice.value))
function dismissToast() {
  notice.value = ''
  error.value = ''
}
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let remaining = 3200
let started = 0
const toastHovered = ref(false)
function startTimer() {
  clearTimeout(noticeTimer)
  if (notice.value && !toastHovered.value) {
    started = performance.now()
    noticeTimer = setTimeout(() => {
      notice.value = ''
    }, remaining)
  }
}
function hoverToast(hover: boolean) {
  toastHovered.value = hover
  if (hover) {
    clearTimeout(noticeTimer)
    remaining = Math.max(0, remaining - (performance.now() - started))
  } else {
    startTimer()
  }
}
watch(notice, () => {
  remaining = canUndoNotice.value ? 6500 : 3200
  toastHovered.value = false
  startTimer()
})
onUnmounted(() => clearTimeout(noticeTimer))
const annotationCard = computed(
  () =>
    state.value &&
    allBoardItems(state.value.project).find(
      (c) => c.id === annotatingCardId.value && cardImageId(c),
    ),
)
const reviewTarget = computed(() => {
  const target = reviewingAnnotation.value
  const annotation =
    target &&
    state.value &&
    ownerAnnotation(state.value.project, target.pageId, target.annotationId)
  return target && annotation ? { pageId: target.pageId, annotation } : undefined
})

function shortcut(event: KeyboardEvent): void {
  if (contextMenu.value) {
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    void file('save')
    return
  }
  const target = event.target as HTMLElement
  if (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.isContentEditable ||
    state.value?.busy
  ) {
    return
  }
  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase()
    if (event.key === '0') {
      event.preventDefault()
      const view = workspace.value
      view?.fit()
    }
    if (event.key === '1') {
      event.preventDefault()
      const view = workspace.value
      view?.setZoom(1)
    }
    if (key === 'o') {
      event.preventDefault()
      void file('open')
    }
    if (key === 'z') {
      event.preventDefault()
      void execute({ type: event.shiftKey ? 'history.redo' : 'history.undo' })
    }
    if (key === 'y') {
      event.preventDefault()
      void execute({ type: 'history.redo' })
    }
    return
  }
}

useBackdropClose()
onMounted(async () => {
  void run(restoreChatModel)
  window.chiyoRenderPage = (pageId, panelId, view) =>
    renderWorkspacePage(state.value?.project.pages, pageId ?? page.value?.id, panelId, view)
  window.chiyoSetView = (options) => {
    if (options.reviewAssetId !== undefined) {
      if (
        options.reviewAssetId &&
        !state.value?.project.assets.some((asset) => asset.id === options.reviewAssetId)
      ) {
        throw new Error('候选素材不存在')
      }
      candidateReview.value = options.reviewAssetId
        ? {
            assetId: options.reviewAssetId,
            targetLayerId: selected.value?.id,
            sourceAssetId: selected.value?.assetId,
          }
        : undefined
    }
    if (options.regionId !== undefined) {
      if (
        options.regionId &&
        !selected.value?.regions?.some((region) => region.id === options.regionId)
      ) {
        throw new Error('当前画稿中没有这个选区')
      }
      activeRegionId.value = options.regionId ?? undefined
    }
    if (options.tool) {
      if (['region', 'region-erase', 'edit-frame', 'hand'].some((tool) => tool === options.tool))
        throw new Error('当前画布不支持此工具')
      if (!composition.itemId) throw new Error('请先打开画布中的构图')
      composition.tool = options.tool as typeof composition.tool
    }
    if (
      options.leftTab === 'layers' ||
      options.leftTab === 'assets' ||
      options.leftTab === 'library' ||
      options.leftTab === 'elements'
    )
      workspace.value?.switchPanel(options.leftTab)
    else if (options.leftTab) throw new Error('当前画布不支持此侧栏')
    if (options.rightTab && options.rightTab !== 'properties')
      throw new Error('当前画布不支持此侧栏')
    if (options.zoom !== undefined) workspace.value?.setZoom(options.zoom)
    if (options.fit) workspace.value?.fit()
    if (options.showGuides !== undefined) composition.showGuides = options.showGuides
    return {
      tool: composition.tool,
      leftTab: workspace.value?.panel,
      rightTab: 'properties',
      zoom: workspace.value?.zoom,
      showGuides: composition.showGuides,
    }
  }

  unsubscribe = window.chiyo.onState((next) => {
    state.value = next
    if (next.proposals.some((proposal) => proposal.status === 'pending')) {
      mcpDialogOpen.value = true
    }
  })

  await run(async () => {
    state.value = await window.chiyo.state()
  })
  window.addEventListener('keydown', shortcut)
})

onUnmounted(() => {
  unsubscribe?.()
  window.removeEventListener('keydown', shortcut)
})
</script>

<template>
  <div
    class="application"
    @contextmenu="
      openMenu($event, [
        {
          label: '撤销',
          shortcut: 'Ctrl+Z',
          disabled: !state?.canUndo || state?.busy,
          run: () => execute({ type: 'history.undo' }),
        },
        {
          label: '重做',
          shortcut: 'Ctrl+Y',
          disabled: !state?.canRedo || state?.busy,
          run: () => execute({ type: 'history.redo' }),
        },
        { label: '保存工程', shortcut: 'Ctrl+S', run: () => file('save') },
      ])
    "
  >
    <AppTooltip />
    <ContextMenu />
    <PinnedReference />
    <CandidateReview
      v-if="candidateReview"
      v-bind="candidateReview"
      @close="candidateReview = undefined"
    />
    <CardAnnotationEditor
      v-if="annotationCard"
      :key="annotationCard.id"
      :card-id="annotationCard.id"
      @close="annotatingCardId = undefined"
    />
    <AnnotationReviewModal
      v-if="reviewTarget"
      :key="reviewTarget.pageId + reviewTarget.annotation.id"
      v-bind="reviewTarget"
      @close="reviewingAnnotation = undefined"
    />
    <AiSettingsDialog
      v-if="aiSettingsOpen"
      @close="aiSettingsOpen = false"
    />
    <McpDialog
      v-if="mcpDialogOpen"
      @close="mcpDialogOpen = false"
    />

    <ManuscriptExport
      v-if="state && manuscriptExportFormat"
      :key="state.project.id"
      :format="manuscriptExportFormat"
      @close="manuscriptExportFormat = undefined"
    />
    <AppMenu
      @fit="workspace?.fit()"
      @zoom="workspace?.setZoom($event)"
    />
    <TabBar v-if="state && page" />

    <main
      v-if="state && activeTab?.kind === 'boards-overview'"
      class="full-stage"
    >
      <BoardsOverview />
    </main>
    <main
      v-else-if="state && page && activeTab?.kind === 'board'"
      class="full-stage"
    >
      <WorkspaceShell
        :key="state.project.id"
        ref="workspace"
        :board-id="activeTab.boardId"
        :name="activeTab.name"
      />
    </main>

    <main
      v-else-if="state && activeTab?.kind === 'asset'"
      class="full-stage"
    >
      <AssetViewerTab :asset-id="activeTab.assetId" />
    </main>

    <div
      v-else
      class="loading-state"
    >
      正在打开作品…
    </div>
    <Teleport
      defer
      :disabled="activeTab?.kind !== 'board' || !state || !page"
      :to="activeTab?.kind === 'board' && state && page ? '.canvas-surface' : 'body'"
    >
      <div class="notification-stack">
        <div
          v-if="error || visibleNotice"
          class="message-bar"
          :class="{ error: !!error }"
          :role="error ? 'alert' : 'status'"
          @mouseenter="hoverToast(true)"
          @mouseleave="hoverToast(false)"
        >
          <span :title="error || visibleNotice">{{ error || visibleNotice }}</span>
          <button
            v-if="canUndoNotice"
            :disabled="state?.busy"
            @click="undoNotice"
          >
            撤销
          </button>
          <button
            class="icon-button"
            aria-label="关闭提示"
            @click="dismissToast"
          >
            <X :size="14" />
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped lang="less">
.full-stage {
  display: flex;
  flex: 1;
  min-height: 0;
}
</style>
