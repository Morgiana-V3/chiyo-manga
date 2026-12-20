<template>
  <div
    class="page--app application"
    @contextmenu="openProjectMenu"
  >
    <Tooltip />
    <ContextMenu />
    <PinnedReference />
    <ConfirmDialog
      v-if="confirmation"
      :key="confirmation.title"
      :title="confirmation.title"
      :message="confirmation.message"
      :action="confirmation.action"
      @cancel="editorFeedback.dismissConfirmation()"
      @confirm="confirmAction"
    />
    <ConfirmDialog
      v-else-if="boardDeletion"
      :key="boardDeletion.projectId + boardDeletion.id"
      title="删除画布"
      :message="'删除「' + boardDeletion.name + '」及其中的画布元素？'"
      action="删除画布"
      @cancel="workspaceService.cancelBoardDeletion()"
      @confirm="workspaceService.confirmBoardDeletion"
    />
    <PressPdfDialog
      v-if="pressProof"
      :key="pressProof.book.ticket"
      v-bind="pressProof"
      @close="editorReview.closePressProof()"
    />
    <CandidateReviewDialog
      v-if="candidateReview"
      :key="
        [
          candidateReview.assetId,
          candidateReview.targetLayerId,
          candidateReview.sourceAssetId,
        ].join(':')
      "
      v-bind="candidateReview"
      @close="editorReview.closeCandidate()"
    />
    <CardAnnotationDialog
      v-if="annotationCard"
      :key="annotationCard.id"
      :card-id="annotationCard.id"
      :draft-id="annotatingCard?.draftId"
      @close="editorReview.closeAnnotation()"
    />
    <AnnotationReviewDialog
      v-if="reviewTarget"
      :key="reviewTarget.pageId + reviewTarget.annotation.id"
      v-bind="reviewTarget"
      @close="editorReview.closeReview()"
    />
    <AiSettingsDialog
      v-if="isAiSettingsOpen"
      @close="editorDialog.closeSettings()"
    />
    <RecentProjectsDialog
      v-if="isRecentProjectsOpen"
      @close="editorDialog.closeRecent()"
    />
    <McpDialog
      v-if="isMcpDialogOpen"
      @close="editorDialog.closeMcp()"
    />

    <ManuscriptExportDialog
      v-if="state && manuscriptExportFormat"
      :key="documentKey"
      :format="manuscriptExportFormat"
      @close="editorReview.closeExport()"
    />
    <MangaReaderDialog
      v-if="isReaderOpen && state"
      ref="reader"
      :key="documentKey"
      :project="state.project"
      :initial-page-id="activeTab?.kind === 'board' ? composition.pageId : undefined"
      :busy="state.busy"
      @close="workspaceService.closeReader()"
      @edit="
        (pageId, layerId) =>
          workspaceService.locateComposition({ pageId, annotationId: undefined, layerId })
      "
    />
    <QuickJumpDialog
      v-if="isQuickJumpOpen && state"
      :key="documentKey"
      @close="isQuickJumpOpen = false"
      @help="isShortcutsOpen = true"
      @element="workspace?.focusElement($event)"
      @technique="showTechnique"
    />
    <ShortcutHelpDialog
      v-if="isShortcutsOpen"
      @close="isShortcutsOpen = false"
    />
    <FileReviewDialog
      v-if="state?.fileReview"
      :key="state.fileReview.ticket"
      :review="state.fileReview"
    />
    <WorkspaceMenu
      @shortcuts="isShortcutsOpen = true"
      @jump="isQuickJumpOpen = true"
      @fit="workspace?.fit()"
      @zoom="workspace?.setZoom($event)"
    />
    <TabBar
      v-if="state && page"
      :panel="workspace?.panel"
      @toggle-panel="toggleWorkspacePanel"
      @jump="isQuickJumpOpen = true"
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
      :key="documentKey"
      defer
      :to="toastTarget"
    >
      <div class="page--app notification-stack">
        <Transition name="toast-pop">
          <div
            v-if="(error || notice) && !hasInlineError"
            class="message-bar"
            :class="{ 'is-error': !!error }"
            :role="error ? 'alert' : 'status'"
            @mouseenter="isToastHovered = true"
            @mouseleave="isToastHovered = false"
            @focusin="isToastFocused = true"
            @focusout="isToastFocused = false"
            @pointerdown.stop
            @wheel.stop
          >
            <CircleAlert
              v-if="error"
              :size="15"
            /><Info
              v-else
              :size="15"
            />
            <span class="item-text">{{ error || notice }}</span>
            <button
              v-if="!error && canUndoNotice"
              class="control-btn"
              :disabled="state?.busy"
              @click="commandService.undoNotice"
            >
              撤销
            </button>
            <button
              class="icon-button control-btn"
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

