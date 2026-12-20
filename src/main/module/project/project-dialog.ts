/** 负责工程打开、保存、冲突审阅和关闭确认。管理最近工程、草稿恢复和磁盘版本轮询。 */

import { app, dialog, ipcMain } from 'electron'
import { resolve } from 'node:path'
import { z } from 'zod'

import { fileLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { fileDecision, type FileDecision, type FileReview } from '@/shared/desktop/file-review'
import { createProject } from '@/shared/model'
import { failureService } from '@/main/lib/failure'
import { RecentProjects } from '@/main/module/project/recovery/recent-projects'
import { productionPath } from '@/main/module/project/resource/production-paths'
import { ProjectFileChanged } from '@/main/module/project/archive/project-file'
import { TextDraftRecovery } from '@/main/module/project/recovery/text-draft-recovery'

import type { DesktopContext } from './desktop-context'

const uuid = z.string().uuid()

/**
 * 注册新建、打开、保存、恢复和磁盘同步相关的桌面命令。
 * @example registerProjectDialog(desktop)
 */
const registerProjectDialog = ({
  registerRequest,
  registerSignal,
  window,
  store,
}: DesktopContext) => {
  const { directory } = store
  let isClosing = false
  const draftRecovery = new TextDraftRecovery(directory)
  const recents = new RecentProjects(
    directory,
    store.filePath ? { path: store.filePath, name: store.project.name } : undefined,
  )
  store.onFileUsed = (path, name) => {
    if (recents.record(path, name) === false) {
      store.log('工程', '最近工程列表未能更新，工程文件不受影响')
    }
  }
  const drafts = draftRecovery.read(store.project.id)
  if (drafts) {
    store.pendingDrafts = drafts.lettering.length + drafts.scripts.length
  }
  const reviewChanges = (review: FileReview): Promise<FileDecision> => {
    return new Promise((resolve) => {
      const contents = window.webContents
      const isPreviouslyBusy = store.isBusy
      const finish = (decision: FileDecision) => {
        ipcMain.off('project:review-choice', receive)
        contents.off('did-start-loading', cancel)
        contents.off('destroyed', cancel)
        store.fileReview = undefined
        store.isBusy = isPreviouslyBusy
        if (!window.isDestroyed() && !contents.isDestroyed()) {
          store.notify()
        }
        resolve(decision)
      }
      const cancel = () => {
        finish({ action: 'cancel' })
      }
      const receive = (event: Electron.IpcMainEvent, ticket: unknown, value: unknown) => {
        if (event.sender !== contents || ticket !== review.ticket) return
        const parsed = fileDecision.safeParse(value)
        if (parsed.success) {
          finish(parsed.data)
        } else {
          cancel()
        }
      }
      store.isBusy = true
      store.fileReview = review
      ipcMain.on('project:review-choice', receive)
      contents.once('did-start-loading', cancel)
      contents.once('destroyed', cancel)
      store.notify()
    })
  }

  const confirmSave = async (): Promise<boolean> => {
    if (store.pendingDrafts) {
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        message: `还有 ${store.pendingDrafts} 条剧本或台词草稿没有应用`,
        detail: '继续会丢弃这些草稿和本机恢复副本。返回作品后按 Ctrl+S 可一并保存。',
        buttons: ['返回作品', '放弃草稿并继续'],
        defaultId: 0,
        cancelId: 0,
      })
      if (result.response !== 1) return false
    }
    if (store.sync.pending || (store.isDirty && store.sync.issue?.kind === 'review')) {
      return saveProject({ isSaveAs: false })
    }
    if (!store.isDirty) {
      return true
    }
    const result = await dialog.showMessageBox(window, {
      type: 'question',
      message: '保存当前作品的修改？',
      buttons: ['保存', '取消', '不保存'],
      defaultId: 0,
      cancelId: 1,
    })
    if (result.response === 1) {
      return false
    }
    if (result.response === 0) {
      return await saveProject({ isSaveAs: false })
    }
    return true
  }
  const saveProject = async ({ isSaveAs }: { isSaveAs: boolean }): Promise<boolean> => {
    let path = store.filePath
    if (isSaveAs || !path) {
      const result = await dialog.showSaveDialog(window, {
        title: '保存漫画工程',
        defaultPath: productionPath({
          desktop: app.getPath('desktop'),
          title: store.project.name,
          file: store.sync.issue ? store.project.name + '-本地副本.chiyo' : undefined,
        }),
        filters: [{ name: 'Chiyo 漫画工程', extensions: ['chiyo'] }],
      })
      if (result.canceled || !result.filePath) {
        return false
      }
      path = result.filePath
    }
    try {
      return await store.sync.saveWithReview(path, reviewChanges)
    } catch (error) {
      if (!(error instanceof ProjectFileChanged) || isSaveAs) {
        throw error
      }
      const result = await dialog.showMessageBox(window, {
        type: 'warning',
        message: '原文件有变化，已阻止覆盖',
        detail: '窗口中的内容仍在。可以先将它另存为新文件，再打开原工程查看磁盘上的版本。',
        buttons: ['留在画布', '另存当前版本…'],
        defaultId: 0,
        cancelId: 0,
      })
      if (result.response !== 1) return false
      return saveProject({ isSaveAs: true })
    }
  }
  registerSignal('editing:set', (_event, editing) => {
    store.isEditing = editing === true
  })
  registerSignal('drafts:pending', (event, id, session, count) => {
    if (
      event.sender === window.webContents &&
      session === store.projectSession &&
      id === store.project.id &&
      typeof count === 'number' &&
      Number.isSafeInteger(count) &&
      count >= 0
    ) {
      store.pendingDrafts = count
    }
  })
  registerRequest('drafts:cache', (event, session, drafts) => {
    if (!isClosing && event.sender === window.webContents && session === store.projectSession) {
      draftRecovery.write(store.project.id, drafts)
    }
  })
  registerRequest('state:get', (event) => {
    const host = store.state()
    if (event.sender !== window.webContents) return host
    const recoveredDrafts = draftRecovery.read(store.project.id)
    if (recoveredDrafts) {
      store.pendingDrafts = recoveredDrafts.lettering.length + recoveredDrafts.scripts.length
    }
    return { ...host, recoveredDrafts }
  })
  registerRequest('action:execute', (_event, request) => {
    const parsed = z
      .object({
        documentSession: z.number().int().nonnegative(),
        action: z.unknown(),
        expectedRevision: z.number().int(),
        operationId: z.string().uuid(),
      })
      .parse(request)
    if (parsed.documentSession !== store.projectSession) {
      throw new UserIssue('工程已重新打开，请在当前工程中重试', 'PROJECT_CHANGED')
    }
    return store.execute({
      input: parsed.action,
      expectedRevision: parsed.expectedRevision,
      operationId: parsed.operationId,
    })
  })
  registerRequest('project:recent', async (_event, request) => {
    if (request !== undefined) {
      if (store.isBusy) {
        throw new UserIssue('工程操作进行中，请稍候', 'WORKSPACE_BUSY')
      }
      const action = z
        .discriminatedUnion('type', [
          z.object({ type: z.literal('remove'), id: uuid }),
          z.object({ type: z.literal('clear') }),
        ])
        .parse(request)
      if (action.type === 'clear') {
        recents.clear()
      } else {
        recents.remove(action.id)
      }
    }
    return recents.list(store.filePath)
  })
  registerRequest('project:file', async (_event, command, recentId) => {
    if (store.isBusy) {
      throw new UserIssue('正在执行方案，请稍候', 'WORKSPACE_BUSY')
    }
    z.enum(['new', 'open', 'save', 'saveAs', 'openRecent']).parse(command)
    let hasDocumentChanged = false
    store.isBusy = true
    store.notify()
    try {
      const recent =
        command === 'openRecent'
          ? await recents.pathFor(uuid.parse(recentId), store.filePath)
          : undefined
      if (command === 'save' || command === 'saveAs') {
        await saveProject({ isSaveAs: command === 'saveAs' })
      } else if (await confirmSave()) {
        if (command === 'new') {
          store.replace({ project: createProject() })
          hasDocumentChanged = true
        } else if (recent) {
          store.open(recent)
          hasDocumentChanged = true
        } else {
          const result = await dialog.showOpenDialog(window, {
            filters: [{ name: 'Chiyo 漫画工程', extensions: ['chiyo'] }],
            properties: ['openFile'],
          })
          if (!result.canceled) {
            store.open(resolve(result.filePaths[0]))
            hasDocumentChanged = true
          }
        }
      }
    } finally {
      store.isBusy = false
      store.notify()
    }
    if (hasDocumentChanged) {
      store.pendingDrafts = 0
      try {
        draftRecovery.clear()
      } catch {
        void dialog.showMessageBox(window, {
          type: 'warning',
          message: '工程已切换，但上次的本机草稿副本未能清除。',
        })
      }
    }
    return { ...store.state(), documentChanged: hasDocumentChanged }
  })
  registerRequest('proposal:adopt', (_event, id, adopt) =>
    store.adopt({ id: z.string().uuid().parse(id), isAdoptionRequested: z.boolean().parse(adopt) }),
  )
  let isConfirmingClose = false
  window.on('close', (event) => {
    if (isClosing) {
      return
    }
    event.preventDefault()
    if (isConfirmingClose) return
    if (store.isBusy) {
      void dialog.showMessageBox(window, { message: '当前操作尚未完成，请完成后关闭。' })
      return
    }
    isConfirmingClose = true
    void confirmSave()
      .then((confirmed) => {
        if (!confirmed) return
        draftRecovery.clear()
        isClosing = true
        window.close()
      })
      .catch((failure: unknown) => {
        void dialog.showMessageBox(window, {
          type: 'error',
          message: '保存或清理本机草稿时出错，窗口已保留',
          detail: failureService.report('project.close', failure).message,
        })
      })
      .finally(() => {
        isConfirmingClose = false
      })
  })
  const syncFile = () => {
    if (!isConfirmingClose && !isClosing && !window.isDestroyed()) {
      store.sync.poll()
    }
  }
  const monitor = setInterval(syncFile, fileLimits.pollMs)
  monitor.unref()
  window.on('focus', syncFile)
  window.once('closed', () => {
    clearInterval(monitor)
    store.onFileUsed = undefined
    window.off('focus', syncFile)
  })
}

export { registerProjectDialog }
