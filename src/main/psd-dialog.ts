import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { basename } from 'node:path'
import { buildPsdPage, inspectPsd, readPsdFile } from './psd-import'
import type { ProjectStore } from './project-store'

export function registerPsdImport(window: () => BrowserWindow, store: ProjectStore) {
  let selection:
    | {
        projectId: string
        revision: number
        sourceName: string
        bytes: Buffer
        preview: ReturnType<typeof inspectPsd>
      }
    | undefined
  function ready() {
    if (store.busy || store.editing) {
      throw new Error('请先完成当前编辑操作')
    }
  }
  ipcMain.handle('psd:preview', async () => {
    ready()
    const picked = await dialog.showOpenDialog(window(), {
      title: '导入 PSD 画稿',
      properties: ['openFile'],
      filters: [{ name: 'Photoshop 画稿', extensions: ['psd'] }],
    })
    if (picked.canceled || !picked.filePaths[0]) {
      return null
    }
    ready()
    selection = undefined
    const { id: projectId, revision } = store.project
    const path = picked.filePaths[0]
    const bytes = await readPsdFile(path)
    const preview = inspectPsd(bytes, path)
    if (store.project.id !== projectId || store.project.revision !== revision) {
      throw new Error('工程已修改，请重新选择 PSD')
    }
    selection = { projectId, revision, bytes, preview, sourceName: basename(path).slice(0, 200) }
    return preview
  })
  ipcMain.handle('psd:import', async (_event, ticket: unknown, mode: unknown) => {
    ready()
    const current = selection
    if (
      !current ||
      current.preview.ticket !== ticket ||
      current.projectId !== store.project.id ||
      current.revision !== store.project.revision ||
      (mode !== 'layers' && mode !== 'merged')
    ) {
      throw new Error('工程已修改，请重新选择 PSD')
    }
    store.busy = true
    store.notify()
    try {
      const { page, images } = await buildPsdPage(current.bytes, current.preview, mode)
      if (store.project.id !== current.projectId || store.project.revision !== current.revision) {
        throw new Error('工程已修改，请重新选择 PSD')
      }
      store.importLayeredPage(page, images, current.sourceName)
      selection = undefined
    } finally {
      store.busy = false
      store.notify()
    }
    return store.state()
  })
}