<script lang="ts" setup>
/** 装配桌面工作台、全局对话框和提示层，按当前标签切换画布、总览与试读内容。 */
import {
  computed,
  nextTick,
  onBeforeMount,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { CircleAlert, Info, X } from 'lucide-vue-next'

import { menuService, contextMenu } from '@/renderer/src/store/context-menu'
import {
  workspaceService,
  activeTab,
  boardDeletion,
  isReaderOpen,
} from '@/renderer/src/store/workspace'
import { allBoardItems, cardImageId, ownerAnnotation } from '@/shared/board/element'
import { composition } from '@/renderer/src/store/composition-context'
import Tooltip from '@/renderer/src/component/Tooltip.vue'
import QuickJumpDialog from '@/renderer/src/view/workspace/QuickJumpDialog.vue'
import ShortcutHelpDialog from '@/renderer/src/view/workspace/ShortcutHelpDialog.vue'
import MangaReaderDialog from '@/renderer/src/view/book/MangaReaderDialog.vue'
import WorkspaceMenu from '@/renderer/src/view/workspace/WorkspaceMenu.vue'
import ConfirmDialog from '@/renderer/src/component/ConfirmDialog.vue'
import TabBar from '@/renderer/src/view/workspace/TabBar.vue'
import BoardsOverview from '@/renderer/src/view/board/BoardsOverview.vue'
import WorkspaceShell from '@/renderer/src/view/workspace/WorkspaceShell.vue'
import type { WorkspaceLeftDockPanel } from '@/renderer/src/view/workspace/WorkspaceLeftDock'
import AssetViewerTab from '@/renderer/src/view/asset/AssetViewerTab.vue'
import PinnedReference from '@/renderer/src/view/asset/PinnedReference.vue'
import ContextMenu from '@/renderer/src/view/workspace/ContextMenu.vue'
import CandidateReviewDialog from '@/renderer/src/view/review/CandidateReviewDialog.vue'
import CardAnnotationDialog from '@/renderer/src/view/review/CardAnnotationDialog.vue'
import AnnotationReviewDialog from '@/renderer/src/view/review/AnnotationReviewDialog.vue'
import AiSettingsDialog from '@/renderer/src/view/agent/AiSettingsDialog.vue'
import McpDialog from '@/renderer/src/view/agent/McpDialog.vue'
import RecentProjectsDialog from '@/renderer/src/view/workspace/RecentProjectsDialog.vue'
import FileReviewDialog from '@/renderer/src/view/workspace/FileReviewDialog.vue'
import PressPdfDialog from '@/renderer/src/view/export/PressPdfDialog.vue'
import ManuscriptExportDialog from '@/renderer/src/view/export/ManuscriptExportDialog.vue'
import {
  editorFeedback,
  editorReview,
  editorDialog,
  documentKey,
  annotatingCard,
  isAiSettingsOpen,
  candidateReview,
  canUndoNotice,
  confirmation,
  error,
  isMcpDialogOpen,
  isRecentProjectsOpen,
  manuscriptExportFormat,
  pressProof,
  notice,
  page,
  reviewingAnnotation,
  state,
  documentService,
  commandService,
} from '@/renderer/src/service/editor'
import { useBackdropClose } from '@/renderer/src/lib/backdrop-close'
import { useWorkspaceHost } from '@/renderer/src/hook/workspace'

const confirmAction = () => {
  const request = confirmation.value
  editorFeedback.dismissConfirmation()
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
// 所有画布删除入口都通过同一接口取消排队任务，包括重做和主进程发布的删除。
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
          editorFeedback.reportError(item.errorMessage || '生图失败')
        } else if (
          item.status === 'idle' &&
          item.displayedAssetId &&
          running.get(item.id) !== item.displayedAssetId
        ) {
          editorFeedback.notify((item.title || '生图') + ' · 已生成')
        }
      }
    }
  },
  { flush: 'sync' },
)
const workspace = ref<InstanceType<typeof WorkspaceShell>>()

