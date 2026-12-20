/** 根据运动方向和效果参数生成速度线、集中线等漫画特效路径。 */
import type { MotionLines } from '@/shared/schema/layer-effects'
import type { Layer } from '@/shared/schema/project'

/**
 * 生成新建动感线使用的默认参数。
 * @example defaultMotion()
 */
export const defaultMotion = (): MotionLines => {
  return { mode: 'tap', contact: [0.5, 0.55], end: [0.38, 0.33], count: 4, spread: 0.85, gap: 0.22 }
}
// 先换算到纸面像素再计算距离和角度，避免宽画格内的扇形张角失真。
/**
 * 根据尺寸、线条粗细与动感线设置生成绘制路径。
 * @example motionPath({ settings, width, height, weight })
 */
export const motionPath = ({
  settings: s,
  width,
  height,
  weight,
}: {
  settings: MotionLines
  width: number
  height: number
  weight: number
}): string => {
  const x = s.contact[0] * width
  const y = s.contact[1] * height
  const dx = s.end[0] * width - x
  const dy = s.end[1] * height - y
  const length = Math.hypot(dx, dy)
  if (!length || weight <= 0) return ''
  const angle = Math.atan2(dy, dx)
  return Array.from({ length: s.count }, (_, i) => {
    const position = i / (s.count - 1) - 0.5
    const direction = angle + (s.mode === 'tap' ? position * s.spread * 1.65 : 0)
    const side = s.mode === 'slide' ? position * length * s.spread : 0
    const ax = Math.cos(direction)
    const ay = Math.sin(direction)
    const ox = x - ay * side
    const oy = y + ax * side
    const near = length * (s.gap + (s.mode === 'slide' ? 0.06 * (i % 3) : 0))
    const far = Math.max(
      near + 0.06 * length,
      length * (1 - 0.16 * (i % 2) - 0.12 * Math.abs(position)),
    )
    const mid = near + (far - near) * 0.62
    const p = (along: number, across: number) =>
      [ox + ax * along - ay * across, oy + ay * along + ax * across].join(' ')
    return `M ${p(near, 0)} L ${p(mid, weight * 0.5)} L ${p(far, 0)} L ${p(mid, -weight * 0.5)} Z`
  }).join(' ')
}

// 固定采样位置使重绘、图层预览和印刷效果一致。
const sample = (index: number) => {
  const value = Math.sin((index + 1) * 127.1) * 43758.5453
  return value - Math.floor(value)
}

/**
 * 取得效果线图层实际生效的参数。
 * @example lineSettings(layer)
 */
export const lineSettings = (layer: Layer) => {
  return {
    angle: layer.angle ?? 0,
    density: layer.density ?? (layer.effect === 'focus' ? 50 : 25),
    variance: layer.variance ?? 0.35,
    taper: layer.taper ?? 1,
    centerX: layer.centerX ?? layer.focusCenter?.[0] ?? 0.5,
    centerY: layer.centerY ?? layer.focusCenter?.[1] ?? 0.5,
    innerRadius: layer.innerRadius ?? layer.focusRadius ?? 0.22,
  }
}

// 沿矩形每个坐标区间裁切无限延长的平行线。
const lineInterval = (origin: number, direction: number, extent: number) => {
  if (Math.abs(direction) < 1e-10) {
    return origin >= 0 && origin <= extent ? [-Infinity, Infinity] : [Infinity, -Infinity]
  }
  const first = -origin / direction
  const last = (extent - origin) / direction
  return [Math.min(first, last), Math.max(first, last)]
}

/**
 * 为效果线图层生成可绘制的路径。
 * @example effectLinePath(layer)
 */
