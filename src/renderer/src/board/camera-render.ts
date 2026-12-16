import type { CameraScene } from '../../../shared/camera-stage'
import type { stageMesh } from '../../../shared/camera-mesh'
import { renderStudio, studioLabels } from '../../../shared/camera-render'
export function drawStudio(
  canvas: HTMLCanvasElement,
  scene: CameraScene,
  edge: number,
  mesh?: ReturnType<typeof stageMesh>,
  labels = true,
) {
  const frame = renderStudio(scene, edge, mesh)
  const { width, height, pixels } = frame
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('取景器无法显示画面')
  context.putImageData(new ImageData(pixels, width, height), 0, 0)
  if (!labels) return frame
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const font = (size: number) => '700 ' + size + 'px "Segoe UI",sans-serif'
  const labelsToDraw = studioLabels(scene, frame, (label, size) => {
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
