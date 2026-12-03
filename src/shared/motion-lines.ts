import type { Layer } from './model'
import { z } from 'zod'
const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
export const motionSchema = z
  .object({
    mode: z.enum(['tap', 'slide']),
    contact: point,
    end: point,
    count: z.number().int().min(2).max(16),
    spread: z.number().min(0.1).max(1.5),
    gap: z.number().min(0).max(0.75),
  })
  .refine(
    (s) => Math.hypot(s.end[0] - s.contact[0], s.end[1] - s.contact[1]) >= 0.005,
    '请拉开落点与线尾',
  )
export type MotionLines = z.infer<typeof motionSchema>
export function defaultMotion(): MotionLines {
  return { mode: 'tap', contact: [0.5, 0.55], end: [0.38, 0.33], count: 4, spread: 0.85, gap: 0.22 }
}
// Distances and angles are calculated after conversion to page pixels so a wide panel retains the correct fan angle.
export function motionPath(s: MotionLines, width: number, height: number, weight: number): string {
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

// Fixed samples keep redraws, layer previews and print output identical.
function sample(index: number) {
  const value = Math.sin((index + 1) * 127.1) * 43758.5453
  return value - Math.floor(value)
}

export function lineSettings(layer: Layer) {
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

// Intersect an infinite parallel line with each slab of the layer rectangle.
function lineInterval(origin: number, direction: number, extent: number) {
  if (Math.abs(direction) < 1e-10) {
    return origin >= 0 && origin <= extent ? [-Infinity, Infinity] : [Infinity, -Infinity]
  }
  const first = -origin / direction
  const last = (extent - origin) / direction
  return [Math.min(first, last), Math.max(first, last)]
}

export function effectLinePath(layer: Layer): string {
  if (layer.strokeWidth <= 0 || !['speed', 'focus'].includes(layer.effect)) {
    return ''
  }
  const settings = lineSettings(layer)
  const focus = layer.effect === 'focus'
  const paths = []
  for (let index = 0; index < settings.density; index++) {
    const jitter = (sample(index * 3) - 0.5) * settings.variance
    const fraction = (index + 0.5 + jitter * 0.8) / settings.density
    const angle = focus ? fraction * 2 * Math.PI : (settings.angle * Math.PI) / 180
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const span = Math.abs(dy) * layer.width + Math.abs(dx) * layer.height
    const offset = (fraction - 0.5) * span
    const x = focus ? settings.centerX * layer.width : layer.width / 2 - dy * offset
    const y = focus ? settings.centerY * layer.height : layer.height / 2 + dx * offset
    const horizontal = lineInterval(x, dx, layer.width)
    const vertical = lineInterval(y, dy, layer.height)
    const far = Math.min(horizontal[1], vertical[1])
    const inside = focus
      ? settings.innerRadius / Math.hypot(dx / layer.width, dy / layer.height)
      : Math.max(horizontal[0], vertical[0])
    const near = inside + (far - inside) * settings.variance * sample(index * 3 + 1) * 0.32
    if (far <= near) {
      continue
    }
    const half = (layer.strokeWidth * (1 + jitter)) / 2
    const tip = half * (1 - settings.taper)
    const shoulder = (far - near) * settings.taper * (focus ? 0.8 : 0.22)
    const point = (along: number, across: number) =>
      (x + along * dx - across * dy).toFixed(3) + ' ' + (y + along * dy + across * dx).toFixed(3)
    const endWidth = focus ? half : tip
    const outerShoulder = focus ? far : far - shoulder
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

export function toneTile(layer: Layer) {
  const spacing = layer.toneSpacing ?? 10
  const radius =
    layer.toneDensity == null
      ? (layer.toneRadius ?? 2)
      : spacing * Math.sqrt(layer.toneDensity / Math.PI)
  const center = layer.toneDensity == null ? spacing * 0.3 : spacing / 2
  const density = Math.min(1, Math.PI * (radius / spacing) ** 2)
  const sand = layer.pattern === 'sand'
  const size = spacing * (sand ? 4 : 1)
  const grains = sand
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

export function toneGradient(layer: Layer) {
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
