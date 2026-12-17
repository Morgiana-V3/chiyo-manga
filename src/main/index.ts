import { app, BrowserWindow, dialog, ipcMain, protocol, net } from 'electron'
import { productionPath } from './production-paths'
import { registerReprint } from './reprint-dialog'
import { AnnotationQueue } from './annotation-queue'
import { GptImageQueue } from './gpt-image'
import { InkRepairSession } from './ink-repair'
import { NaiV5Queue } from './nai-v5'
import { WorkspaceAgent } from './workspace-agent'
import { deleteWorkspaceSkill, listWorkspaceSkills, saveWorkspaceSkill } from './workspace-skills'
import { parseImportedSkillDocument, workspaceSkillFileLimit } from '../shared/workspace-skills'
import { techniqueArt } from '../shared/technique-art'
import { guideById, guideFile } from '../shared/comic-guides'
import { techniqueById } from '../shared/storyboard-techniques'
import { boardCoordinate } from '../shared/board'
import { mainFetch } from './http'
import { testAiConnection } from './ai-connection-test'
import { localAiSecrets, loadAiSettings, saveAiSettings, publicAiSettings } from './ai-settings'

import { isReference } from '../shared/draft-studio'
import { registerPressDialog } from './press-dialog'
import { registerManuscriptExport } from './manuscript-export'
import { registerPsdImport } from './psd-dialog'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { z } from 'zod'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { sampleRequestSchema, fitsImage } from '../shared/model'
import { foregroundService, measureFigure } from './foreground'
import { ProjectStore } from './project-store'
import { ProjectFileChanged } from './project-file'
import { fileDecision, type FileDecision, type FileReview } from '../shared/file-review'
import { TextDraftRecovery } from './text-draft-recovery'
import { artworkLayers, isLayerVisible } from '../shared/layers'
import { convertPublishedBook } from './published-book'
import { exportBook, encodeBookPage } from './book-export'
import { renderRegionMask } from './region-mask'
import { frontendInput } from './frontend-input'
import { startMcp } from './mcp'
import { createProject, assetKinds, adoptedPages } from '../shared/model'

app.setName('Chiyo Manga')
if (!app.isPackaged) {
  app.setPath('userData', join(app.getPath('appData'), 'chiyo-manga-dev'))
  if (process.env.CHIYO_DEBUG_PORT) {
    app.commandLine.appendSwitch('remote-debugging-port', process.env.CHIYO_DEBUG_PORT)
  }
}
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'chiyo',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])
const hasLock = app.requestSingleInstanceLock()
if (!hasLock) {
  app.quit()
}
let window: BrowserWindow
let store: ProjectStore
let isClosing = false

function reviewChanges(review: FileReview): Promise<FileDecision> {
  return new Promise((resolve) => {
    const contents = window.webContents
    const wasBusy = store.busy
    function finish(decision: FileDecision) {
      ipcMain.off('project:review-choice', receive)
      contents.off('did-start-loading', cancel)
      contents.off('destroyed', cancel)
      store.fileReview = undefined
      store.busy = wasBusy
      if (!window.isDestroyed() && !contents.isDestroyed()) store.notify()
      resolve(decision)
    }
    function cancel() {
      finish({ action: 'cancel' })
    }
    function receive(event: Electron.IpcMainEvent, ticket: unknown, value: unknown) {
      if (event.sender !== contents || ticket !== review.ticket) return
      const parsed = fileDecision.safeParse(value)
      if (parsed.success) finish(parsed.data)
      else cancel()
    }
    store.busy = true
    store.fileReview = review
    ipcMain.on('project:review-choice', receive)
    contents.once('did-start-loading', cancel)
    contents.once('destroyed', cancel)
    store.notify()
  })
}

