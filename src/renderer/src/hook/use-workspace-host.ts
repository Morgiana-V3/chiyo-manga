/** 在工作台挂载期间连接桌面窗口、编辑会话、项目字体与输入焦点，卸载时解除所有绑定。 */
import { onMounted, onBeforeUnmount, watch, type Ref } from 'vue'

import { chatModelService } from '@/renderer/src/store/workspace-chat-model'
import {
  editorSession,
  editorFeedback,
  editorDialog,
  commandService,
  documentService,
  state,
  page,
  error,
} from '@/renderer/src/service/editor'
import { fontLoader } from '@/renderer/src/service/font-loader'
import { printService } from '@/renderer/src/service/print-page'
import { workspaceViewService, type WorkspaceControls } from '@/renderer/src/service/workspace-view'

const trackFonts = () => {
  watch(
    () => state.value?.project.fonts,
    (fonts, _previous, cleanup) => {
      let isCurrent = true
      cleanup(() => {
        isCurrent = false
      })
      fontLoader.releaseUnusedFonts(fonts ?? [])
      for (const font of fonts ?? []) {
        void fontLoader.ensureFont(font).catch(() => {
          if (isCurrent) {
            editorFeedback.reportError('字体加载失败，请重新导入「' + font.name + '」。')
          }
        })
      }
    },
    { immediate: true },
  )
  onBeforeUnmount(() => fontLoader.releaseUnusedFonts([]))
}

const trackFocus = () => {
  let updateTimer: ReturnType<typeof setTimeout> | undefined
  const isField = (target: EventTarget | null) =>
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  const focusIn = (event: FocusEvent) => {
    if (!isField(event.target)) return
    clearTimeout(updateTimer)
    window.chiyo.setEditing({ isEditing: true })
  }
  const focusOut = () => {
    clearTimeout(updateTimer)
    // 两个输入框之间切换时，失焦回调可能早于下一个框的聚焦事件。
    updateTimer = setTimeout(
      () => window.chiyo.setEditing({ isEditing: isField(document.activeElement) }),
      0,
    )
  }
  onMounted(() => {
    document.addEventListener('focusin', focusIn)
    document.addEventListener('focusout', focusOut)
  })
  onBeforeUnmount(() => {
    clearTimeout(updateTimer)
    document.removeEventListener('focusin', focusIn)
    document.removeEventListener('focusout', focusOut)
    window.chiyo.setEditing({ isEditing: false })
  })
}

/**
 * 连接挂载中的画布。初始快照迟于卸载到达时直接丢弃。
 * @example useWorkspaceHost(workspace)
 */
const useWorkspaceHost = (workspace: Readonly<Ref<WorkspaceControls | undefined>>) => {
  let isMounted = false
  let unsubscribe: (() => void) | undefined
  trackFonts()
  trackFocus()
  onMounted(() => {
    isMounted = true
    window.chiyoCanvasFocus = () => workspaceViewService.readFocus(workspace.value)
    window.chiyoSetView = (options) => workspaceViewService.setView(workspace.value, options)
    window.chiyoFrontendError = () => error.value
    window.chiyoRenderPage = (pageId, panelId, view) =>
      printService.renderWorkspacePage({
        pages: state.value?.project.pages,
        pageId: pageId ?? page.value?.id,
        panelId,
        view,
      })
    unsubscribe = window.chiyo.onState((next) => {
      if (!isMounted) return
      const previous = state.value?.proposals ?? []
      const hasProposal = next.proposals.some(
        (proposal) =>
          proposal.status === 'pending' &&
          !previous.some((existing) => existing.id === proposal.id),
      )
      if (!editorSession.receive(next)) return
      if (hasProposal) {
        editorDialog.openMcp()
      }
    })
    void commandService.run(chatModelService.restoreChatModel)
    void commandService.run(async () => {
      const initial = await window.chiyo.state()
      if (isMounted) {
        documentService.initializeDocument(initial)
      }
    })
  })
  onBeforeUnmount(() => {
    isMounted = false
    unsubscribe?.()
    unsubscribe = undefined
    delete (window as Partial<Window>).chiyoCanvasFocus
    delete (window as Partial<Window>).chiyoSetView
    delete (window as Partial<Window>).chiyoFrontendError
    delete (window as Partial<Window>).chiyoRenderPage
    editorSession.clear()
  })
}

export { useWorkspaceHost }