export const effectLinePath = (layer: Layer): string => {
  if (layer.strokeWidth <= 0 || !['speed', 'focus'].includes(layer.effect)) {
    return ''
  }
  const settings = lineSettings(layer)
  const isFocus = layer.effect === 'focus'
  const paths = []
  for (let index = 0; index < settings.density; index++) {
    const jitter = (sample(index * 3) - 0.5) * settings.variance
    const fraction = (index + 0.5 + jitter * 0.8) / settings.density
    const angle = isFocus ? fraction * 2 * Math.PI : (settings.angle * Math.PI) / 180
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const span = Math.abs(dy) * layer.width + Math.abs(dx) * layer.height
    const offset = (fraction - 0.5) * span
    const x = isFocus ? settings.centerX * layer.width : layer.width / 2 - dy * offset
    const y = isFocus ? settings.centerY * layer.height : layer.height / 2 + dx * offset
    const horizontal = lineInterval(x, dx, layer.width)
    const vertical = lineInterval(y, dy, layer.height)
    const far = Math.min(horizontal[1], vertical[1])
    const inside = isFocus
      ? settings.innerRadius / Math.hypot(dx / layer.width, dy / layer.height)
      : Math.max(horizontal[0], vertical[0])
    const near = inside + (far - inside) * settings.variance * sample(index * 3 + 1) * 0.32
    if (far <= near) {
      continue
    }
    const half = (layer.strokeWidth * (1 + jitter)) / 2
    const tip = half * (1 - settings.taper)
    const shoulder = (far - near) * settings.taper * (isFocus ? 0.8 : 0.22)
    const point = (along: number, across: number) =>
      (x + along * dx - across * dy).toFixed(3) + ' ' + (y + along * dy + across * dx).toFixed(3)
    const endWidth = isFocus ? half : tip
    const outerShoulder = isFocus ? far : far - shoulder
    paths.push(
      'M' +
        [
          point(near, tip),
          point(near + shoulder, half),
          point(outerShoulder, half),
          point(far, endWidth),
          point(far, -endWidth),
          point(outerShoulder, -half),
          point(near + shoulder, -half),
          point(near, -tip),
        ].join('L') +
        'Z',
    )
  }
  return paths.join(' ')
}

/**
 * 根据网点形状、半径和间距计算重复单元。
 * @example toneTile(layer)
 */
export const toneTile = (layer: Layer) => {
  const spacing = layer.toneSpacing ?? 10
  const radius =
    layer.toneDensity == null
      ? (layer.toneRadius ?? 2)
      : spacing * Math.sqrt(layer.toneDensity / Math.PI)
  const center = layer.toneDensity == null ? spacing * 0.3 : spacing / 2
  const density = Math.min(1, Math.PI * (radius / spacing) ** 2)
  const isSand = layer.pattern === 'sand'
  const size = spacing * (isSand ? 4 : 1)
  const grains = isSand
    ? Array.from({ length: 64 }, (_, index) => {
        const cell = spacing / 2
        const r = cell * Math.sqrt(density / Math.PI) * (0.72 + 0.5 * sample(index * 3))
        const travel = Math.max(0, cell / 2 - r)
        return {
          x: ((index % 8) + 0.5) * cell + (sample(index * 3 + 1) * 2 - 1) * travel,
          y: (Math.floor(index / 8) + 0.5) * cell + (sample(index * 3 + 2) * 2 - 1) * travel,
          r,
        }
      })
    : []
  return { size, center, radius, lineWidth: spacing * density, grains }
}

/**
 * 根据网点图层的角度和渐变设置计算渐变方向。
 * @example toneGradient(layer)
 */
export const toneGradient = (layer: Layer) => {
  const angle = ((layer.gradientAngle ?? 0) * Math.PI) / 180
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const half = (Math.abs(dx) * layer.width + Math.abs(dy) * layer.height) / 2
  return {
    x1: layer.width / 2 - dx * half,
    y1: layer.height / 2 - dy * half,
    x2: layer.width / 2 + dx * half,
    y2: layer.height / 2 + dy * half,
    start: layer.gradientStart ?? 1,
    end: layer.gradientEnd ?? 0,
  }
}

export { motionSchema } from '@/shared/schema/layer-effects'
