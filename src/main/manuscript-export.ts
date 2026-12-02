import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { extname } from 'node:path'
import { adoptedPages } from '../shared/model'
import { manuscriptExportSettings, pressGeometry } from '../shared/print-edition'
import { encodeBookPage, exportBook } from './book-export'
import { differentFromSource } from './published-book'
import { writePressPdf } from './press-pdf'
import type { ProjectStore } from './project-store'

export function registerManuscriptExport(window: () => BrowserWindow, store: ProjectStore) {
  ipcMain.handle(
    'book:export-direct',
    async (_event, id: string, revision: number, options: unknown) => {
      if (store.busy || store.editing) {
        throw new Error('请先完成当前编辑操作')
      }
      const project = store.project
      if (id !== project.id || revision !== project.revision) {
        throw new Error('书稿已修改，请重新检查')
      }
      const settings = manuscriptExportSettings.parse(options)
      const adopted = adoptedPages(project)
      if (settings.last < settings.first || settings.last > adopted.length) {
        throw new Error('页范围超出书稿')
      }
      const pages = adopted.slice(settings.first - 1, settings.last)
      const proofs = pages.map(({ width, height, dpi }) => ({
        width,
        height,
        dpi,
        ink: null,
        gray: settings.gray,
      }))
      if (settings.format === 'pdf') {
        for (const proof of proofs) {
          pressGeometry(proof, settings.print)
        }
      }
      store.busy = true
      store.notify()
      try {
        const ext = '.' + settings.format
        const name =
          (settings.name || project.name).replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '') ||
          '书稿'
        const save = await dialog.showSaveDialog(window(), {
          title: settings.format === 'pdf' ? '保存印刷 PDF' : '保存漫画 CBZ',
          defaultPath: name.toLowerCase().endsWith(ext) ? name : name + ext,
          filters: [{ name: settings.format.toUpperCase(), extensions: [settings.format] }],
        })
        if (save.canceled || !save.filePath) {
          return null
        }
        if (extname(save.filePath).toLowerCase() !== ext) {
          throw new Error('请选择 ' + ext + ' 文件名')
        }
        if (store.filePath) {
          await differentFromSource(store.filePath, save.filePath)
        }
        if (store.project.id !== project.id || store.project.revision !== project.revision) {
          throw new Error('书稿已修改，请重新检查')
        }
        const render = async (pageId: string): Promise<string> => {
          if (store.project.id !== project.id || store.project.revision !== project.revision) {
            throw new Error('书稿已修改，请重新检查')
          }
          const bytes = await window().webContents.executeJavaScript(
            'window.chiyoRenderPage(' + JSON.stringify(pageId) + ')',
          )
          if (store.project.revision !== project.revision) {
            throw new Error('书稿已修改，请重新检查')
          }
          return bytes
        }
        if (settings.format === 'pdf') {
          await writePressPdf(
            save.filePath,
            project,
            pages,
            proofs,
            settings.print,
            async (page, index) =>
              encodeBookPage(await render(page.id), page, index, settings.gray),
          )
        } else {
          await exportBook(save.filePath, pages, render, settings.gray)
        }
        return save.filePath
      } finally {
        store.busy = false
        store.notify()
      }
    },
  )
}
