import { z } from 'zod'

// Screen Y is normalized from the top of an uncropped, level view. Calibrate to a
// single floor. Kneeling, stairs and tilted cameras should keep regular anchors.
export const groundPlaneSchema = z.object({
  horizon: z.number().min(0).max(0.85),
  eyeCm: z.number().int().min(40).max(400),
})
export const footingSchema = z.object({
  footY: z.number().min(0).max(1),
  heightCm: z.number().int().min(30).max(260),
})
export type GroundPlane = z.infer<typeof groundPlaneSchema>
export type Footing = z.infer<typeof footingSchema>
export const defaultPlane: GroundPlane = { horizon: 0.34, eyeCm: 145 }
export const defaultFeet: Footing = { footY: 0.88, heightCm: 165 }
export function groundFoot(plane: GroundPlane, y: number) {
  return Math.min(1, Math.max(plane.horizon + 0.02, y))
}

// Ground distance and projected height have the same inverse-depth factor.
// Never clamp the height: off-frame heads must remain visible to the inspector.
export function standingProjection(plane: GroundPlane, feet: Footing) {
  const bottom = groundFoot(plane, feet.footY)
  const height = ((bottom - plane.horizon) * feet.heightCm) / plane.eyeCm
  const top = bottom - height
  const middle = bottom - height / 2
  const center = Math.max(0, Math.round(1e4 * middle) / 1e4)
  return { top, height, bottom, middle, center }
}
type Placed = { center?: [number, number]; footing?: Footing }
export function standAt<T extends Placed>(actor: T, plane: GroundPlane, x: number, feet: Footing) {
  const { bottom, center } = standingProjection(plane, feet)
  return { ...actor, footing: { ...feet, footY: bottom }, center: [x, center] as [number, number] }
}
export function releaseFeet<T extends Placed>(actor: T) {
  const next = { ...actor }
  delete next.footing
  return next
}
export function standingInstruction(plane?: GroundPlane, feet?: Footing, occluded = false) {
  if (!plane || !feet) return ''
  // Keep calibrated scale without asking for a full figure or visible feet behind a prop.
  if (occluded) return feet.heightCm + ' cm tall'
  const { top, height } = standingProjection(plane, feet)
  return [
    'standing on level ground',
    feet.heightCm + ' cm tall',
    top < 0
      ? 'tightly cropped in the foreground'
      : 'full figure occupying about ' + Math.round(height * 100) + '% of frame height',
    'feet at ' + Math.round(groundFoot(plane, feet.footY) * 100) + '% from the top',
  ].join(', ')
}
export function stagedSubjects<T extends Placed & { action?: string; occluded?: boolean }>(
  subjects: T[],
  plane?: GroundPlane,
) {
  return subjects.map((actor) =>
    actor.footing && actor.center && plane
      ? {
          ...standAt(actor, plane, actor.center[0], actor.footing),
          action: [actor.action, standingInstruction(plane, actor.footing, actor.occluded)]
            .filter(Boolean)
            .join(', '),
        }
      : actor,
  )
}

// Fit an extracted figure at its ink bounds, not the white margins of the source.
type Frame = { x: number; y: number; width: number; height: number }
export function standingLayer(
  frame: Frame,
  source: { width: number; height: number },
  ink: Frame,
  x: number,
  feet: Footing,
  plane: GroundPlane,
) {
  if (
    !(ink.width > 0 && ink.height > 0 && frame.width > 0 && frame.height > 0) ||
    !(
      ink.x >= 0 &&
      ink.y >= 0 &&
      ink.x + ink.width <= source.width &&
      ink.y + ink.height <= source.height
    )
  )
    throw new Error('角色范围超出原图')
  const { bottom, height } = standingProjection(plane, feet)
  const scale = (frame.height * height) / ink.height
  return {
    x: frame.x + frame.width * x - (ink.x + ink.width / 2) * scale,
    y: frame.y + frame.height * bottom - (ink.y + ink.height) * scale,
    width: source.width * scale,
    height: source.height * scale,
  }
}