async function confirmSave(): Promise<boolean> {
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
  if (store.sync.pending || (store.dirty && store.sync.issue?.kind === 'review')) {
    return saveProject(false)
  }
  if (!store.dirty) {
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
    return await saveProject(false)
  }
  return true
}
async function saveProject(saveAs: boolean): Promise<boolean> {
  let path = store.filePath
  if (saveAs || !path) {
    const result = await dialog.showSaveDialog(window, {
      title: '保存漫画工程',
      defaultPath: productionPath(
        app.getPath('desktop'),
        store.project.name,
        store.sync.issue ? store.project.name + '-本地副本.chiyo' : undefined,
      ),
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
    if (!(error instanceof ProjectFileChanged) || saveAs) throw error
    const result = await dialog.showMessageBox(window, {
      type: 'warning',
      message: '原文件有变化，已阻止覆盖',
      detail: '窗口中的内容仍在。可以先将它另存为新文件，再打开原工程查看磁盘上的版本。',
      buttons: ['留在画布', '另存当前版本…'],
      defaultId: 0,
      cancelId: 0,
    })
    return result.response === 1 && saveProject(true)
  }
}

async function boot(): Promise<void> {
  await app.whenReady()
  const directory = app.getPath('userData')
  const draftRecovery = new TextDraftRecovery(directory)
  const root = app.getAppPath()
  const config = JSON.stringify(
    {
      mcpServers: {
        chiyo: {
          command: 'node',
          args: [
            app.isPackaged
              ? join(process.resourcesPath, 'mcp-bridge.mjs')
              : join(root, 'scripts', 'mcp-bridge.mjs'),
            join(directory, `bridge-${process.pid}.json`),
          ],
        },
      },
    },
    null,
    2,
  )
  store = new ProjectStore(directory, {
    root,
    dataDirectory: directory,
    mode: app.isPackaged ? 'production' : 'development',
    mcpConfig: config,
  })
  const drafts = draftRecovery.read(store.project.id)
  if (drafts) store.pendingDrafts = drafts.lettering.length + drafts.scripts.length
  const uuid = z.string().uuid()
  const chooseImage = async (title: string) => {
    const picked = await dialog.showOpenDialog(window, {
      title,
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'webp', 'jpg', 'jpeg'] }],
    })
    return picked.canceled ? null : picked.filePaths[0]
  }
  const queue = new AnnotationQueue(store, {
    fetchImpl: mainFetch,
    renderPanelInk: async (pageId, panelId) => {
      const url = await window.webContents.executeJavaScript(
        'window.chiyoRenderPage(' +
          JSON.stringify(uuid.parse(pageId)) +
          ',' +
          JSON.stringify(uuid.parse(panelId)) +
          ',"edit-ink")',
      )
      const prefix = 'data:image/png;base64,'
      if (typeof url !== 'string' || !url.startsWith(prefix)) throw new Error('格内墨稿渲染失败')
      return Buffer.from(url.slice(prefix.length), 'base64')
    },
    chooseExportPath: async (defaultPath) => {
      const result = await dialog.showSaveDialog(window, {
        title: '导出批注编辑包',
        defaultPath: productionPath(
          app.getPath('desktop'),
          store.project.name,
          defaultPath,
          '素材',
        ),
        filters: [{ name: '编辑包', extensions: ['zip'] }],
      })
      return result.filePath ?? null
    },
    chooseResultPath: () => chooseImage('导入批注返图'),
  })
  const naiQueue = new NaiV5Queue(store)
  const gptQueue = new GptImageQueue(store)
  const repairs = new InkRepairSession(store)
  ipcMain.handle('ink:repair-preview', (_event, request) => repairs.preview(request))
  ipcMain.handle('ink:repair-apply', (_event, id) => repairs.apply(uuid.parse(id)))
  ipcMain.handle('ink:repair-cancel', (_event, id) => repairs.cancel(uuid.parse(id)))
  gptQueue.recover()
  ipcMain.handle('board:run-gpt-image', (_event, id) => gptQueue.runCard(uuid.parse(id)))
  ipcMain.handle('board:cancel-gpt-image', (_event, id) =>
    gptQueue.cancel(uuid.optional().parse(id)),
  )
  naiQueue.recover()
  ipcMain.handle('board:run-nai-v5', (_event, id) => naiQueue.runCard(uuid.parse(id)))
  ipcMain.handle('board:cancel-nai-v5', (_event, id) => naiQueue.cancel(uuid.optional().parse(id)))
  ipcMain.handle('assets:prune-unused', () => store.pruneUnusedWorkAssets(true))
  ipcMain.handle('board:fill-image', async (_event, rawId, rawBoardId, rawPath) => {
    const id = uuid.parse(rawId)
    const boardId = uuid.optional().parse(rawBoardId)
    if (rawPath !== undefined) {
      const path = z.string().max(32767).refine(isAbsolute).parse(rawPath)
      return store.fillBoardImageFile(id, path, boardId)
    }
    const session = store.projectSession
    const result = await dialog.showOpenDialog(window, {
      title: '上传图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (result.canceled || !result.filePaths.length) {
      return store.state()
    }
    return store.fillBoardImageFile(id, result.filePaths[0], boardId, session)
  })
  ipcMain.handle('board:import-image', async (_event, rawX, rawY, rawBoardId) => {
    const x = boardCoordinate.parse(rawX)
    const y = boardCoordinate.parse(rawY)
    const boardId = uuid.optional().parse(rawBoardId)
    const session = store.projectSession
    const result = await dialog.showOpenDialog(window, {
      title: '导入画布图片',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (result.canceled) return store.state()
    return store.importBoardImages(result.filePaths, x, y, session, boardId)
  })
  const referenceDirectory = join(
    __dirname,
    process.env.ELECTRON_RENDERER_URL
      ? '../../src/renderer/public/reference'
      : '../renderer/reference',
  )
  ipcMain.handle('board:import-technique', (_event, projectId, techniqueId, x, y, boardId) => {
    if (uuid.parse(projectId) !== store.project.id) throw new Error('当前工程已切换，请重新拖入')
    const id = z.string().max(80).parse(techniqueId)
    const guide = guideById.get(id)
    const technique = techniqueById.get(id)
    const art = technique && techniqueArt[technique.id]
    const sources = guide
      ? (['before', 'after'] as const).map((stage) => ({
          path: join(referenceDirectory, guideFile(guide, stage)),
          name: guide.name + (stage === 'before' ? ' · 修改前' : ' · 修改后'),
          provenance: '漫画资料库 · ' + guide.group + ' · ' + guide.name,
        }))
      : []
    if (technique && art)
      sources.push({
        path: join(referenceDirectory, art.file),
        name: technique.name,
        provenance: '分镜资料库 · ' + technique.name,
      })
    if (!sources.length) throw new Error('这项资料尚无可导入的示例图')
    return store.importBoardImages(
      sources,
      boardCoordinate.parse(x),
      boardCoordinate.parse(y),
      store.projectSession,
      uuid.optional().parse(boardId),
    )
  })
  ipcMain.handle('board:import-files', (_event, paths, x, y, boardId) =>
    store.importBoardImages(
      z.array(z.string().max(32767).refine(isAbsolute)).max(300).parse(paths),
      boardCoordinate.parse(x),
      boardCoordinate.parse(y),
      store.projectSession,
      uuid.optional().parse(boardId),
    ),
  )
  ipcMain.handle('ai-settings:secrets', (event) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new Error('仅本机设置窗口可读取密钥')
    }
    return localAiSecrets(directory)
  })
  ipcMain.handle('ai-settings:models', (_event, input) => testAiConnection(directory, input))
  ipcMain.handle('ai-settings:test', (_event, input) => testAiConnection(directory, input))
  ipcMain.handle('ai-settings:get', () => publicAiSettings(loadAiSettings(directory)))
  ipcMain.handle('ai-settings:save', (_event, patch) =>
    publicAiSettings(saveAiSettings(directory, patch)),
  )
  const workspaceAgent = new WorkspaceAgent(store, {
    referenceDirectory,
    renderPage: (id) =>
      window.webContents.executeJavaScript('window.chiyoRenderPage(' + JSON.stringify(id) + ')'),
  })
  ipcMain.handle('workspace-agent:send', ({ sender }, request) =>
    workspaceAgent.send(request, (delta) => {
      if (!sender.isDestroyed()) sender.send('workspace-agent:reply', request.requestId, delta)
    }),
  )
  ipcMain.handle('workspace-agent:cancel', (_event, id) => workspaceAgent.cancel(uuid.parse(id)))
  ipcMain.handle('workspace-skills:list', () => listWorkspaceSkills(directory))
  ipcMain.handle('workspace-skills:save', (_event, input) => saveWorkspaceSkill(directory, input))
  ipcMain.handle('workspace-skills:delete', (_event, id) => deleteWorkspaceSkill(directory, id))
  ipcMain.handle('workspace-skills:import', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: '导入技能',
      properties: ['openFile'],
      filters: [{ name: '技能文档', extensions: ['md', 'txt'] }],
    })
    const filename = result.filePaths[0]
    if (result.canceled || !filename) {
      return { skills: listWorkspaceSkills(directory) }
    }
    if (!/\.(md|txt)$/i.test(filename)) {
      throw new Error('请选择 Markdown 或 TXT 格式的技能文件')
    }
    const file = await open(filename, 'r')
    try {
      const stats = await file.stat()
      if (!stats.isFile() || stats.size > workspaceSkillFileLimit) {
        throw new Error('技能文件大小不能超过 256 KB')
      }
      const bytes = Buffer.alloc(workspaceSkillFileLimit + 1)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) {
          break
        }
        offset += bytesRead
      }
      if (offset > workspaceSkillFileLimit) {
        throw new Error('技能文件大小不能超过 256 KB')
      }
      const input = parseImportedSkillDocument(
        basename(filename),
        bytes.toString('utf8', 0, offset),
      )
      const skill = saveWorkspaceSkill(directory, input)
      return { skills: listWorkspaceSkills(directory), importedId: skill.id }
    } finally {
      await file.close()
    }
  })
  ipcMain.handle('annotation:enqueue', (_event, pageId, ids) =>
    queue.enqueue(uuid.parse(pageId), z.array(uuid).min(1).max(200).parse(ids)),
  )
  ipcMain.handle('annotation:cancel', (_event, id, pageId) =>
    queue.cancel(uuid.optional().parse(id), uuid.optional().parse(pageId)),
  )
  ipcMain.handle('annotation:export-pack', (_event, pageId, id) =>
    queue.exportPack(uuid.parse(pageId), uuid.parse(id)),
  )
  ipcMain.handle('annotation:import-result', (_event, pageId, id) =>
    queue.importResult(uuid.parse(pageId), uuid.parse(id)),
  )
  ipcMain.handle('page:import-draft', async () => {
    const session = store.projectSession
    const pageId = store.project.activePageId
    const path = await chooseImage('导入并锚定整页底稿')
    if (!path) return store.state()
    return store.importDraftPage(path, pageId, session)
  })
  ipcMain.handle('panel:export-png', async (_event, dataUrl, defaultName) => {
    const data = z
      .string()
      .max(100 * 1024 * 1024)
      .regex(/^data:image\/png;base64,/)
      .parse(dataUrl)
    const name = basename(z.string().max(240).optional().parse(defaultName) || '画布').replace(
      /[<>:"/\\|?*]/g,
      '_',
    )
    const result = await dialog.showSaveDialog(window, {
      title: '导出 PNG',
      defaultPath: productionPath(
        app.getPath('desktop'),
        store.project.name,
        name.replace(/\.png$/i, '') + '.png',
        '素材',
      ),
      filters: [{ name: 'PNG', extensions: ['png'] }],
    })
    if (!result.filePath) return null
    const png = await sharp(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))
      .png()
      .toBuffer()
    writeFileSync(result.filePath, png)
    return result.filePath
  })
  registerPressDialog(() => window, store)
  registerManuscriptExport(() => window, store)
  registerPsdImport(() => window, store)
  registerReprint(() => window, store)
  ipcMain.handle('fonts:import', async (_event, pageId, layerId, revision) => {
    const session = store.projectSession
    const choice = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [{ name: '漫画字体', extensions: ['ttf', 'otf', 'woff2'] }],
    })
    if (choice.canceled) return store.state()
    if (store.projectSession !== session) throw new Error('工程已切换')
    return store.importFont(
      choice.filePaths[0],
      uuid.parse(pageId),
      uuid.parse(layerId),
      z.number().int().parse(revision),
    )
  })
  protocol.handle('chiyo', (request) => {
    try {
      const url = new URL(request.url)
      if (url.host === 'font') {
        const font = store.project.fonts?.find((f) => f.id === url.pathname.slice(1))
        if (font)
          return new Response(readFileSync(join(store.directory, font.path)), {
            headers: { 'Content-Type': 'font/' + font.format, 'Access-Control-Allow-Origin': '*' },
          })
      }
      if (url.host !== 'asset') {
        return new Response('Not found', { status: 404 })
      }
      const id = z.string().uuid().parse(url.pathname.slice(1))
      return net.fetch(pathToFileURL(store.assetPath(id)).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
  window = new BrowserWindow({
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(root, 'build/icon.ico'),
    width: 1480,
    height: 980,
    minWidth: 1060,
    minHeight: 720,
    backgroundColor: '#202125',
    title: '千代 · Chiyo Manga',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#25262b', symbolColor: '#c7c7d0', height: 38 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  window.setMenuBarVisibility(false)
  window.webContents.on('did-start-loading', () => repairs.cancel())
  window.on('closed', () => repairs.cancel())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  store.notify = () => {
    if (!window.isDestroyed()) {
      window.webContents.send('state:changed', store.state())
    }
  }
  ipcMain.on('editing:set', (_event, editing) => {
    store.editing = editing === true
  })
  ipcMain.on('drafts:pending', (event, id, session, count) => {
    if (
      event.sender === window.webContents &&
      session === store.projectSession &&
      id === store.project.id &&
      Number.isSafeInteger(count) &&
      count >= 0
    )
      store.pendingDrafts = count
  })
  ipcMain.handle('drafts:cache', (event, session, drafts) => {
    if (!isClosing && event.sender === window.webContents && session === store.projectSession)
      draftRecovery.write(store.project.id, drafts)
  })
  ipcMain.handle('state:get', (event) => {
    const host = store.state()
    if (event.sender !== window.webContents) return host
    const recoveredDrafts = draftRecovery.read(store.project.id)
    if (recoveredDrafts)
      store.pendingDrafts = recoveredDrafts.lettering.length + recoveredDrafts.scripts.length
    return { ...host, recoveredDrafts }
  })
  ipcMain.handle('action:execute', (_event, request) => {
    const parsed = z
      .object({
        documentSession: z.number().int().nonnegative(),
        action: z.unknown(),
        expectedRevision: z.number().int(),
        operationId: z.string().uuid(),
      })
      .parse(request)
    if (parsed.documentSession !== store.projectSession)
      throw new Error('工程已重新打开，请在当前工程中重试')
    return store.execute(parsed.action, parsed.expectedRevision, parsed.operationId)
  })
  ipcMain.handle('project:file', async (_event, command) => {
    if (store.busy) {
      throw new Error('正在执行方案，请稍候')
    }
    z.enum(['new', 'open', 'save', 'saveAs']).parse(command)
    let documentChanged = false
    store.busy = true
    store.notify()
    try {
      if (command === 'save' || command === 'saveAs') {
        await saveProject(command === 'saveAs')
      } else if (await confirmSave()) {
        if (command === 'new') {
          store.replace(createProject())
          documentChanged = true
        } else {
          const result = await dialog.showOpenDialog(window, {
            filters: [{ name: 'Chiyo 漫画工程', extensions: ['chiyo'] }],
            properties: ['openFile'],
          })
          if (!result.canceled) {
            store.open(resolve(result.filePaths[0]))
            documentChanged = true
          }
        }
      }
    } finally {
      store.busy = false
      store.notify()
    }
    if (documentChanged) {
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
    return { ...store.state(), documentChanged }
  })
  const foreground = foregroundService(store)
  ipcMain.handle('assets:measure-figure', (_event, id) => measureFigure(store, uuid.parse(id)))
  ipcMain.handle('assets:foreground', (_event, recipe, revision, save, target) =>
    foreground(
      recipe,
      z.number().int().parse(revision),
      z.boolean().parse(save),
      z
        .object({ pageId: uuid, layerId: uuid, partial: z.boolean().optional() })
        .optional()
        .parse(target),
    ),
  )
  ipcMain.handle('assets:import', async (_event, kind, familyId, role, rawOrigin) => {
    const originBoardId = z
      .union([z.literal('default'), uuid])
      .optional()
      .parse(rawOrigin)
    if (
      originBoardId &&
      originBoardId !== 'default' &&
      !store.project.boards?.some((board) => board.id === originBoardId)
    ) {
      throw new Error('画布不存在')
    }
    const parsed = z.enum(assetKinds).parse(kind)
    const family = z.string().uuid().optional().parse(familyId)
    const requestedRole = z.enum(['reference', 'work']).optional().parse(role) ?? 'reference'
    const previous =
      family &&
      (store.project.assets.find((a) => a.id === family) ??
        store.project.assets.find((a) => a.familyId === family))
    let libraryRole = requestedRole
    if (previous) libraryRole = isReference(store.project, previous) ? 'reference' : 'work'
    if (store.busy) {
      throw new Error('正在执行方案，请稍候')
    }
    store.busy = true
    store.notify()
    try {
      const result = await dialog.showOpenDialog(window, {
        title: libraryRole === 'work' ? '导入已有画稿' : '导入参考素材',
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        properties: ['openFile', 'multiSelections'],
      })
      if (!result.canceled) {
        for (const path of result.filePaths) {
          await store.importImage(path, parsed, { familyId: family, libraryRole, originBoardId })
        }
      }
    } finally {
      store.busy = false
      store.notify()
    }
    return store.state()
  })
  ipcMain.handle(
    'composition:capture',
    async (_event, pageId, revision, panelId, mode, rawSample) => {
      const view = z
        .enum(['visible', 'draft', 'sample-art', 'sample-final'])
        .default('visible')
        .parse(mode)
      const sample = sampleRequestSchema.optional().parse(rawSample)
      if (!!sample !== (view === 'sample-art' || view === 'sample-final'))
        throw new Error('取样方式与区域不匹配')
      if (store.busy || (!sample && store.editing)) throw new Error('请先完成当前编辑操作')
      const page = store.project.pages.find((p) => p.id === pageId)
      if (!page || page.id !== store.project.activePageId || revision !== store.project.revision)
        throw new Error('工程已变化，请重新取景')
      const panel = page.layers.find((layer) => layer.kind === 'panel' && layer.id === panelId)
      if (panelId !== undefined && !panel) throw new Error('未找到所选格框')
      if (
        view === 'draft' &&
        !artworkLayers(page.layers, view).some(
          (l) => l.kind !== 'group' && isLayerVisible(page.layers, l),
        )
      )
        throw new Error('请先将草稿图层或文件夹设为可见')
      store.busy = true
      store.notify()
      try {
        const data = await window.webContents.executeJavaScript(
          `window.chiyoRenderPage(${JSON.stringify(page.id)},${JSON.stringify(panel?.id)},${JSON.stringify(view)})`,
        )
        const head = 'data:image/png;base64,'
        if (typeof data !== 'string' || !data.startsWith(head)) throw new Error('构图草稿渲染失败')
        const png = Buffer.from(data.slice(head.length), 'base64')
        if (sample && (view === 'sample-art' || view === 'sample-final')) {
          if (!panel) throw new Error('请选择来源画格')
          const sourceWidth = Math.round(panel.width)
          const sourceHeight = Math.round(panel.height)
          if (!fitsImage(sample.rect, { width: sourceWidth, height: sourceHeight }))
            throw new Error('取样区域超出原格')
          if (createHash('sha256').update(png).digest('hex') !== sample.previewHash)
            throw new Error('取样预览已变化，请重新打开')
          const cropped = await sharp(png).extract(sample.rect).png().toBuffer()
          const pixels = await sharp(cropped).toColourspace('srgb').ensureAlpha().raw().toBuffer()
          return await store.importImage(cropped, sample.kind, {
            name: sample.name,
            provenance: '成稿取样 · ' + page.name + ' · ' + panel.name,
            panelSample: {
              pageId: page.id,
              panelId: panel.id,
              pageName: page.name,
              panelName: panel.name,
              sourceWidth,
              sourceHeight,
              rect: sample.rect,
              view,
              pixelHash: createHash('sha256').update(pixels).digest('hex'),
            },
          })
        }
        return await store.importImage(png, 'artwork', {
          libraryRole: 'work',
          name: ((panel?.name ?? page.name) + ' · 构图草稿').slice(0, 200),
          provenance: `千代可见画面 · ${page.name} · v${revision}`,
        })
      } finally {
        store.busy = false
        store.notify()
      }
    },
  )
  ipcMain.handle('region:export', async (_event, layerId, regionId) => {
    if (store.busy) throw new Error('当前操作尚未结束')
    z.string().uuid().parse(layerId)
    z.string().uuid().parse(regionId)
    const layer = store.project.pages
      .flatMap((page) => page.layers)
      .find((entry) => entry.id === layerId)
    const region = layer?.regions?.find((entry) => entry.id === regionId)
    const asset = store.project.assets.find((entry) => entry.id === layer?.assetId)
    if (!region || !asset) throw new Error('画稿选区不存在')
    store.busy = true
    store.notify()
    try {
      const result = await dialog.showSaveDialog(window, {
        title: '导出原图尺寸蒙版',
        defaultPath: productionPath(
          app.getPath('desktop'),
          store.project.name,
          `${region.name.replace(/[<>:"/\\|?*]/g, '_')}-mask.png`,
          '素材',
        ),
        filters: [{ name: 'PNG 蒙版', extensions: ['png'] }],
      })
      if (result.canceled || !result.filePath) return null
      writeFileSync(result.filePath, await renderRegionMask(region, asset.width, asset.height))
      return result.filePath
    } finally {
      store.busy = false
      store.notify()
    }
  })
  ipcMain.handle('book:export', async (_event, options) => {
    if (store.busy || store.editing) throw new Error('请先完成当前编辑操作')
    const edition = z
      .object({
        projectId: z.string().uuid(),
        revision: z.number().int().nonnegative(),
        pageId: z.string().uuid().optional(),
        fromBook: z.boolean().optional(),
      })
      .optional()
      .parse(options)
    const project = store.project
    if (edition && (project.id !== edition.projectId || project.revision !== edition.revision))
      throw new Error('作品有改动，请重新查看灰度校样')
    const page = edition?.pageId ? project.pages.find((p) => p.id === edition.pageId) : undefined
    if (edition?.pageId && !page) throw new Error('校样页不存在')
    const pages = adoptedPages(project)
    store.busy = true
    store.notify()
    try {
      let source: string | undefined
      if (edition?.fromBook) {
        if (page) throw new Error('已出稿转换需要整册')
        const pick = await dialog.showOpenDialog(window, {
          title: '选择作为灰度来源的原色千代 CBZ',
          properties: ['openFile'],
          filters: [{ name: '原色千代 CBZ', extensions: ['cbz'] }],
        })
        if (pick.canceled || !pick.filePaths[0]) return null
        source = pick.filePaths[0]
      }
      const title = page ? '导出单页灰度 PNG' : '导出整册漫画'
      const name = (source ? basename(source, '.cbz') : (page?.name ?? project.name)).replace(
        /[<>:"/\\|?*]/g,
        '_',
      )
      const result = await dialog.showSaveDialog(window, {
        title,
        defaultPath: productionPath(
          app.getPath('desktop'),
          project.name,
          name + (edition ? '-灰度' : '') + (page ? '.png' : '.cbz'),
          page ? '漫画原页' : undefined,
        ),
        filters: page
          ? [{ name: '灰度 PNG', extensions: ['png'] }]
          : [{ name: '漫画书归档', extensions: ['cbz'] }],
      })
      if (result.canceled || !result.filePath) return null
      const render = (id: string): Promise<string> =>
        window.webContents.executeJavaScript(`window.chiyoRenderPage(${JSON.stringify(id)})`)
      if (page)
        writeFileSync(
          result.filePath,
          await encodeBookPage(await render(page.id), page, project.pages.indexOf(page), true),
        )
      else if (source) await convertPublishedBook(source, result.filePath, pages)
      else await exportBook(result.filePath, pages, render, !!edition)
      store.log('导出', page ? `已导出灰度页：${page.name}` : `整册已导出，共 ${pages.length} 页`)
      store.persist()
      return result.filePath
    } finally {
      store.busy = false
      store.notify()
    }
  })
  ipcMain.handle('page:export', async (_event, dataUrl) => {
    if (store.busy) throw new Error('当前操作尚未结束')
    store.busy = true
    store.notify()
    try {
      const data = z
        .string()
        .max(100 * 1024 * 1024)
        .regex(/^data:image\/png;base64,/)
        .parse(dataUrl)
      const result = await dialog.showSaveDialog(window, {
        title: '导出漫画页',
        defaultPath: productionPath(
          app.getPath('desktop'),
          store.project.name,
          store.project.name + '.png',
          '素材',
        ),
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      })
      if (result.canceled || !result.filePath) {
        return null
      }
      const page = store.project.pages.find((entry) => entry.id === store.project.activePageId)!
      writeFileSync(
        result.filePath,
        await sharp(Buffer.from(data.split(',')[1], 'base64'))
          .withMetadata({ density: page.dpi })
          .png()
          .toBuffer(),
      )
      store.log('导出', `已导出 ${result.filePath}`)
      store.persist()
      return result.filePath
    } finally {
      store.busy = false
      store.notify()
    }
  })
  ipcMain.handle('proposal:adopt', (_event, id, adopt) =>
    store.adopt(z.string().uuid().parse(id), z.boolean().parse(adopt)),
  )
  let confirmingClose = false
  window.on('close', (event) => {
    if (isClosing) {
      return
    }
    event.preventDefault()
    if (confirmingClose) return
    if (store.busy) {
      void dialog.showMessageBox(window, { message: '当前操作尚未完成，请完成后关闭。' })
      return
    }
    confirmingClose = true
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
          detail: String(failure),
        })
      })
      .finally(() => {
        confirmingClose = false
      })
  })
  app.on('second-instance', () => {
    window.show()
    window.focus()
  })
  const stop = await startMcp(
    store,
    async () => (await window.webContents.capturePage()).toPNG(),
    () => {
      window.show()
      window.focus()
    },
    (id) =>
      window.webContents.executeJavaScript(
        'window.chiyoRenderPage(' + (id ? JSON.stringify(id) : '') + ')',
      ),
    (options) =>
      window.webContents.executeJavaScript(`window.chiyoSetView(${JSON.stringify(options)})`),
    () => {
      if (
        !store.busy &&
        !store.editing &&
        !store.dirty &&
        !store.pendingDrafts &&
        !store.sync.pending
      )
        window.close()
    },
    frontendInput(window, store),
    referenceDirectory,
  )
  const syncFile = () => {
    if (!confirmingClose && !isClosing && !window.isDestroyed()) store.sync.poll()
  }
  const monitor = setInterval(syncFile, 500)
  monitor.unref()
  window.on('focus', syncFile)
  app.on('before-quit', () => {
    clearInterval(monitor)
    stop()
  })
  if (process.env.ELECTRON_RENDERER_URL) {
    await window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    await window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  queue.recover()
}
if (hasLock) {
  void boot().catch((error) => {
    dialog.showErrorBox('Chiyo 启动失败', String(error))
    app.exit(1)
  })
}
app.on('window-all-closed', () => app.quit())
