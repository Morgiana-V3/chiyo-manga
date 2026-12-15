import { z } from 'zod'
import type { Layer } from './model'
export type SoundPoint = [number, number]
const unit = z.number().min(0).max(1)
const pt = z.tuple([unit, unit])
export const soundCurveSchema = z.object({
  points: z
    .tuple([pt, pt, pt])
    .refine(
      ([start, , end]) => Math.hypot(end[0] - start[0], end[1] - start[1]) > 0.015,
      '拟声字的起止点太近',
    ),
  endSize: z.number().min(0.25).max(2.5),
  endOpacity: z.number().min(0.1).max(1),
  outline: z.number().min(0).max(16),
  border: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  tangent: z.boolean(),
  face: z.enum(['hei', 'song']),
  // Optional so older books still use an untransformed font, including their original halo.
  stretchX: z.number().min(0.35).max(3).optional(),
  stretchY: z.number().min(0.35).max(3).optional(),
  skew: z.number().min(-40).max(40).optional(),
  // Amount added across a stroke, relative to the em. Negative values erode
  // the ink inside a glyph, including when the outside halo is disabled.
  ink: z.number().min(-0.025).max(0.1).optional(),
  autoSpace: z.boolean().optional(),
  // Preserve the chosen spacing when a user customizes the font or replaces the example text.
  flow: z
    .object({
      rise: z.number().min(-0.5).max(0.5),
      bow: z.number().min(-0.25).max(0.25),
      spacing: z.number().min(0.5).max(2),
    })
    .optional(),
})
export type SoundCurve = z.infer<typeof soundCurveSchema>
export function defaultSoundCurve(preset: 'impact' | 'slant' | 'ambient' = 'impact'): SoundCurve {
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
export function soundUnits(text: string) {
  return Array.from(segmenter.segment(text), (u) => u.segment)
}
export function validSoundText(text: string) {
  return !!text.trim() && !/[\r\n]/.test(text) && soundUnits(text).length <= 96
}
export function soundGlyphs(
  layer: Pick<Layer, 'text' | 'width' | 'height' | 'fontSize'>,
  curve: SoundCurve,
) {
  const points = curve.points.map(([x, y]) => [x * layer.width, y * layer.height])
  const [a, b, c] = points
  function at(t: number): SoundPoint {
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
  for (let i = 1; i < units.length; i++)
    weights.push(weights[i - 1] + (sizes[i - 1] + sizes[i]) / 2)
  let index = 1
  return units.map((char, i) => {
    const fraction = units.length === 1 ? 0.5 : weights[i] / weights[weights.length - 1]
    const distance = lengths[96] * fraction
    while (index < 96 && lengths[index] < distance) index++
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

// The editor, print renderer and print checks must use the same local transform.
// Apply the shear to each scaled letter, then turn it along its path.
export function soundMatrix(g: Glyph, curve: SoundCurve) {
  const radians = Math.PI / 180
  const u = curve.stretchX ?? 1
  const v = curve.stretchY ?? 1
  const slant = Math.tan((curve.skew ?? 0) * radians)
  const c = Math.cos(g.angle * radians)
  const s = Math.sin(g.angle * radians)
  return [c * u, s * u, (c * slant - s) * v, (s * slant + c) * v, g.x, g.y] as const
}

export function soundCorners(g: Glyph, curve: SoundCurve): SoundPoint[] {
  const [a, b, c, d, x, y] = soundMatrix(g, curve)
  // A thinner glyph never needs extra space. Keep the unmodified em as a
  // conservative bound instead of shrinking the print checks past its corners.
  const half = (g.size * (1 + Math.max(0, curve.ink ?? 0))) / 2 + curve.outline
  return [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ].map(([dx, dy]): SoundPoint => [x + a * dx + c * dy, y + b * dx + d * dy])
}

// Keep a new sound's selection box near its letters after positioning them in a full panel.
export function fitSoundBounds(layer: Layer): Layer {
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
