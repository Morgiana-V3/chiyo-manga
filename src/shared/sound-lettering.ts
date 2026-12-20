/** 将拟声字沿曲线排布，计算逐字位置、方向和形变。 */
import { type SoundCurve, type SoundPoint, soundCurveSchema } from '@/shared/schema/layer-effects'
import type { Layer } from '@/shared/schema/project'

/**
 * 按音效字样式创建默认排布曲线。
 * @example defaultSoundCurve(preset)
 */
export const defaultSoundCurve = (
  preset: 'impact' | 'slant' | 'ambient' = 'impact',
): SoundCurve => {
  const curve: SoundCurve = {
    points: [
      [0.1, 0.6],
      [0.48, 0.12],
      [0.9, 0.52],
    ],
    endSize: 1,
    endOpacity: 1,
    outline: 2,
    border: '#ffffff',
    tangent: true,
    face: 'hei',
  }
  if (preset === 'slant') {
    curve.points = [
      [0.1, 0.8],
      [0.52, 0.5],
      [0.9, 0.18],
    ]
    curve.endSize = 1.5
  } else if (preset === 'ambient') {
    curve.endSize = 0.45
    curve.endOpacity = 0.2
    curve.outline = 1
  }
  return curve
}
const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' })

/**
 * 按可见字素拆分音效文字，保留组合字符。
 * @example soundUnits('轰隆！')
 */
export const soundUnits = (text: string) => {
  return Array.from(segmenter.segment(text), (u) => u.segment)
}

/**
 * 检查音效文字是否满足排版要求。
 * @example validSoundText(text)
 */
export const validSoundText = (text: string) => {
  return !!text.trim() && !/[\r\n]/.test(text) && soundUnits(text).length <= 96
}

/**
 * 沿曲线计算每个音效字的位置和方向。
 * @example soundGlyphs(layer, curve)
 */
export const soundGlyphs = (
  layer: Pick<Layer, 'text' | 'width' | 'height' | 'fontSize'>,
  curve: SoundCurve,
) => {
  const points = curve.points.map(([x, y]) => [x * layer.width, y * layer.height])
  const [a, b, c] = points
  const at = (t: number): SoundPoint => {
    const k = 1 - t
    return [
      k * k * a[0] + 2 * k * t * b[0] + t * t * c[0],
      k * k * a[1] + 2 * k * t * b[1] + t * t * c[1],
    ]
  }
  const lengths = [0]
  let previous = at(0)
  for (let i = 1; i <= 96; i++) {
    const p = at(i / 96)
    lengths.push(lengths[i - 1] + Math.hypot(p[0] - previous[0], p[1] - previous[1]))
    previous = p
  }
  const units = soundUnits(layer.text)
  const sizes = units.map(
    (_, i) => layer.fontSize * (1 + ((curve.endSize - 1) * i) / Math.max(1, units.length - 1)),
  )
  const weights = [0]
  for (let i = 1; i < units.length; i++) {
    weights.push(weights[i - 1] + (sizes[i - 1] + sizes[i]) / 2)
  }
  let index = 1
  return units.map((char, i) => {
    const fraction = units.length === 1 ? 0.5 : weights[i] / weights[weights.length - 1]
    const distance = lengths[96] * fraction
    while (index < 96 && lengths[index] < distance) {
      index++
    }
    const t =
      (index -
        1 +
        (distance - lengths[index - 1]) / Math.max(1e-9, lengths[index] - lengths[index - 1])) /
      96
    const [x, y] = at(t)
    const angle =
      (Math.atan2(
        (1 - t) * (b[1] - a[1]) + t * (c[1] - b[1]),
        (1 - t) * (b[0] - a[0]) + t * (c[0] - b[0]),
      ) *
        180) /
      Math.PI
    return {
      char,
      x,
      y,
      size: sizes[i],
      opacity: 1 + ((curve.endOpacity - 1) * i) / Math.max(1, units.length - 1),
      angle: curve.tangent ? angle - 180 * Math.round(angle / 180) : 0,
    }
  })
}

type Glyph = ReturnType<typeof soundGlyphs>[number]

// 编辑器、印刷渲染和预检共用局部变换。字形缩放后先倾斜，再沿路径旋转。
/**
 * 根据字符位置及曲线变形参数计算绘制矩阵。
 * @example soundMatrix(g, curve)
 */
export const soundMatrix = (g: Glyph, curve: SoundCurve) => {
  const radians = Math.PI / 180
  const u = curve.stretchX ?? 1
  const v = curve.stretchY ?? 1
  const slant = Math.tan((curve.skew ?? 0) * radians)
  const c = Math.cos(g.angle * radians)
  const s = Math.sin(g.angle * radians)
  return [c * u, s * u, (c * slant - s) * v, (s * slant + c) * v, g.x, g.y] as const
}

/**
 * 计算变形后音效字的四角坐标。
 * @example soundCorners(g, curve)
 */
export const soundCorners = (g: Glyph, curve: SoundCurve): SoundPoint[] => {
  const [a, b, c, d, x, y] = soundMatrix(g, curve)
  // 字形变细无需额外空间。预检仍按原字框保守估算，避免漏掉边角。
  const half = (g.size * (1 + Math.max(0, curve.ink ?? 0))) / 2 + curve.outline
  return [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ].map(([dx, dy]): SoundPoint => [x + a * dx + c * dy, y + b * dx + d * dy])
}

// 在整格范围内排好新拟声词后，让选框贴近实际字形。
/**
 * 按字形的实际覆盖范围调整音效图层边界。
 * @example fitSoundBounds(layer)
 */
export const fitSoundBounds = (layer: Layer): Layer => {
  const curve = layer.soundCurve
  if (!curve) return layer
  const points = curve.points.map(([x, y]) => [x * layer.width, y * layer.height] as SoundPoint)
  const bounds = [...points, ...soundGlyphs(layer, curve).flatMap((g) => soundCorners(g, curve))]
  const pad = Math.max(2, layer.fontSize * 0.06)
  const xs = bounds.map(([x]) => x)
  const ys = bounds.map(([, y]) => y)
  const left = Math.min(...xs) - pad
  const top = Math.min(...ys) - pad
  const width = Math.max(...xs) + pad - left
  const height = Math.max(...ys) + pad - top
  if (width < 8 || height < 8 || width > 10000 || height > 10000) return layer
  const dx = left + width / 2 - layer.width / 2
  const dy = top + height / 2 - layer.height / 2
  const a = (layer.rotation * Math.PI) / 180
  const x = layer.x + layer.width / 2 + dx * Math.cos(a) - dy * Math.sin(a) - width / 2
  const y = layer.y + layer.height / 2 + dx * Math.sin(a) + dy * Math.cos(a) - height / 2
  if (Math.abs(x) > 10000 || Math.abs(y) > 10000) return layer
  const normalized = points.map(([px, py]) => [
    (px - left) / width,
    (py - top) / height,
  ]) as SoundCurve['points']
  const compact = { ...curve, points: normalized }
  if (!soundCurveSchema.safeParse(compact).success) return layer
  return { ...layer, x, y, width, height, soundCurve: compact }
}

export { soundCurveSchema, type SoundCurve } from '@/shared/schema/layer-effects'
