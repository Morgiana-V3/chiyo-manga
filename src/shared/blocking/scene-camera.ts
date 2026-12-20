/** 根据场景机位和取景参数计算画面窗口范围。 */
import type { Asset, Layer } from '@/shared/schema/project'

type SceneCamera = NonNullable<Layer['sceneCamera']>

/**
 * 根据场景素材、目标画格和镜头参数计算实际取景窗口。
 * @example sceneWindow(asset, panel, camera)
 */
export const sceneWindow = (
  asset: Pick<Asset, 'width' | 'height'>,
  panel: Pick<Layer, 'width' | 'height'>,
  camera: SceneCamera,
) => {
  const scale = Math.max(panel.width / asset.width, panel.height / asset.height) * camera.zoom
  const width = Math.min(asset.width, panel.width / scale)
  const height = Math.min(asset.height, panel.height / scale)
  return {
    left: Math.max(0, Math.min(asset.width - width, camera.focus[0] * asset.width - width / 2)),
    top: Math.max(0, Math.min(asset.height - height, camera.focus[1] * asset.height - height / 2)),
    width,
    height,
  }
}
