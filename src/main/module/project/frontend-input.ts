/** 将外部画布操作送到当前窗口，等待渲染端确认并报告输入失败。 */
import type { BrowserWindow } from 'electron'

import { outcome, UserIssue, type Outcome } from '@/shared/outcome'
import type { CanvasDrag } from '@/shared/desktop/view'
import { failureService } from '@/main/lib/failure'

import type { ProjectStore } from './project-store'

type DragRecord = {
  session: number
  fingerprint: string
  result: Outcome<{ revision: number; error?: string }>
}

// 通过 webContents 发送原生输入，让外部操作与鼠标共用指针捕获、预览和提交流程。
/**
 * 建立主进程向当前窗口请求编辑输入并等待答复的通道。
 * @example frontendInput(mainWindow, store)
 */
export const frontendInput = (window: BrowserWindow, store: ProjectStore) => {
  const receipts = new Map<string, DragRecord>()
  let isRunning = false
  return async (request: CanvasDrag) => {
    const session = store.projectSession
    const fingerprint = JSON.stringify(request)
    const previous = receipts.get(request.operation_id)
    if (previous) {
      if (previous.session !== session) {
        throw new UserIssue('此操作属于之前的工程会话，请重新读取上下文', 'PROJECT_CHANGED')
      }
      if (previous.fingerprint !== fingerprint) {
        throw new UserIssue('拖动操作编号已用于其他参数，请核对原操作', 'INVALID_INPUT')
      }
      return outcome.unwrap(previous.result)
    }
    if (
      isRunning ||
      store.isBusy ||
      store.isEditing ||
      store.project.revision !== request.expected_revision
    ) {
      throw new UserIssue('前台状态已变化或正在编辑，请读取新上下文', 'PROJECT_CHANGED')
    }
    isRunning = true
    let last: { x: number; y: number } | undefined
    const modifiers: ('shift' | 'alt')[] = []
    if (request.shift) {
      modifiers.push('shift')
    }
    if (request.alt) {
      modifiers.push('alt')
    }
    try {
      const points: { x: number; y: number }[] = await window.webContents.executeJavaScript(
        `window.chiyoCanvasPoints(${JSON.stringify([request.from, ...(request.via ?? []), request.to])})`,
      )
      if (
        session !== store.projectSession ||
        store.isBusy ||
        store.isEditing ||
        store.project.revision !== request.expected_revision
      ) {
        throw new UserIssue('前台状态已变化，请读取新上下文', 'PROJECT_CHANGED')
      }
      window.show()
      window.focus()
      last = points[0]
      window.webContents.sendInputEvent({
        type: 'mouseDown',
        ...last,
        button: 'left',
        clickCount: 1,
        modifiers,
      })
      const steps = Math.max(1, Math.ceil(16 / (points.length - 1)))
      for (let index = 1; index < points.length; index++) {
        for (let step = 1; step <= steps; step++) {
          await new Promise((resolve) => setTimeout(resolve, request.step_delay_ms))
          if (session !== store.projectSession) {
            throw new UserIssue('工程已切换，已停止拖动', 'PROJECT_CHANGED')
          }
          last = {
            x: Math.round(
              points[index - 1].x + ((points[index].x - points[index - 1].x) * step) / steps,
            ),
            y: Math.round(
              points[index - 1].y + ((points[index].y - points[index - 1].y) * step) / steps,
            ),
          }
          window.webContents.sendInputEvent({
            type: 'mouseMove',
            ...last,
            modifiers: [...modifiers, 'leftbuttondown'],
          })
        }
      }
      window.webContents.sendInputEvent({
        type: 'mouseUp',
        ...last,
        button: 'left',
        clickCount: 1,
        modifiers,
      })
      last = undefined
      await new Promise((resolve) => setTimeout(resolve, 300))
      if (session !== store.projectSession) {
        throw new UserIssue('工程已切换，请核对原工程里的操作结果', 'PROJECT_CHANGED')
      }
      const error: string = await window.webContents.executeJavaScript(
        'window.chiyoFrontendError()',
      )
      const receipt = { revision: store.project.revision, ...(error ? { error } : {}) }
      receipts.set(request.operation_id, { fingerprint, session, result: outcome.success(receipt) })
      store.log(
        '外部 Agent',
        `前台拖动 ${request.operation_id}：版本 ${request.expected_revision} → ${receipt.revision}${error ? `，${error}` : ''}`,
      )
      try {
        store.notify()
      } catch (error) {
        failureService.report('canvas.notify', error)
      }
      return receipt
    } catch (error) {
      const failure = failureService.report('canvas.drag', error)
      receipts.set(request.operation_id, { session, fingerprint, result: failure })
      throw new UserIssue(failure.message, failure.code)
    } finally {
      if (last && !window.isDestroyed() && !window.webContents.isDestroyed()) {
        try {
          // 中止时先取消临时手势，再释放鼠标，防止半截拖动被误认为提交。
          if (session === store.projectSession) {
            window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
            window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
          }
          window.webContents.sendInputEvent({
            type: 'mouseUp',
            ...last,
            button: 'left',
            clickCount: 1,
            modifiers,
          })
        } catch (error) {
          failureService.report('canvas.release', error)
        }
      }
      isRunning = false
      while (receipts.size > 128) {
        receipts.delete(receipts.keys().next().value!)
      }
    }
  }
}