const messageDialog = shallowRef<HTMLDialogElement>()
const toastTarget = computed(
  () =>
    messageDialog.value ??
    (activeTab.value?.kind === 'board' && state.value && page.value ? '.canvas-surface' : 'body'),
)
// 新消息送到当前模态框，保留对话框已有的行内错误。
const hasInlineError = ref(false)
const locateMessage = () => {
  const stack = document.querySelectorAll<HTMLDialogElement>('dialog[open]:not(.is-closing)')
  const modal =
    Array.from(stack).find((d) => d.contains(document.activeElement)) ?? stack[stack.length - 1]
  hasInlineError.value = !!(
    error.value &&
    modal &&
    Array.from(modal.querySelectorAll('[role="alert"]')).some(
      (alert) => !alert.closest('.notification-stack') && alert.textContent?.includes(error.value),
    )
  )
  messageDialog.value = modal
}
const dialogClosed = (event: Event) => {
  if (event.target === messageDialog.value) {
    messageDialog.value = undefined
    hasInlineError.value = false
  }
}
onMounted(() => document.addEventListener('close', dialogClosed, true))
onUnmounted(() => document.removeEventListener('close', dialogClosed, true))
watch([notice, error], locateMessage, { flush: 'post' })
const dismissToast = () => {
  editorFeedback.clearNotice()
  editorFeedback.clearError()
}
let noticeTimer: ReturnType<typeof setTimeout> | undefined
let remaining = 3200
let started = 0
const isToastHovered = ref(false)
const isToastFocused = ref(false)
const isToastPaused = computed(() => isToastHovered.value || isToastFocused.value || !!error.value)
const startTimer = () => {
  clearTimeout(noticeTimer)
  if (notice.value && !isToastPaused.value) {
    started = performance.now()
    noticeTimer = setTimeout(() => {
      editorFeedback.clearNotice()
    }, remaining)
  }
}
watch(isToastPaused, (paused) => {
  if (paused) {
    clearTimeout(noticeTimer)
    if (started) {
      remaining = Math.max(0, remaining - (performance.now() - started))
    }
    started = 0
  } else {
    startTimer()
  }
})
watch(notice, () => {
  remaining = canUndoNotice.value || notice.value.length > 50 ? 6500 : 3200
  if (!notice.value) {
    isToastHovered.value = false
    isToastFocused.value = false
  }
  startTimer()
})
onUnmounted(() => clearTimeout(noticeTimer))
const annotationCard = computed(
  () =>
    state.value &&
    allBoardItems(state.value.project).find(
      (c) =>
        c.id === annotatingCard.value?.cardId && (annotatingCard.value?.draftId || cardImageId(c)),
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

const reader = ref<InstanceType<typeof MangaReaderDialog>>()
const captureShortcut = (event: KeyboardEvent) => {
  // 输入法选词期间让输入法自行处理回车和退出键。
  if (event.isComposing || event.keyCode === 229) {
    event.stopImmediatePropagation()
    return
  }
  // 部分绘制工具在窗口捕获阶段就会收到事件，需要在弹窗冒泡前拦住。
  if (reader.value?.containsTarget(event.target)) {
    event.stopImmediatePropagation()
    reader.value.handleKey(event)
  }
}
onBeforeMount(() => window.addEventListener('keydown', captureShortcut, true))
onUnmounted(() => window.removeEventListener('keydown', captureShortcut, true))

const isQuickJumpOpen = ref(false)
const isShortcutsOpen = ref(false)
watch(documentKey, () => {
  isQuickJumpOpen.value = false
  editorDialog.closeRecent()
  menuService.close()
})
const showTechnique = async (id: string) => {
  workspaceService.returnToBoard()
  await nextTick()
  await workspace.value?.inspectTechnique(id)
}

const toggleWorkspacePanel = async (next?: WorkspaceLeftDockPanel) => {
  if (!workspace.value) {
    workspaceService.returnToBoard()
    await nextTick()
  }
  workspace.value?.togglePanel(next)
}

const shortcut = (event: KeyboardEvent): void => {
  if (
    contextMenu.value ||
    event.defaultPrevented ||
    event.isComposing ||
    event.keyCode === 229 ||
    document.querySelector('dialog[open]')
  ) {
    return
  }
  const isModified = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (key === 'f5' && !isModified && !event.altKey && state.value && !state.value.busy) {
    event.preventDefault()
    if (!event.repeat) {
      workspaceService.openReader()
    }
    return
  }
  if (
    isModified &&
    !event.altKey &&
    !event.shiftKey &&
    state.value &&
    (key === 'k' || key === '/')
  ) {
    event.preventDefault()
    if (event.repeat) return
    if (key === 'k') {
      isQuickJumpOpen.value = true
    } else {
      isShortcutsOpen.value = true
    }
    return
  }
  if (isModified && event.shiftKey && !event.altKey && key === 'o') {
    event.preventDefault()
    if (!event.repeat && state.value && !state.value.busy) {
      editorDialog.openRecent()
    }
    return
  }
  if (isModified && !event.altKey && key === 's') {
    event.preventDefault()
    if (event.repeat) return
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    void documentService.dispatchFileCommand(event.shiftKey ? 'saveAs' : 'save')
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
  if (!isModified && !event.altKey && key === '?') {
    event.preventDefault()
    if (!event.repeat) {
      isShortcutsOpen.value = true
    }
    return
  }
  if (isModified && !event.altKey) {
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
      if (!event.repeat) {
        void documentService.dispatchFileCommand('open')
      }
    }
    if (key === 'z') {
      event.preventDefault()
      void commandService.execute({ type: event.shiftKey ? 'history.redo' : 'history.undo' })
    }
    if (key === 'y') {
      event.preventDefault()
      void commandService.execute({ type: 'history.redo' })
    }
    return
  }
}

useBackdropClose()
useWorkspaceHost(workspace)
onMounted(() => window.addEventListener('keydown', shortcut))
onUnmounted(() => window.removeEventListener('keydown', shortcut))

const openProjectMenu = (event: MouseEvent) => {
  const snapshot = state.value
  menuService.open(event, [
    {
      label: '撤销',
      shortcut: 'Ctrl+Z',
      disabled: !snapshot?.canUndo || snapshot.busy,
      run: () => commandService.execute({ type: 'history.undo' }),
    },
    {
      label: '重做',
      shortcut: 'Ctrl+Y',
      disabled: !snapshot?.canRedo || snapshot.busy,
      run: () => commandService.execute({ type: 'history.redo' }),
    },
    {
      label: '保存工程',
      shortcut: 'Ctrl+S',
      run: () => documentService.dispatchFileCommand('save'),
    },
  ])
}
</script>

<style lang="less" scoped>
:where(.page--app) {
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
}
</style>
