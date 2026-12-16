import { productionPath } from './production-paths'
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { basename, extname } from 'node:path'
import { z } from 'zod'
import { defaultBinding } from '../shared/book-spreads'
import { printSettings, type PressBook } from '../shared/print-edition'
import { inspectPressBook, exportPressPdf } from './press-pdf'
import type { ProjectStore } from './project-store'
import { differentFromSource } from './published-book'

export function registerPressDialog(window: () => BrowserWindow, store: ProjectStore) {
  let selected: { source: string; book: PressBook; projectId: string; revision: number } | undefined
  async function locked<T>(id: string, revision: number, work: () => Promise<T>) {
    // The press dialog edits its own numeric fields. Both operations read the chosen CBZ.
    if (store.busy) throw new Error('请先完成当前操作')
    if (store.project.id !== id || store.project.revision !== revision)
      throw new Error('工程已有改动，请重新选择定稿')
    store.busy = true
    store.notify()
    try {
      return await work()
    } finally {
      store.busy = false
      store.notify()
    }
  }
  ipcMain.handle('press:choose', (_event, id: string, revision: number) =>
    locked(id, revision, async () => {
      const pick = await dialog.showOpenDialog(window(), {
        title: '选择已确认的原色或灰度千代 CBZ',
        properties: ['openFile'],
        filters: [{ name: '千代出稿', extensions: ['cbz'] }],
      })
      if (pick.canceled || !pick.filePaths[0]) return null
      const source = pick.filePaths[0]
      const book = await inspectPressBook(source, store.project)
      selected = { source, book, projectId: id, revision }
      return book
    }),
  )
  ipcMain.handle(
    'press:export',
    (_event, id: string, revision: number, ticket: string, options: unknown) =>
      locked(id, revision, async () => {
        if (
          !selected ||
          selected.book.ticket !== z.string().uuid().parse(ticket) ||
          selected.projectId !== id ||
          selected.revision !== revision
        )
          throw new Error('请重新选择要出稿的 CBZ')
        const settings = printSettings
          .extend({ direction: z.enum(['rtl', 'ltr']).optional() })
          .parse(options)
        const binding = store.project.binding ?? defaultBinding
        const { source, book } = selected
        const result = await dialog.showSaveDialog(window(), {
          title: '保存印刷 PDF',
          defaultPath: productionPath(
            app.getPath('desktop'),
            store.project.name,
            basename(source, extname(source)) + '-印刷.pdf',
          ),
          filters: [{ name: '印刷 PDF', extensions: ['pdf'] }],
        })
        if (result.canceled || !result.filePath) return null
        if (extname(result.filePath).toLowerCase() !== '.pdf') throw new Error('请选择 .pdf 文件名')
        if (store.filePath) await differentFromSource(store.filePath, result.filePath)
        await exportPressPdf(
          source,
          result.filePath,
          {
            ...store.project,
            binding: { ...binding, direction: settings.direction ?? binding.direction },
          },
          book,
          settings,
        )
        return result.filePath
      }),
  )
}
