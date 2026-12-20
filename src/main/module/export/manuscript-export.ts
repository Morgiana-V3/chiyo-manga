/** 受理整册直接出稿请求，核对版本、页码和印刷约束后选择对应的输出器。 */
import { app, dialog } from 'electron'
import { extname } from 'node:path'

import { UserIssue } from '@/shared/outcome'
import { adoptedPages, publicationPages } from '@/shared/model'
import { planSocial, socialPreset } from '@/shared/export/social-edition'
import {
  editionExtension,
  editionFilename,
  manuscriptExportSettings,
  pressGeometry,
} from '@/shared/export/print-edition'
import { productionPath, type DesktopContext } from '@/main/module/project'
import { writeOfflineBook, type ReaderTemplate } from '@/main/module/export/book/offline-book'
import { writeSocialBook } from '@/main/module/export/book/social-export'
import { encodeBookPage, bookExportService } from '@/main/module/export/book/book-export'
import { publicationService } from '@/main/module/export/book/published-book'
import { pressService } from '@/main/module/export/print/press-pdf'

/**
 * 注册成稿导出命令，并为离线试读提供阅读模板。
 * @example registerManuscriptExport(desktop, template)
 */
export const registerManuscriptExport = (
  { window, store, registerRequest, renderPage }: DesktopContext,
  template: ReaderTemplate,
) => {
  registerRequest(
    'book:export-direct',
    async (_event, id: string, revision: number, options: unknown) => {
      if (store.isBusy || store.isEditing) {
        throw new UserIssue('请先完成当前编辑操作', 'WORKSPACE_BUSY')
      }
      const project = store.project
      if (id !== project.id || revision !== project.revision) {
        throw new UserIssue('书稿已修改，请重新检查')
      }
      const settings = manuscriptExportSettings.parse(options)
      const adopted = adoptedPages(project)
      if (settings.last < settings.first || settings.last > adopted.length) {
        throw new UserIssue('页范围超出书稿')
      }
      const pages = adopted.slice(settings.first - 1, settings.last)
      if (settings.format === 'social') {
        planSocial(
          publicationPages(project).slice(settings.first - 1, settings.last),
          settings.social ?? socialPreset(),
        )
      }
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
      store.isBusy = true
      store.notify()
      try {
        const type = editionExtension(settings.format)
        const ext = '.' + type
        const save = await dialog.showSaveDialog(window, {
          title: {
            html: '保存离线试读稿',
            reader: '保存阅读 PDF',
            pdf: '保存印刷 PDF',
            cbz: '保存漫画 CBZ',
            social: '保存社交长图与图集 ZIP',
          }[settings.format],
          defaultPath: productionPath({
            desktop: app.getPath('desktop'),
            title: project.name,
            file: editionFilename(settings, project.name),
          }),
          filters: [{ name: type.toUpperCase(), extensions: [type] }],
        })
        if (save.canceled || !save.filePath) {
          return null
        }
        if (extname(save.filePath).toLowerCase() !== ext) {
          throw new UserIssue('请选择 ' + ext + ' 文件名')
        }
        if (store.filePath) {
          await publicationService.isDifferentFromSource(store.filePath, save.filePath)
        }
        if (store.project.id !== project.id || store.project.revision !== project.revision) {
          throw new UserIssue('书稿已修改，请重新检查')
        }
        const render = async (pageId: string, artOnly = !!settings.artOnly): Promise<string> => {
          if (store.project.id !== project.id || store.project.revision !== project.revision) {
            throw new UserIssue('书稿已修改，请重新检查')
          }
          const bytes = await renderPage({ pageId, view: artOnly ? 'sample-art' : 'final' })
          if (store.project.revision !== project.revision) {
            throw new UserIssue('书稿已修改，请重新检查')
          }
          return bytes
        }
        if (settings.format === 'social') {
          await writeSocialBook({
            destination: save.filePath,
            sheets: publicationPages(project).slice(settings.first - 1, settings.last),
            settings: settings.social ?? socialPreset(),
            render,
            isGray: settings.gray,
          })
        } else if (settings.format === 'html') {
          await writeOfflineBook({
            destination: save.filePath,
            project,
            options: settings,
            render,
            template,
          })
        } else if (settings.format !== 'cbz') {
          await pressService.writePressPdf({
            target: save.filePath,
            project,
            pages,
            proofPages: proofs,
            settings: settings.print,
            read: async (page, index) =>
              encodeBookPage({ url: await render(page.id), page, index, isGray: settings.gray }),
            isReading: settings.format === 'reader',
          })
        } else {
          await bookExportService.exportBook({
            destination: save.filePath,
            pages,
            renderPage: render,
            isGray: settings.gray,
          })
        }
        return save.filePath
      } finally {
        store.isBusy = false
        store.notify()
      }
    },
  )
}
