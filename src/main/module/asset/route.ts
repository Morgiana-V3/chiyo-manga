/** 为同一窗口挂载素材导入、分层文件和构图截取请求。 */
import type { DesktopContext } from '@/main/module/project'

import { registerAssetDialog } from './asset-dialog'
import { registerCompositionCapture } from './composition-capture'
import { registerPsdImport } from './psd-dialog'

/** 注册当前工程可用的素材操作。
 * @example registerAssetRoutes(desktop)
 */
const registerAssetRoutes = (desktop: DesktopContext) => {
  registerAssetDialog(desktop)
  registerCompositionCapture(desktop)
  registerPsdImport(desktop)
}

export { registerAssetRoutes }
