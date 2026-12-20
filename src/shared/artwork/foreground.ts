/** 估算纸白与前景之间的透明度，按抠图设置提取可叠放的前景图像。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'

const unit = z.number().min(0).max(1)
export const matteSchema = z.object({
  /** 生成抠图结果所用的原素材标识。 */
  sourceId: z.string().uuid(),
  /** 当时原图的内容摘要，用于识别图片变化。 */
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  /** 识别纸白的亮度阈值，范围为 150 到 254。 */
  threshold: z.number().int().min(150).max(254),
  /** 填补轮廓间隙的像素数，范围为 0 到 3。 */
  gap: z.number().int().min(0).max(3),
  /** 是否只清除手动标记的背景。 */
  onlyMarkedBackground: z.boolean().optional(),
  /** 手动清除、保护或擦除的笔触，最多 256 个。 */
  marks: z
    .array(
      z.object({
        /** 区域清除、前景保护或手动擦除。 */
        mode: z.enum(['clearArea', 'protect', 'erase']),
        /** 笔触中心相对原图宽度的位置。 */
        x: unit,
        /** 笔触中心相对原图高度的位置。 */
        y: unit,
        /** 笔触半径与原图短边之比。 */
        radius: z.number().min(0.001).max(0.08),
      }),
    )
    .max(256),
})
export type Matte = z.infer<typeof matteSchema>

// 旧工程保留手绘蒙版等原有配方。新抠图只自动分离与外部连通的纸白。
/**
 * 创建绑定原图摘要的去白底参数，记录默认阈值与间隙。
 * @example whitePaperMatte(source)
 */
export const whitePaperMatte = (source: {
  id: string
  sha256: string
  width: number
  height: number
}): Matte => {
  // 轮廓细缝随原图分辨率变化。按短边约千分之二填补缝隙并限制上限，避免破坏细节。
  const gap = Math.max(1, Math.min(3, Math.round(Math.min(source.width, source.height) / 450)))
  return { sourceId: source.id, sourceHash: source.sha256, threshold: 242, gap, marks: [] }
}

// 直接处理原始像素，保证保存结果与预览倍率无关。
/**
 * 按去底参数从 RGBA 像素中分离前景，校验图像尺寸和标记。
 * @example extractForeground({ rgba, width, height, recipe })
 */
export const extractForeground = ({
  rgba,
  width,
  height,
  recipe,
}: {
  rgba: Uint8Array
  width: number
  height: number
  recipe: Matte
}) => {
  const count = width * height
  if (count !== rgba.length / 4 || !width || !height) {
    throw new UserIssue('无效的画稿尺寸', 'INVALID_INPUT')
  }
  const white = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const p = i * 4
    white[i] = Number(
      !rgba[p + 3] || Math.min(rgba[p], rgba[p + 1], rgba[p + 2]) >= recipe.threshold,
    )
  }
  // 先收缩可通行的白色区域再填充，最后恢复边缘，避免从细小开口漏入本应封闭的衣服内部。
  let field = white
  for (let step = 0; step < recipe.gap; step++) {
    const next = new Uint8Array(field)
    for (let i = 0; i < count; i++) {
      if (!field[i]) {
        continue
      }
      const x = i % width
      if (
        (x && !field[i - 1]) ||
        (x + 1 < width && !field[i + 1]) ||
        (i >= width && !field[i - width]) ||
        (i + width < count && !field[i + width])
      ) {
        next[i] = 0
      }
    }
    field = next
  }
  let removed = new Uint8Array(count)
  const queue = new Int32Array(count)
  let head = 0
  let tail = 0
  const seed = (i: number) => {
    if (field[i] && !removed[i]) {
      removed[i] = 1
      queue[tail++] = i
    }
  }
  if (!recipe.onlyMarkedBackground) {
    for (let x = 0; x < width; x++) {
      seed(x)
      seed(count - width + x)
    }
    for (let y = 0; y < height; y++) {
      seed(y * width)
      seed((y + 1) * width - 1)
    }
  }
  const point = (v: number, size: number) => Math.round(v * (size - 1))
  for (const m of recipe.marks) {
    if (m.mode === 'clearArea') {
      seed(point(m.y, height) * width + point(m.x, width))
    }
  }
  while (head < tail) {
    const i = queue[head++]
    const x = i % width
    if (x) {
      seed(i - 1)
    }
    if (x + 1 < width) {
      seed(i + 1)
    }
    if (i >= width) {
      seed(i - width)
    }
    if (i + width < count) {
      seed(i + width)
    }
  }
  for (let step = 0; step < recipe.gap; step++) {
    const next = new Uint8Array(removed)
    for (let i = 0; i < count; i++) {
      if (!white[i] || removed[i]) {
        continue
      }
      const x = i % width
      if (
        (x && removed[i - 1]) ||
        (x + 1 < width && removed[i + 1]) ||
        (i >= width && removed[i - width]) ||
        (i + width < count && removed[i + width])
      ) {
        next[i] = 1
      }
    }
    removed = next
  }
  const result = new Uint8Array(rgba)
  for (let i = 0; i < count; i++) {
    const p = i * 4
    const x = i % width
    if (removed[i]) {
      result[p + 3] = 0
      continue
    }
    if (
      !(x && removed[i - 1]) &&
      !(x + 1 < width && removed[i + 1]) &&
      !(i >= width && removed[i - width]) &&
      !(i + width < count && removed[i + width])
    ) {
      continue
    }
    // 在半透明边缘分离白底颜色，同时保留深色墨迹。
    const light = Math.min(rgba[p], rgba[p + 1], rgba[p + 2])
    const alpha = 1 - Math.min(light, 225) / 255
    for (let c = 0; c < 3; c++) {
      result[p + c] = Math.max(0, Math.round(255 - (255 - rgba[p + c]) / alpha))
    }
    result[p + 3] = Math.round(alpha * rgba[p + 3])
  }
  for (const m of recipe.marks) {
    if (m.mode === 'clearArea') {
      continue
    }
    const cx = point(m.x, width)
    const cy = point(m.y, height)
    const r = Math.max(1, m.radius * Math.min(width, height))
    for (
      let y = Math.max(0, Math.ceil(cy - r));
      y <= Math.min(height - 1, Math.floor(cy + r));
      y++
    ) {
      for (
        let x = Math.max(0, Math.ceil(cx - r));
        x <= Math.min(width - 1, Math.floor(cx + r));
        x++
      ) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) {
          continue
        }
        const p = (y * width + x) * 4
        if (m.mode === 'erase') {
          result[p + 3] = 0
        } else {
          for (let c = 0; c < 4; c++) {
            result[p + c] = rgba[p + c]
          }
        }
      }
    }
  }
  return result
}
