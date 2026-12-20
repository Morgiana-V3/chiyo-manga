/** 注册素材通道和预览协议。import 处理导入与构图捕获，image 负责去底、蒙版和参考图。 */
export { registerAssetProtocol } from './asset-protocol'
export { foregroundService } from '@/main/module/asset/image/foreground'
export { psdService } from '@/main/module/asset/import/psd-import'
export { prepareV5Image, paddedReference } from '@/main/module/asset/image/reference-image'
export { renderRegionMask } from '@/main/module/asset/image/region-mask'
export { registerAssetRoutes } from './route'
export { stageGuideImage } from '@/main/module/asset/image/stage-guide'
