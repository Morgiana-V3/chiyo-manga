<script setup lang="ts">
import { restoreChatModel } from './board/workspace-chat-model'
import { useBackdropClose } from './backdrop-close'
import {
  computed,
  nextTick,
  onBeforeMount,
  onMounted,
  onUnmounted,
  ref,
  watch,
  type Directive,
} from 'vue'
import { CircleAlert, Info, X } from 'lucide-vue-next'
import { composition } from './board/composition-context'
import { isRegionTool } from './board/art-region'
import { regionReady, regionBusy } from './board/use-art-region'
import { allBoardItems } from '../../shared/board'
import AppTooltip from './components/AppTooltip.vue'
import QuickJumpDialog from './components/QuickJumpDialog.vue'
import ShortcutHelpDialog from './components/ShortcutHelpDialog.vue'
import MangaReaderModal from './components/MangaReaderModal.vue'
import AppMenu from './components/AppMenu.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import TabBar from './components/TabBar.vue'
import BoardsOverview from './components/BoardsOverview.vue'
import WorkspaceShell from './components/WorkspaceShell.vue'
import type { WorkspacePanel } from './components/WorkspaceLeftDock.vue'
import AssetViewerTab from './components/AssetViewerTab.vue'
import PinnedReference from './components/PinnedReference.vue'
import ContextMenu from './components/ContextMenu.vue'
import CandidateReview from './components/CandidateReview.vue'
import { cardImageId, ownerAnnotation } from '../../shared/board'
import CardAnnotationEditor from './components/CardAnnotationEditor.vue'
import AnnotationReviewModal from './components/AnnotationReviewModal.vue'
import AiSettingsDialog from './components/AiSettingsDialog.vue'
import McpDialog from './components/McpDialog.vue'
import FileReviewDialog from './components/FileReviewDialog.vue'
import PressPdfDialog from './components/PressPdfDialog.vue'
import ManuscriptExport from './components/ManuscriptExport.vue'
import {
  activeRegionId,
  documentKey,
  annotatingCardId,
  initializeDocument,
  aiSettingsOpen,
  candidateReview,
  canUndoNotice,
  confirmation,
  undoNotice,
  error,
  execute,
  file,
  mcpDialogOpen,
  manuscriptExportFormat,
  pressProof,
  notice,
  page,
  reviewingAnnotation,
  run,
  selected,
  state,
} from './editor'
import {
  activeTab,
  boardDeletion,
  confirmBoardDeletion,
  locateComposition,
  readerOpen,
  returnToBoard,
} from './session'
import { contextMenu, openMenu } from './context-menu'
import { renderWorkspacePage } from './print-page'

