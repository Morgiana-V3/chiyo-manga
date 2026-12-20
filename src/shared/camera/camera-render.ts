/** 生成镜头预览画面及其标识，协调几何投影、着色与人物信息。 */
import { obstacleLetter } from '@/shared/blocking/scene-obstacles'
import { stageSurface } from '@/shared/stage/stage-model'
import { shadeSet } from '@/shared/stage/stage-light'

import { cameraView, worldPoint, type CameraScene, type CameraView } from './camera-stage'
import { stageMesh } from './camera-mesh'
import { rasterCamera, visibleBounds, type CameraFrame } from './camera-raster'

// 标记折痕与深度跳变，忽略墙面内部三角边。斜面投影上的深度倒数也呈线性变化。
const clay = ({
  frame,
  index,
  x,
  y,
}: {
  frame: CameraFrame
  index: number
  x: number
  y: number
}) => {
  const { pixels, surfaces, width, height, inverseDepth: d } = frame
  if (!pixels) return
  const p = index * 4
  let edge = 0
  for (const step of [1, width]) {
    if (step === 1 ? x === 0 || x === width - 1 : y === 0 || y === height - 1) {
      continue
    }
    const other = index + step
    if (surfaces[other] !== stageSurface) {
      edge = 0.5
      break
    }
    const bend = Math.abs(d[other] + d[index - step] - 2 * d[index]) / d[index]
    const isCrease = Math.abs(pixels[p] - pixels[other * 4]) > 18
    if (isCrease || (bend > 0.005 && Math.abs(d[other] - d[index]) > d[index] * 0.003)) {
      edge = 0.37
    }
  }
  if (edge) {
    for (let channel = 0; channel < 3; channel++) {
      pixels[p + channel] *= 1 - edge
    }
  }
}

const studio = ({
  view,
  frame,
  hasSet,
}: {
  view: CameraView
  frame: CameraFrame
  hasSet: boolean
}) => {
  const { pixels, surfaces, width, height } = frame
  if (!pixels) return
  const { eye, forward, up, right, cx, cy, fx, fy } = view
  // 让每个空像素与地面相交，俯视、仰视和镜头滚转时网格都固定在地面上。
  for (let y = 0; y < height; y++) {
    const v = (cy - (y + 0.5) / height) / fy
    const rayX = forward[0] + v * up[0]
    const rayY = forward[1] + v * up[1]
    const rayZ = forward[2] + v * up[2]
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const pixel = index * 4
      const id = surfaces[index]
      if (id === stageSurface) {
        clay({ frame, index, x, y })
        continue
      }
      if (id) {
        if (
          id < 0 &&
          (surfaces[index - 1] !== id ||
            surfaces[index + 1] !== id ||
            surfaces[index - width] !== id ||
            surfaces[index + width] !== id)
        ) {
          pixels[pixel] = 196
          pixels[pixel + 1] = 155
          pixels[pixel + 2] = 104
        }
        continue
      }
      const u = ((x + 0.5) / width - cx) / fx
      const directionY = rayY + u * right[1]
      let line = 0
      const isGround = directionY < 0
      if (directionY < -0.001) {
        const t = -eye[1] / directionY
        const wx = eye[0] + (rayX + u * right[0]) * t
        const wz = eye[2] + (rayZ + u * right[2]) * t
        const spacing = Math.min(
          Math.abs(wx * 2 - Math.round(wx * 2)),
          Math.abs(wz * 2 - Math.round(wz * 2)),
        )
        const step = Math.max(0.008, t / (fx * width))
        line = 20 * Math.min(1, 8 / t) * Math.min(1, Math.max(0, 1.4 - spacing / step / 1.8))
      }
      if (hasSet) {
        const value = isGround ? 215 + line : 244
        pixels[pixel] = value - 2
        pixels[pixel + 1] = value
        pixels[pixel + 2] = value + 3
        pixels[pixel + 3] = 255
        continue
      }
      pixels[pixel] = (isGround ? 35 : 26) + line
      pixels[pixel + 1] = (isGround ? 39 : 28) + line
      pixels[pixel + 2] = (isGround ? 47 : 34) + line
      pixels[pixel + 3] = 255
    }
  }
}

/**
 * 按目标边长渲染镜头，返回像素、投影和可见性数据。
 * @example const preview = renderStudio(scene, 768, mesh)
 */
export const renderStudio = (scene: CameraScene, edge: number, mesh = stageMesh(scene)) => {
  const view = cameraView(scene)
  const width = Math.round(edge * Math.min(1, view.ratio))
  const height = Math.round(edge * Math.min(1, 1 / view.ratio))
  const pixels = new Uint8ClampedArray(width * height * 4)
  const frame = rasterCamera({ mesh, view, width, height, pixels })
  studio({ view, frame, hasSet: !!scene.stage })
  if (scene.stage) {
    shadeSet(mesh, view, frame)
  }
  return { ...frame, pixels, view }
}

/**
 * 根据取景和文字测量结果安排角色标记。
 * @example studioLabels(scene, frame, measure)
 */
export const studioLabels = (
  scene: CameraScene,
  frame: ReturnType<typeof renderStudio>,
  measure: (label: string, size: number) => number,
) => {
  const { width, height, view, surfaces, pixels } = frame
  const edge = Math.max(width, height)
  const labels: { label: string; x: number; y: number; size: number; color: string }[] = []
  for (const [id, bounds] of visibleBounds(frame)) {
    if (id === stageSurface) {
      continue
    }
    const actor = scene.actors.find((entry) => entry.slot === id)
    const chest = actor && view.project(worldPoint(actor, 1.25, scene.stage?.span))
    const x = chest ? chest.x * width : (bounds.left + bounds.right) / 2
    const y = chest ? chest.y * height : (bounds.top + bounds.bottom) / 2
    const startSize = Math.min(
      edge / 24,
      (bounds.right - bounds.left) * 0.39,
      (bounds.bottom - bounds.top) * 0.31,
    )
    const label = actor ? String(id) : obstacleLetter(-id)
    // 编号留在各自可见的轮廓内，道具优先选择完整表面，避免字母跨出顶面边缘。
    const offsets = actor ? [0] : [0, 0.22, -0.22]
    let isDrawn = false
    for (const size of [startSize, startSize * 0.76]) {
      if (isDrawn || size < 7) {
        break
      }
      const half = measure(label, size) / 2
      for (const offset of offsets) {
        const baseline = y + offset * (bounds.bottom - bounds.top)
        if (
          x - half < 0 ||
          x + half >= width ||
          baseline - size / 2 < 0 ||
          baseline + size / 2 >= height
        ) {
          continue
        }
        const sample = (sx: number, sy: number) => Math.floor(sy) * width + Math.floor(sx)
        const color = pixels[sample(x, baseline) * 4]
        const canFit = [x - half, x, x + half].every((sx) =>
          [baseline - size * 0.38, baseline, baseline + size * 0.38].every((sy) => {
            const index = sample(sx, sy)
            return surfaces[index] === id && pixels[index * 4] === color
          }),
        )
        if (!canFit) {
          continue
        }
        labels.push({
          label,
          x,
          y: baseline,
          size,
          color: actor || color >= 180 ? '#1a1c22' : '#ffe2b7',
        })
        isDrawn = true
        break
      }
    }
  }
  return labels
}
