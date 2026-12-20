/** 为同一窗口挂载素材导入、分层文件和构图截取请求。 */
import type { DesktopContext } from '@/main/module/project'
import { registerAssetDialog } from '@/main/module/asset/import/asset-dialog'
import { registerCompositionCapture } from '@/main/module/asset/import/composition-capture'
import { registerPsdImport } from '@/main/module/asset/import/psd-dialog'

/** 注册当前工程可用的素材操作。
 * @example registerAssetRoutes(desktop)
 */
const registerAssetRoutes = (desktop: DesktopContext) => {
  registerAssetDialog(desktop)
  registerCompositionCapture(desktop)
  registerPsdImport(desktop)
}

export { registerAssetRoutes }
