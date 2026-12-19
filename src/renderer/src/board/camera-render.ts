import type { CameraScene } from '../../../shared/camera-stage'
import type { stageMesh } from '../../../shared/camera-mesh'
import { renderStudio, studioLabels } from '../../../shared/camera-render'
import { renderStageInk, type StageInk } from '../../../shared/stage-ink'
export function drawStudio(
  canvas: HTMLCanvasElement,
  scene: CameraScene,
  edge: number,
  mesh?: ReturnType<typeof stageMesh>,
  labels = true,
  ink?: StageInk,
) {
  const studio = !ink ? renderStudio(scene, edge, mesh) : undefined
  const frame = studio ?? renderStageInk(scene, edge, ink!)
  const { width, height, pixels } = frame
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('取景器无法显示画面')
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  if (!labels || !studio) return frame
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
