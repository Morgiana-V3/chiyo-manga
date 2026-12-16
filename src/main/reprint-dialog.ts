import { productionPath } from './production-paths'
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import type { ProjectStore } from './project-store'
import { readProjectArchive } from './project-archive'
import { differentFromSource } from './published-book'
import { exportReprint } from './reprint'

export function registerReprint(window: () => BrowserWindow, store: ProjectStore) {
  ipcMain.handle('book:reprint', async (_e, id: string, revision: number) => {
    if (store.busy || store.editing) throw new Error('请先完成当前编辑操作')
    const current = store.project
    if (current.id !== id || current.revision !== revision)
      throw new Error('工程已有改动，请重新打开续版出稿')
    store.busy = true
    store.notify()
    try {
      const pick = async (title: string, ext: string) => {
        const result = await dialog.showOpenDialog(window(), {
          title,
          properties: ['openFile'],
          filters: [{ name: title, extensions: [ext] }],
        })
        return result.canceled ? undefined : result.filePaths[0]
      }
      const previousFile = await pick('选择上一次出版时保存的千代工程', 'chiyo')
      if (!previousFile) return null
      const previous = readProjectArchive(previousFile).project
      if (previous.id !== current.id) throw new Error('旧版与当前工程的作品标识不同')
      const source = await pick('选择与旧工程配套的原色 CBZ', 'cbz')
      if (!source) return null
      const target = await dialog.showSaveDialog(window(), {
        title: '保存续版漫画',
        defaultPath: productionPath(
          app.getPath('desktop'),
          current.name,
          current.name.replace(/[<>:"/\\|?*]/g, '_') + '-续版.cbz',
        ),
        filters: [{ name: '漫画书归档', extensions: ['cbz'] }],
      })
      if (target.canceled || !target.filePath) return null
      const file = target.filePath
      await differentFromSource(previousFile, file)
      if (store.filePath) await differentFromSource(store.filePath, file)
      const result = await exportReprint(previous, current, source, file, (id) =>
        window().webContents.executeJavaScript(`window.chiyoRenderPage(${JSON.stringify(id)})`),
      )
      store.log(
        '导出',
        `续版已导出，沿用 ${result.pages.filter((r) => r.result === 'retained').length} 页定稿`,
      )
      store.persist()
      return result
    } finally {
      store.busy = false
      store.notify()
    }
  })
}
