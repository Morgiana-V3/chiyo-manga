/** 将相机深度还原到场景坐标，按正交阴影图为布景叠加阴影。 */
import type { Vec3 } from '@/shared/schema/camera'
import type { CameraView } from '@/shared/camera/camera-stage'
import type { CameraMesh } from '@/shared/camera/camera-mesh'
import { rasterCamera, type CameraFrame } from '@/shared/camera/camera-raster'

import { stageSurface } from './stage-model'

// 正交阴影图以人物活动的地面为中心。应用相机逆变换，让阴影在正反打等各角度下始终贴合同一片地面。
/**
 * 根据场景几何与深度对已渲染的画面补充明暗。
 * @example shadeSet(mesh, view, frame)
 */
export const shadeSet = (mesh: CameraMesh, view: CameraView, frame: CameraFrame) => {
  const { width, height, pixels, surfaces, inverseDepth } = frame
  if (!pixels) return
  const edge = Math.max(width, height) < 600 ? 512 : 1024
  const span = 32
  const offset = 256
  const texels = edge / span
  const light = {
    cx: 0.5,
    cy: 0.5,
    fx: 1 / span,
    fy: 1 / span,
    local: ([x, y, z]: Vec3): Vec3 => [
      0.8 * x + 0.6 * z,
      0.48 * x + 0.6 * y - 0.64 * z,
      offset - 0.36 * x + 0.8 * y + 0.48 * z,
    ],
  }
  const shadow = rasterCamera({
    mesh,
    view: light,
    width: edge,
    height: edge,
    pixels: undefined,
    isOrthographic: true,
  }).inverseDepth
  const { eye, forward, right, up, fx, fy, cx, cy } = view
  for (let row = 0; row < height; row++) {
    const b = (cy - (row + 0.5) / height) / fy
    const rx = forward[0] + b * up[0]
    const ry = forward[1] + b * up[1]
    const rz = forward[2] + b * up[2]
    for (let col = 0; col < width; col++) {
      const index = row * width + col
      if (surfaces[index] !== stageSurface) {
        continue
      }
      const a = ((col + 0.5) / width - cx) / fx
      const t = 1 / inverseDepth[index]
      const x = eye[0] + (rx + a * right[0]) * t
      const y = eye[1] + (ry + a * right[1]) * t
      const z = eye[2] + (rz + a * right[2]) * t
      const sx = (0.8 * x + 0.6 * z) * texels + edge * 0.5 - 0.5
      const sy = edge * 0.5 - (0.48 * x + 0.6 * y - 0.64 * z) * texels - 0.5
      const ix = Math.round(sx)
      const iy = Math.round(sy)
      if (ix < 1 || iy < 1 || ix >= edge - 1 || iy >= edge - 1) {
        continue
      }
      const start = iy * edge + ix
      const depth = offset - 0.36 * x + 0.8 * y + 0.48 * z + 2.65 / texels
      // 平滑二值深度比较的结果，保留原始深度，减少换机位时斜长边阴影的跳动。
      const u = sx - ix
      const v = sy - iy
      const left = 0.5 * (0.5 - u) ** 2
      const rightWeight = 0.5 * (0.5 + u) ** 2
      const above = 0.5 * (0.5 - v) ** 2
      const below = 0.5 * (0.5 + v) ** 2
      let shadowed = 0
      for (let j = -1; j <= 1; j++) {
        const k = start + j * edge
        const amount =
          (shadow[k - 1] > depth ? left : 0) +
          (shadow[k] > depth ? 1 - left - rightWeight : 0) +
          (shadow[k + 1] > depth ? rightWeight : 0)
        if (j === -1) {
          shadowed += amount * above
        } else if (j === 1) {
          shadowed += amount * below
        } else {
          shadowed += amount * (1 - above - below)
        }
      }
      if (!shadowed) {
        continue
      }
      const amount = 1 - 0.3 * shadowed
      for (let c = 0; c < 3; c++) {
        pixels[index * 4 + c] *= amount
      }
    }
  }
}
