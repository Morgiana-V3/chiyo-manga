import { productionPath } from './production-paths'
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { extname } from 'node:path'
import { adoptedPages, publicationPages } from '../shared/model'
import { planSocial, socialPreset } from '../shared/social-edition'
import { writeSocialBook } from './social-export'
import html from './offline/reader.html?raw'
import program from './offline/reader.js?raw'
import { writeOfflineBook } from './offline/book'
import {
  editionExtension,
  editionFilename,
  manuscriptExportSettings,
  pressGeometry,
} from '../shared/print-edition'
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
      if (settings.format === 'social')
        planSocial(
          publicationPages(project).slice(settings.first - 1, settings.last),
          settings.social ?? socialPreset(),
        )
      const proofs = pages.map(({ width, height, dpi, spread }) => ({
        width,
        height,
        dpi,
        spread,
        ink: null,
        gray: settings.gray,
      }))
      if (editionExtension(settings.format) === 'pdf') {
        for (const proof of proofs) {
          pressGeometry(proof, settings.print)
        }
      }
      store.busy = true
      store.notify()
      try {
        const type = editionExtension(settings.format)
        const ext = '.' + type
        const save = await dialog.showSaveDialog(window(), {
          title: {
            html: '保存离线试读稿',
            reader: '保存阅读 PDF',
            pdf: '保存印刷 PDF',
            cbz: '保存漫画 CBZ',
            social: '保存社交长图与图集 ZIP',
          }[settings.format],
          defaultPath: productionPath(
            app.getPath('desktop'),
            project.name,
            editionFilename(settings, project.name),
          ),
          filters: [{ name: type.toUpperCase(), extensions: [type] }],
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
        const render = async (pageId: string, artOnly = !!settings.artOnly): Promise<string> => {
          if (store.project.id !== project.id || store.project.revision !== project.revision) {
            throw new Error('书稿已修改，请重新检查')
          }
          const bytes = await window().webContents.executeJavaScript(
            'window.chiyoRenderPage(' +
              JSON.stringify(pageId) +
              ',undefined,' +
              JSON.stringify(artOnly ? 'sample-art' : 'final') +
              ')',
          )
          if (store.project.revision !== project.revision) {
            throw new Error('书稿已修改，请重新检查')
          }
          return bytes
        }
        if (settings.format === 'social') {
          await writeSocialBook(
            save.filePath,
            publicationPages(project).slice(settings.first - 1, settings.last),
            settings.social ?? socialPreset(),
            render,
            settings.gray,
          )
        } else if (settings.format === 'html') {
          await writeOfflineBook(save.filePath, project, settings, render, { html, program })
        } else if (settings.format !== 'cbz') {
          await writePressPdf(
            save.filePath,
            project,
            pages,
            proofs,
            settings.print,
            async (page, index) =>
              encodeBookPage(await render(page.id), page, index, settings.gray),
            settings.format === 'reader',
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
