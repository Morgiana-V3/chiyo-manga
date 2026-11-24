import { app, BrowserWindow, dialog, ipcMain, protocol, net } from 'electron'
import { registerReprint } from './reprint-dialog'
import { isReference } from '../shared/draft-studio'
import { registerDraftStudio } from './draft-studio'
import { registerPressDialog } from './press-dialog'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { z } from 'zod'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { sampleRequestSchema, fitsImage } from '../shared/model'
import { foregroundService } from './foreground'
import { ProjectStore } from './project-store'
import { artworkLayers, isLayerVisible } from '../shared/layers'
import { convertPublishedBook } from './published-book'
import { exportBook, encodeBookPage } from './book-export'
import { renderRegionMask } from './region-mask'
import { frontendInput } from './frontend-input'
import { startMcp } from './mcp'
import { createProject, assetKinds } from '../shared/model'
import { GenerationService } from './generation'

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

async function confirmSave(): Promise<boolean> {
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
      defaultPath: `${store.project.name.replace(/[<>:"/\\|?*]/g, '_')}.chiyo`,
      filters: [{ name: 'Chiyo 漫画工程', extensions: ['chiyo'] }],
    })
    if (result.canceled || !result.filePath) {
      return false
    }
    path = result.filePath
  }
  store.save(path)
  return true
}

async function boot(): Promise<void> {
  await app.whenReady()
  const directory = app.getPath('userData')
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
  registerDraftStudio(() => window, store)
  registerPressDialog(() => window, store)
  registerReprint(() => window, store)
  const generation = new GenerationService(
    store,
    app.getPath('appData'),
    app.isPackaged
      ? join(app.getPath('desktop'), 'novel-prompt')
      : resolve(root, '../novel-prompt'),
  )
  ipcMain.handle('provider:precise-token', (_event, token) => generation.setPreciseToken(token))
  ipcMain.handle('provider:precise-ready', () => generation.preciseReady())
  ipcMain.handle('provider:status', () => generation.status())
  ipcMain.handle('generation:run', async (_event, input, revision, operationId) => {
    await generation.generate(
      input,
      z.number().int().parse(revision),
      z.string().uuid().parse(operationId),
    )
    return store.state()
  })
  ipcMain.handle('generation:recover', async (_event, id) => {
    await generation.recover(z.string().uuid().parse(id))
    return store.state()
  })
  protocol.handle('chiyo', (request) => {
    try {
      const url = new URL(request.url)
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
  ipcMain.handle('state:get', () => store.state())
  ipcMain.handle('action:execute', (_event, request) => {
    const parsed = z
      .object({
        action: z.unknown(),
        expectedRevision: z.number().int(),
        operationId: z.string().uuid(),
      })
      .parse(request)
    return store.execute(parsed.action, parsed.expectedRevision, parsed.operationId)
  })
  ipcMain.handle('project:file', async (_event, command) => {
    if (store.busy) {
      throw new Error('正在执行方案，请稍候')
    }
    z.enum(['new', 'open', 'save', 'saveAs']).parse(command)
    store.busy = true
    store.notify()
    try {
      if (command === 'save' || command === 'saveAs') {
        await saveProject(command === 'saveAs')
      } else if (await confirmSave()) {
        if (command === 'new') {
          store.replace(createProject())
        } else {
          const result = await dialog.showOpenDialog(window, {
            filters: [{ name: 'Chiyo 漫画工程', extensions: ['chiyo'] }],
            properties: ['openFile'],
          })
          if (!result.canceled) {
            store.open(resolve(result.filePaths[0]))
          }
        }
      }
    } finally {
      store.busy = false
      store.notify()
    }
    return store.state()
  })
  const foreground = foregroundService(store)
  ipcMain.handle('assets:foreground', (_event, recipe, revision, save) =>
    foreground(recipe, z.number().int().parse(revision), z.boolean().parse(save)),
  )
  ipcMain.handle('assets:import', async (_event, kind, familyId, role) => {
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
          await store.importImage(path, parsed, { familyId: family, libraryRole })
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
        defaultPath: `${region.name.replace(/[<>:"/\\|?*]/g, '_')}-mask.png`,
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
        defaultPath: name + (edition ? '-灰度' : '') + (page ? '.png' : '.cbz'),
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
      else if (source) await convertPublishedBook(source, result.filePath, project.pages)
      else await exportBook(result.filePath, project.pages, render, !!edition)
      store.log(
        '导出',
        page ? `已导出灰度页：${page.name}` : `整册已导出，共 ${project.pages.length} 页`,
      )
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
        defaultPath: `${store.project.name}.png`,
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
  window.on('close', (event) => {
    if (isClosing) {
      return
    }
    event.preventDefault()
    if (store.busy) {
      void dialog.showMessageBox(window, { message: '当前操作尚未完成，请完成后关闭。' })
      return
    }
    void confirmSave().then((confirmed) => {
      if (confirmed) {
        isClosing = true
        window.close()
      }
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
    generation,
    () => window.webContents.executeJavaScript('window.chiyoRenderPage()'),
    (options) =>
      window.webContents.executeJavaScript(`window.chiyoSetView(${JSON.stringify(options)})`),
    () => {
      if (!store.busy && !store.editing && !store.dirty) window.close()
    },
    frontendInput(window, store),
  )
  app.on('before-quit', stop)
  if (process.env.ELECTRON_RENDERER_URL) {
    await window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    await window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}
if (hasLock) {
  void boot().catch((error) => {
    dialog.showErrorBox('Chiyo 启动失败', String(error))
    app.exit(1)
  })
}
app.on('window-all-closed', () => app.quit())
