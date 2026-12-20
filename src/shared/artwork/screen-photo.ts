/** 校验画面内的屏幕四角与遮挡轮廓，将照片或文字透视贴合到屏幕上。 */
import { z } from 'zod'

import { validRegion } from '@/shared/schema/region'

export type ScreenPoint = [number, number]
const unit = z.number().min(0).max(1)
const corner = z.tuple([unit, unit])

/**
 * 校验四个角点能否组成可投影的屏幕区域。
 * @example validScreen(points)
 */
export const validScreen = (points: ScreenPoint[]) => {
  return (
    points.length === 4 &&
    points.every(([x, y], i) => {
      const [bx, by] = points[(i + 1) % 4]
      const [cx, cy] = points[(i + 2) % 4]
      return (bx - x) * (cy - by) - (by - y) * (cx - bx) > 0.00001
    })
  )
}

export const screenPhotoSchema = z.object({
  /** 贴到屏幕上的图片素材版本。 */
  assetId: z.string().uuid(),
  /** 屏幕四角在原图中的归一化坐标，顺时针排列。 */
  corners: z
    .tuple([corner, corner, corner, corner])
    .refine(validScreen, '四角须顺时针围成凸四边形'),
  /** 是否跟随同系列素材的采用版本。 */
  follow: z.boolean(),
  /** contain 表示保留完整图片，省略时填满屏幕。 */
  fit: z.literal('contain').optional(),
  /** 前景遮住屏幕的归一化多边形范围。 */
  occlusion: z.array(corner).min(3).max(128).refine(validRegion).optional(),
  /** 屏幕图片的归一化取景中心。 */
  focus: corner,
  /** 屏幕图片的取景倍率，范围为 1 到 5。 */
  zoom: z.number().min(1).max(5),
})
export type ScreenPhoto = z.infer<typeof screenPhotoSchema>

/**
 * 按目标四角将图片或文字投影到屏幕表面，可选用完整原图匹配四角。
 * @example projectScreen({ width, height, spec, source, isCornerFitEnabled })
 */
export const projectScreen = ({
  width,
  height,
  spec,
  source,
  isCornerFitEnabled = false,
}: {
  width: number
  height: number
  spec: Pick<ScreenPhoto, 'corners' | 'focus' | 'zoom' | 'fit'>
  source: { width: number; height: number; data: Uint8ClampedArray }
  isCornerFitEnabled?: boolean
}) => {
  const points = spec.corners.map(([x, y]) => [x * width, y * height] as ScreenPoint)
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const left = Math.floor(Math.min(...xs))
  const top = Math.floor(Math.min(...ys))
  const w = Math.ceil(Math.max(...xs)) - left
  const h = Math.ceil(Math.max(...ys)) - top
  const scale = Math.min(1, 1600 / Math.max(w, h))
  const ow = Math.max(1, Math.round(w * scale))
  const oh = Math.max(1, Math.round(h * scale))
  const pixels = new Uint8ClampedArray(ow * oh * 4)
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = points
  const dx1 = x1 - x2
  const dx2 = x3 - x2
  const dy1 = y1 - y2
  const dy2 = y3 - y2
  const dx3 = x0 - x1 + x2 - x3
  const dy3 = y0 - y1 + y2 - y3
  const den = dx1 * dy2 - dx2 * dy1
  const g = (dx3 * dy2 - dx2 * dy3) / den
  const j = (dx1 * dy3 - dx3 * dy1) / den
  const a = x1 - x0 + g * x1
  const b = x3 - x0 + j * x3
  const d = y1 - y0 + g * y1
  const e = y3 - y0 + j * y3
  const ratio =
    (Math.hypot(x1 - x0, y1 - y0) + Math.hypot(x2 - x3, y2 - y3)) /
    (Math.hypot(x3 - x0, y3 - y0) + Math.hypot(x2 - x1, y2 - y1))
  const isWhole = spec.fit === 'contain'
  const imageWidth = isWhole
    ? Math.max(source.width, source.height * ratio)
    : Math.min(source.width, source.height * ratio) / spec.zoom
  const cropW = isCornerFitEnabled ? source.width : imageWidth
  const cropH = isCornerFitEnabled ? source.height : cropW / ratio
  const originX = isWhole
    ? (source.width - cropW) / 2
    : Math.max(0, Math.min(source.width - cropW, spec.focus[0] * source.width - cropW / 2))
  const originY = isWhole
    ? (source.height - cropH) / 2
    : Math.max(0, Math.min(source.height - cropH, spec.focus[1] * source.height - cropH / 2))
  for (let row = 0; row < oh; row++) {
    const y = top + ((row + 0.5) * h) / oh
    for (let col = 0; col < ow; col++) {
      const x = left + ((col + 0.5) * w) / ow
      const A = a - x * g
      const B = b - x * j
      const D = d - y * g
      const E = e - y * j
      const det = A * E - B * D
      if (!det) {
        continue
      }
      const u = ((x - x0) * E - B * (y - y0)) / det
      const v = (A * (y - y0) - (x - x0) * D) / det
      if (u < 0 || v < 0 || u > 1 || v > 1) {
        continue
      }
      const o = (row * ow + col) * 4
      if (
        isWhole &&
        (originX + u * cropW < 0 ||
          originX + u * cropW >= source.width ||
          originY + v * cropH < 0 ||
          originY + v * cropH >= source.height)
      ) {
        pixels.fill(255, o, o + 4)
        continue
      }
      const sx = Math.max(0, Math.min(source.width - 1, originX + u * cropW - 0.5))
      const sy = Math.max(0, Math.min(source.height - 1, originY + v * cropH - 0.5))
      const ix = Math.floor(sx)
      const iy = Math.floor(sy)
      const fx = sx - ix
      const fy = sy - iy
      const p = (iy * source.width + ix) * 4
      const q = p + (ix + 1 < source.width ? 4 : 0)
      const stride = iy + 1 < source.height ? source.width * 4 : 0
      const src = source.data
      const wa = (1 - fx) * (1 - fy) * src[p + 3]
      const wb = fx * (1 - fy) * src[q + 3]
      const wc = (1 - fx) * fy * src[p + stride + 3]
      const wd = fx * fy * src[q + stride + 3]
      const alpha = wa + wb + wc + wd
      pixels[o + 3] = alpha
      if (alpha) {
        for (let c = 0; c < 3; c++) {
          pixels[o + c] =
            (wa * src[p + c] +
              wb * src[q + c] +
              wc * src[p + stride + c] +
              wd * src[q + stride + c]) /
            alpha
        }
      }
    }
  }
  return { pixels, ow, oh, left, top, width: w, height: h }
}
