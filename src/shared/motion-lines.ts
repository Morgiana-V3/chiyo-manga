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
