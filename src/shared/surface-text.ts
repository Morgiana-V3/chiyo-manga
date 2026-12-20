/** 识别底稿中的可用留白，校验贴面文字并计算逐行绘制范围。 */
import { z } from 'zod'

import { validScreen, type ScreenPoint } from './screen-photo'

const coord = z.number().min(0).max(1)
const corner = z.tuple([coord, coord])
export const surfaceForms = {
  call: '来电',
  search: '搜索',
  form: '选项表',
  note: '纸面文字',
} as const

/**
 * 将表面文字拆成可绘制的内容行。
 * @example surfaceLines(value)
 */
export const surfaceLines = (value: string) => {
  return value
    .split(/\r?\n/u)
    .map((l) => l.trim())
    .filter(Boolean)
}

export const surfaceTextSchema = z
  .object({
    /** 标记物体表面时原图的内容摘要。 */
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/u),
    /** 从左上角开始顺时针排列的四个归一化投影点。 */
    corners: z
      .tuple([corner, corner, corner, corner])
      .refine(validScreen, '请从左上角起顺时针标出四个角'),
    /** 来电、搜索、表单或便笺等排版类型。 */
    kind: z.enum(['call', 'search', 'form', 'note']),
    /** 表面文字的名称或标题。 */
    title: z.string().trim().min(1, '请输入名称或标题').max(26, '标题最多 26 个字'),
    /** 表面显示的正文内容。 */
    content: z.string().trim().max(280, '文字最多 280 个字'),
    /** 表单中选中选项的索引，从 0 开始。 */
    checked: z.number().int().min(0).max(4).optional(),
    /** 表单上的署名。 */
    signedBy: z.string().trim().min(1).max(9, '署名最多 9 个字').optional(),
  })
  .superRefine((v, ctx) => {
    const lines = surfaceLines(v.content)
    if ((v.kind === 'call' || v.kind === 'search') && v.title.length > 10) {
      ctx.addIssue({ code: 'custom', message: '手机上的名称或搜索词请控制在 10 个字以内' })
    }
    if (v.kind === 'form' && (lines.length < 3 || lines.length > 6)) {
      ctx.addIssue({ code: 'custom', message: '第一行写问题，再分行写 2 到 5 个选项' })
    }
    if (v.kind !== 'form' && (v.checked !== undefined || v.signedBy !== undefined)) {
      ctx.addIssue({ code: 'custom', message: '只有选项表可以勾选或署名' })
    }
    if (v.checked !== undefined && v.checked >= lines.length - 1) {
      ctx.addIssue({ code: 'custom', message: '请重新选择勾选的选项' })
    }
    if (
      v.kind === 'search' &&
      (lines.length > 3 || lines.some((line) => Array.from(line).length > 16))
    ) {
      ctx.addIssue({ code: 'custom', message: '搜索结果最多 3 行，每行不超过 16 个字' })
    }
    if (lines.length > 8 || lines.some((line) => line.length > 36)) {
      ctx.addIssue({ code: 'custom', message: '正文最多 8 行，每行最多 36 个字' })
    }
  })
export type SurfaceText = z.infer<typeof surfaceTextSchema>
// 更换图像后，提供给纯文本上下文的说明仍需对应可见墨迹。
/**
 * 结合文字和来源图摘要生成表面排字说明。
 * @example surfaceCaption(spec, sourceHash)
 */
export const surfaceCaption = (spec: SurfaceText | null | undefined, sourceHash?: string) => {
  if (!spec || spec.sourceHash !== sourceHash) return
  const lines = spec.kind === 'call' ? [] : surfaceLines(spec.content)
  if (spec.kind === 'form') {
    for (let i = 1; i < lines.length; i++) {
      lines[i] = (spec.checked === i - 1 ? '☑' : '☐') + lines[i]
    }
    if (spec.signedBy) {
      lines.push('签名　' + spec.signedBy)
    }
  }
  return { name: '画内·' + surfaceForms[spec.kind], text: [spec.title, ...lines].join('　') }
}
export type SurfaceCorners = SurfaceText['corners']

/**
 * 循环调整四个角点的起点，将表面文字旋转四分之一圈。
 * @example rotateSurface(corners)
 */
export const rotateSurface = (corners: SurfaceCorners): SurfaceCorners => {
  return [corners[1], corners[2], corners[3], corners[0]]
}

