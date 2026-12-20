/** 把镜头场景绘制到预览画布，衔接场景投影和界面的绘图上下文。 */
import { UserIssue } from '@/shared/outcome'
import type { CameraScene } from '@/shared/camera/camera-stage'
import type { stageMesh } from '@/shared/camera/camera-mesh'
import { renderStudio, studioLabels } from '@/shared/camera/camera-render'
import { renderStageInk, type StageInk } from '@/shared/stage/stage-ink'

/**
 * 将三维场景绘制到指定画布，可叠加模型、标记和线稿。
 * @example drawStudio({ canvas, scene, edge: 768, mesh, hasLabels: true })
 */
export const drawStudio = ({
  canvas,
  scene,
  edge,
  mesh,
  hasLabels = true,
  ink,
}: {
  canvas: HTMLCanvasElement
  scene: CameraScene
  edge: number
  mesh?: ReturnType<typeof stageMesh>
  hasLabels?: boolean
  ink?: StageInk
}) => {
  const studio = !ink ? renderStudio(scene, edge, mesh) : undefined
  const frame = studio ?? renderStageInk(scene, edge, ink!)
  const { width, height, pixels } = frame
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) {
    throw new UserIssue('取景器无法显示画面')
  }
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  if (!hasLabels || !studio) return frame
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const font = (size: number) => '700 ' + size + 'px "Segoe UI",sans-serif'
  const labelsToDraw = studioLabels(scene, studio, (label, size) => {
    context.font = font(size)
    return context.measureText(label).width
  })
  for (const { label, x, y, size, color } of labelsToDraw) {
    context.font = font(size)
    context.fillStyle = color
    context.fillText(label, x, y)
  }
  return frame
}