// Batch 1A provides a fixed board-deletion template. Supply action-specific text
// at the mount point while retaining its focus, dismissal and confirmation behavior.
const vConfirmationText: Directive<HTMLDialogElement, NonNullable<typeof confirmation.value>> = (
  dialog,
  { value },
) => {
  dialog.querySelector('h2')!.textContent = value.title
  dialog.querySelector('p')!.textContent = value.message
  dialog.querySelector('button.danger')!.textContent = value.action
}
function confirmAction() {
  const request = confirmation.value
  confirmation.value = undefined
  request?.confirm()
}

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
  [() => state.value?.project, documentKey],
  ([project, key], [previous, oldKey]) => {
    if (!project || !previous || key !== oldKey) {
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

const mcp = ref<InstanceType<typeof McpDialog>>()
const toastTarget = computed(() => {
  if (mcp.value?.dialog) {
    return mcp.value.dialog
  }
  return activeTab.value?.kind === 'board' && state.value && page.value ? '.canvas-surface' : 'body'
})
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

const reader = ref<InstanceType<typeof MangaReaderModal>>()
function readerShortcut(event: KeyboardEvent) {
  // Some drawing tools listen during window capture, before dialog events bubble.
  if (reader.value?.containsTarget(event.target)) {
    event.stopImmediatePropagation()
    reader.value.handleKey(event)
  }
}
onBeforeMount(() => window.addEventListener('keydown', readerShortcut, true))
onUnmounted(() => window.removeEventListener('keydown', readerShortcut, true))

const quickJumpOpen = ref(false)
const shortcutsOpen = ref(false)
watch(documentKey, () => {
  quickJumpOpen.value = false
  contextMenu.value = undefined
})
async function showTechnique(id: string) {
  returnToBoard()
  await nextTick()
  await workspace.value?.inspectTechnique(id)
}

async function toggleWorkspacePanel(next?: WorkspacePanel) {
  if (!workspace.value) {
    returnToBoard()
    await nextTick()
  }
  workspace.value?.togglePanel(next)
}

function shortcut(event: KeyboardEvent): void {
  if (
    contextMenu.value ||
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    document.querySelector('dialog[open]')
  ) {
    return
  }
  const modified = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (key === 'f5' && !modified && !event.altKey && state.value && !state.value.busy) {
    event.preventDefault()
    readerOpen.value = true
    return
  }
  if (modified && !event.altKey && !event.shiftKey && state.value && (key === 'k' || key === '/')) {
    event.preventDefault()
    if (key === 'k') {
      quickJumpOpen.value = true
    } else {
      shortcutsOpen.value = true
    }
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
  if (!modified && !event.altKey && key === '?') {
    event.preventDefault()
    shortcutsOpen.value = true
    return
  }
  if (modified && !event.altKey) {
    if (workspace.value && ['+', '=', '-'].includes(key)) {
      event.preventDefault()
      workspace.value.setZoom((workspace.value.zoom ?? 1) * (key === '-' ? 1 / 1.2 : 1.2))
    }
    if (key === 'a' && !event.shiftKey && workspace.value?.selectAll()) {
      event.preventDefault()
    }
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
      if (['edit-frame', 'hand'].some((tool) => tool === options.tool))
        throw new Error('当前画布不支持此工具')
      if (!composition.itemId) throw new Error('请先打开画布中的构图')
      if (options.tool === 'layout' && !page.value?.storyboard) throw new Error('请先打开分镜稿')
      if (isRegionTool(options.tool)) {
        if (!regionReady.value || regionBusy.value) throw new Error('请先选择可编辑的原始画稿')
        if (
          options.tool === 'region-erase' &&
          !selected.value?.regions?.some((r) => r.id === activeRegionId.value && !r.inverted)
        )
          throw new Error('请先选择要挖空的正选区域')
      }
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
    initializeDocument(await window.chiyo.state())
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
    <ConfirmDialog
      v-if="confirmation"
      :key="confirmation.title"
      v-confirmation-text="confirmation"
      name=""
      @cancel="confirmation = undefined"
      @confirm="confirmAction"
    />
    <ConfirmDialog
      v-else-if="boardDeletion"
      :key="boardDeletion.projectId + boardDeletion.id"
      :name="boardDeletion.name"
      @cancel="boardDeletion = undefined"
      @confirm="confirmBoardDeletion"
    />
    <PressPdfDialog
      v-if="pressProof"
      :key="pressProof.book.ticket"
      v-bind="pressProof"
      @close="pressProof = undefined"
    />
    <CandidateReview
      v-if="candidateReview"
      :key="
        [
          candidateReview.assetId,
          candidateReview.targetLayerId,
          candidateReview.sourceAssetId,
        ].join(':')
      "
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
      ref="mcp"
      @close="mcpDialogOpen = false"
    />

    <ManuscriptExport
      v-if="state && manuscriptExportFormat"
      :key="documentKey"
      :format="manuscriptExportFormat"
      @close="manuscriptExportFormat = undefined"
    />
    <MangaReaderModal
      v-if="readerOpen && state"
      ref="reader"
      :key="documentKey"
      :project="state.project"
      :initial-page-id="activeTab?.kind === 'board' ? composition.pageId : undefined"
      :busy="state.busy"
      @close="readerOpen = false"
      @edit="(pageId, layerId) => locateComposition(pageId, undefined, layerId)"
    />
    <QuickJumpDialog
      v-if="quickJumpOpen && state"
      :key="documentKey"
      @close="quickJumpOpen = false"
      @help="shortcutsOpen = true"
      @element="workspace?.focusElement($event)"
      @technique="showTechnique"
    />
    <ShortcutHelpDialog
      v-if="shortcutsOpen"
      @close="shortcutsOpen = false"
    />
    <FileReviewDialog
      v-if="state?.fileReview"
      :key="state.fileReview.ticket"
      :review="state.fileReview"
    />
    <AppMenu
      @shortcuts="shortcutsOpen = true"
      @jump="quickJumpOpen = true"
      @fit="workspace?.fit()"
      @zoom="workspace?.setZoom($event)"
    />
    <TabBar
      v-if="state && page"
      :panel="workspace?.panel"
      @toggle-panel="toggleWorkspacePanel"
      @jump="quickJumpOpen = true"
    />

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
        :key="documentKey"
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
      :to="toastTarget"
    >
      <div class="notification-stack">
        <Transition name="toast-pop">
          <div
            v-if="error || notice"
            class="message-bar"
            :class="{ error: !!error }"
            :role="error ? 'alert' : 'status'"
            @mouseenter="hoverToast(true)"
            @mouseleave="hoverToast(false)"
          >
            <CircleAlert
              v-if="error"
              :size="15"
            /><Info
              v-else
              :size="15"
            />
            <span :title="error || notice">{{ error || notice }}</span>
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
        </Transition>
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

.toast-pop-enter-active {
  transition:
    opacity var(--motion-panel) var(--ease-out),
    transform var(--motion-panel) var(--ease-out);
}

.toast-pop-leave-active {
  pointer-events: none;
  transition:
    opacity var(--motion-exit) var(--ease-in),
    transform var(--motion-exit) var(--ease-in);
}

.toast-pop-enter-from,
.toast-pop-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
</style>
