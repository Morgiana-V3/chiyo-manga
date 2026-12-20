/** 启动千代桌面应用。按工程、素材、出稿和助手职责注册窗口能力，接入外部 MCP。 */

import { app, BrowserWindow, dialog, protocol } from 'electron'
import { join } from 'node:path'

import { UserIssue, outcome } from '@/shared/outcome'
import type { McpHealth } from '@/shared/model'
import html from '@/main/offline/reader.html?raw'
import program from '@/main/offline/reader.js?raw'
import { registerExportRoutes } from '@/main/module/export'
import { registerAssetRoutes, registerAssetProtocol } from '@/main/module/asset'
import { environment } from '@/main/config/environment'
import { failureService } from '@/main/lib/failure'
import {
  ProjectStore,
  frontendInput,
  createDesktopContext,
  registerProjectDialog,
} from '@/main/module/project'
import { startMcp, connectionConfig } from '@/main/module/mcp'
import { registerWorkspaceDialog } from '@/main/module/workspace'
import { registerImageTasks } from '@/main/module/generation'

app.setName('Chiyo Manga')
if (!app.isPackaged) {
  app.setPath('userData', join(app.getPath('appData'), 'chiyo-manga-dev'))
  if (environment.debugPort) {
    app.commandLine.appendSwitch('remote-debugging-port', environment.debugPort)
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
const boot = async (): Promise<void> => {
  await app.whenReady()
  const directory = app.getPath('userData')
  const root = app.getAppPath()
  const mcpHealth: McpHealth = { tools: 0 }
  const store = new ProjectStore(directory, {
    root,
    dataDirectory: directory,
    mode: app.isPackaged ? 'production' : 'development',
    ...connectionConfig(directory, root, app.isPackaged ? process.resourcesPath : undefined),
  })
  const referenceDirectory = join(
    __dirname,
    environment.rendererUrl ? '../../src/renderer/public/reference' : '../renderer/reference',
  )
  const releaseAssets = registerAssetProtocol(store)
  const window = new BrowserWindow({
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
  const desktop = createDesktopContext(window, store, referenceDirectory)
  registerProjectDialog(desktop)
  registerWorkspaceDialog(desktop)
  registerAssetRoutes(desktop)
  const imageTasks = registerImageTasks(desktop)
  registerExportRoutes(desktop, { html, program })
  desktop.registerRequest('mcp:health', (event) => {
    if (event.sender !== window.webContents) {
      throw new UserIssue('当前窗口无权读取连接状态')
    }
    return { ...mcpHealth }
  })
  const focusWindow = () => {
    if (window.isDestroyed()) return
    window.show()
    window.focus()
  }
  app.on('second-instance', focusWindow)
  window.once('closed', () => {
    app.off('second-instance', focusWindow)
    releaseAssets()
  })
  const stop = await startMcp({
    store,
    screenshot: async () => (await window.webContents.capturePage()).toPNG(),
    show: focusWindow,
    renderPage: (pageId, panelId, omitText) =>
      desktop.renderPage({ pageId, panelId, view: omitText ? 'storyboard-no-text' : 'final' }),
    setView: async (options) =>
      outcome.unwrap(
        await window.webContents.executeJavaScript(
          `window.chiyoSetView(${JSON.stringify(options)})`,
        ),
      ),
    closeWindow: () => {
      if (
        !store.isBusy &&
        !store.isEditing &&
        !store.isDirty &&
        !store.pendingDrafts &&
        !store.sync.pending
      ) {
        window.close()
      }
    },
    dragCanvas: frontendInput(window, store),
    referenceDirectory,
    readFocus: () => window.webContents.executeJavaScript('window.chiyoCanvasFocus?.()'),
    health: mcpHealth,
  })
  app.once('before-quit', () => stop())
  if (environment.rendererUrl) {
    await window.loadURL(environment.rendererUrl)
  } else {
    await window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  imageTasks.recoverAnnotations()
}
if (hasLock) {
  void boot().catch((error) => {
    dialog.showErrorBox('千代启动失败', failureService.report('app.boot', error).message)
    app.exit(1)
  })
}
app.on('window-all-closed', () => app.quit())
