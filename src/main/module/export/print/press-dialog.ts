/** 受理印刷前检查和 PDF 输出，绑定作者确认的书稿、输出位置及印刷参数。 */
import { app, dialog } from 'electron'
import { basename, extname } from 'node:path'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { defaultBinding } from '@/shared/book/book-spreads'
import { printSettings, type PressBook } from '@/shared/export/print-edition'
import { productionPath, type DesktopContext } from '@/main/module/project'
import { publicationService } from '@/main/module/export/book/published-book'

import { pressService } from './press-pdf'

/**
 * 注册印刷源稿检查和 PDF 输出命令。
 * @example registerPressDialog(desktop)
 */
export const registerPressDialog = ({ window, store, registerRequest }: DesktopContext) => {
  let selected: { source: string; book: PressBook; projectId: string; revision: number } | undefined
  const locked = async <T>(id: string, revision: number, work: () => Promise<T>) => {
    // 印刷弹窗独立编辑参数，两个操作都从选中的 CBZ 读取画稿。
    if (store.isBusy) {
      throw new UserIssue('请先完成当前操作', 'WORKSPACE_BUSY')
    }
    if (store.project.id !== id || store.project.revision !== revision) {
      throw new UserIssue('工程已有改动，请重新选择定稿', 'PROJECT_CHANGED')
    }
    store.isBusy = true
    store.notify()
    try {
      return await work()
    } finally {
      store.isBusy = false
      store.notify()
    }
  }
  registerRequest('press:choose', (_event, id: string, revision: number) =>
    locked(id, revision, async () => {
      const pick = await dialog.showOpenDialog(window, {
        title: '选择已确认的原色或灰度千代 CBZ',
        properties: ['openFile'],
        filters: [{ name: '千代出稿', extensions: ['cbz'] }],
      })
      if (pick.canceled || !pick.filePaths[0]) return null
      const source = pick.filePaths[0]
      const book = await pressService.inspectPressBook(source, store.project)
      selected = { source, book, projectId: id, revision }
      return book
    }),
  )
  registerRequest(
    'press:export',
    (_event, id: string, revision: number, ticket: string, options: unknown) =>
      locked(id, revision, async () => {
        if (
          !selected ||
          selected.book.ticket !== z.string().uuid().parse(ticket) ||
          selected.projectId !== id ||
          selected.revision !== revision
        ) {
          throw new UserIssue('请重新选择要出稿的 CBZ')
        }
        const settings = printSettings
          .extend({ direction: z.enum(['rtl', 'ltr']).optional() })
          .parse(options)
        const binding = store.project.binding ?? defaultBinding
        const { source, book } = selected
        const result = await dialog.showSaveDialog(window, {
          title: '保存印刷 PDF',
          defaultPath: productionPath({
            desktop: app.getPath('desktop'),
            title: store.project.name,
            file: basename(source, extname(source)) + '-印刷.pdf',
          }),
          filters: [{ name: '印刷 PDF', extensions: ['pdf'] }],
        })
        if (result.canceled || !result.filePath) return null
        if (extname(result.filePath).toLowerCase() !== '.pdf') {
          throw new UserIssue('请选择 .pdf 文件名')
        }
        if (store.filePath) {
          await publicationService.isDifferentFromSource(store.filePath, result.filePath)
        }
        await pressService.exportPressPdf({
          source,
          target: result.filePath,
          project: {
            ...store.project,
            binding: { ...binding, direction: settings.direction ?? binding.direction },
          },
          book,
          options: settings,
        })
        return result.filePath
      }),
  )
}
