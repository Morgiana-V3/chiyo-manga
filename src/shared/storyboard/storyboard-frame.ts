/** 将镜头投影到分镜格内，按取景与主体显示选项生成参考画面。 */
import { stageMesh } from '@/shared/camera/camera-mesh'
import { rasterCamera } from '@/shared/camera/camera-raster'
import { cameraView, type CameraScene } from '@/shared/camera/camera-stage'
import { resolvedModel, stageSurface } from '@/shared/stage/stage-model'

/**
 * 按画格独立投影人物和场景，排除编辑器网格、编号和障碍物标签。
 * @example storyboardProjection({ scene, aspect: 1.5, edge: 768, isSubjectsOnly: true })
 */
export const storyboardProjection = ({
  scene,
  aspect,
  edge,
  isSubjectsOnly,
}: {
  scene: CameraScene
  aspect: number
  edge: number
  isSubjectsOnly: boolean
}) => {
  const width = Math.max(1, Math.round(edge * Math.min(1, aspect)))
  const height = Math.max(1, Math.round(edge * Math.min(1, 1 / aspect)))
  const view = cameraView(scene, width / height)
  // 栅格化前隐藏几何体，避免前景墙在人物身上留下空洞。保留原场景跨度并沿用原机位取景。
  const mesh = stageMesh(
    isSubjectsOnly ? { ...scene, [resolvedModel]: undefined, obstacles: [] } : scene,
    { faceGuides: true },
  )
  return { width, height, view, mesh }
}

/**
 * 按指定宽高比和边长渲染分镜画面，返回像素及实际宽高。
 * @example renderStoryboardFrame({ scene, aspect: 1.5, edge: 768, isSubjectsOnly: false })
 */
export const renderStoryboardFrame = ({
  scene,
  aspect,
  edge,
  isSubjectsOnly,
}: {
  scene: CameraScene
  aspect: number
  edge: number
  isSubjectsOnly: boolean
}) => {
  const { width, height, view, mesh } = storyboardProjection({
    scene,
    aspect,
    edge,
    isSubjectsOnly: isSubjectsOnly,
  })
  const pixels = new Uint8ClampedArray(width * height * 4)
  const { surfaces, inverseDepth } = rasterCamera({ mesh, view, width, height, pixels })
  const front = (i: number, other: number) =>
    surfaces[other] !== surfaces[i] ||
    inverseDepth[i] - inverseDepth[other] > inverseDepth[i] * inverseDepth[other] * 0.065
  for (let i = 0; i < surfaces.length; i++) {
    const id = surfaces[i]
    const p = i * 4
    if (id === 0) {
      if (!isSubjectsOnly) {
        pixels[p] = pixels[p + 1] = pixels[p + 2] = 246
        pixels[p + 3] = 255
      }
      continue
    }
    // 色标留给人物。道具和导入场景保留方向明暗，去除镜头编辑器中的棕色障碍物提示。
    if (id < 0) {
      const gray = id === stageSurface ? pixels[p + 1] : 60 + pixels[p + 1] * 0.85
      pixels[p] = pixels[p + 1] = pixels[p + 2] = gray
      continue
    }
    // 只在近侧勾画人物轮廓和相互遮挡的肢体。画格边线由页面布局单独负责。
    const x = i % width
    if (
      (x > 0 && front(i, i - 1)) ||
      (x + 1 < width && front(i, i + 1)) ||
      (i >= width && front(i, i - width)) ||
      (i + width < surfaces.length && front(i, i + width))
    ) {
      pixels[p] = 62
      pixels[p + 1] = 64
      pixels[p + 2] = 73
    }
  }
  return { width, height, pixels }
}
