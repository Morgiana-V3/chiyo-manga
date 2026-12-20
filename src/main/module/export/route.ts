/** 统一挂载出稿窗口的请求处理器，离线模板由桌面入口提供。 */
import type { DesktopContext } from '@/main/module/project'
import type { ReaderTemplate } from '@/main/module/export/book/offline-book'
import { registerExportDialog } from '@/main/module/export/book/export-dialog'
import { registerPressDialog } from '@/main/module/export/print/press-dialog'
import { registerReprint } from '@/main/module/export/print/reprint-dialog'

import { registerManuscriptExport } from './manuscript-export'

/** 注册当前工程可用的出稿操作。
 * @example registerExportRoutes(desktop, { html, program })
 */
const registerExportRoutes = (desktop: DesktopContext, template: ReaderTemplate) => {
  registerExportDialog(desktop)
  registerPressDialog(desktop)
  registerManuscriptExport(desktop, template)
  registerReprint(desktop)
}

export { registerExportRoutes }