// 被墨线包围的近白区域仅作为候选，需要排除页面外缘并让作者预览后再应用。
type Pt = ScreenPoint
const turn = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const chain = (points: Pt[]) => {
  const stack: Pt[] = []
  for (const p of points) {
    while (stack.length >= 2 && turn(stack[stack.length - 2], stack[stack.length - 1], p) <= 0) {
      stack.pop()
    }
    stack.push(p)
  }
  return stack.slice(0, -1)
}
const quadrilateral = (edges: Pt[]) => {
  const sorted = edges.sort(([ax, ay], [bx, by]) => ax - bx || ay - by)
  const hull = [...chain(sorted), ...chain(sorted.reverse())]
  while (hull.length > 4) {
    let area = Infinity
    let index = 0
    for (const [i, p] of hull.entries()) {
      const candidate = turn(
        hull[(i + hull.length - 1) % hull.length],
        p,
        hull[(i + 1) % hull.length],
      )
      if (candidate < area) {
        area = candidate
        index = i
      }
    }
    hull.splice(index, 1)
  }
  if (hull.length !== 4) return
  const area = (turn(hull[0], hull[1], hull[2]) + turn(hull[0], hull[2], hull[3])) / 2
  return { hull, area }
}

/**
 * 根据目标横竖方向和图片尺寸确定角点顺序。
 * @example orientSurface({ points, width, height, isPortrait: true })
 */
export const orientSurface = ({
  points,
  width,
  height,
  isPortrait,
}: {
  points: SurfaceCorners
  width: number
  height: number
  isPortrait: boolean
}) => {
  const size = (i: number) =>
    Math.hypot(
      (points[i][0] - points[(i + 1) % 4][0]) * width,
      (points[i][1] - points[(i + 1) % 4][1]) * height,
    )
  let c = size(0) + size(2) < size(1) + size(3) === isPortrait ? points : rotateSurface(points)
  if (c[0][1] + c[1][1] > c[2][1] + c[3][1]) {
    c = rotateSurface(rotateSurface(c))
  }
  return c
}

/**
 * 从灰度数据中查找适合叠加文字的空白表面。
 * @example findWhiteSurfaces(bytes, width, height)
 */
export const findWhiteSurfaces = (
  bytes: Uint8Array,
  width: number,
  height: number,
): SurfaceCorners[] => {
  const n = width * height
  if (width < 8 || height < 8 || n !== bytes.length || n > 4000000) return []
  const queue = new Int32Array(n)
  const seen = new Uint8Array(n)
  const result: { corners: SurfaceCorners; score: number }[] = []
  const first = new Int32Array(height)
  const last = new Int32Array(height)
  for (let start = 0; start < n; start++) {
    if (seen[start] || bytes[start] < 240) {
      continue
    }
    let top = height
    let bottom = -1
    let right = -1
    let left = width
    let count = 1
    queue[0] = start
    seen[start] = 1
    for (let i = 0; i < count; i++) {
      const index = queue[i]
      const x = index % width
      const y = (index - x) / width
      if (y > bottom || y < top) {
        first[y] = last[y] = x
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
      } else {
        first[y] = Math.min(first[y], x)
        last[y] = Math.max(last[y], x)
      }
      left = Math.min(left, x)
      right = Math.max(right, x)
      for (const next of [
        index - width,
        index + width,
        x > 0 ? index - 1 : -1,
        x + 1 < width ? index + 1 : -1,
      ]) {
        if (next >= 0 && next < n && !seen[next] && bytes[next] >= 240) {
          seen[next] = 1
          queue[count++] = next
        }
      }
    }
    if (
      count < n * 0.009 ||
      Math.min(bottom - top, right - left) < 14 ||
      left === 0 ||
      right === width - 1 ||
      top === 0 ||
      bottom === height - 1
    ) {
      continue
    }
    const edges: Pt[] = []
    for (let y = top; y <= bottom; y++) {
      edges.push([first[y], y], [last[y], y])
    }
    const quad = quadrilateral(edges)
    if (!quad || quad.area < 16 || count / quad.area < 0.84 || count / quad.area > 1.135) {
      continue
    }
    const cx = quad.hull.reduce((s, p) => s + p[0], 0) / 4
    const cy = quad.hull.reduce((s, p) => s + p[1], 0) / 4
    const corners = quad.hull.map(([x, y]) => [
      (cx + (x - cx) * 0.975 + 0.5) / width,
      (cy + (y - cy) * 0.975 + 0.5) / height,
    ]) as SurfaceCorners
    if (validScreen(corners)) {
      result.push({ corners, score: count })
    }
  }
  return result
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((s) => s.corners)
}
