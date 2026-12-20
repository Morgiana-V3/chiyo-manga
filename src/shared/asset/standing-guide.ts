/** 依据地面透视、人物身高和脚点计算站姿投影，生成取景约束及放置位置。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'

// 屏幕纵坐标从未裁切的水平画面顶端归一化，仅标定同一地面。跪姿、楼梯和倾斜机位仍用普通锚点。
export const groundPlaneSchema = z.object({
  /** 地平线距画幅顶部的高度比例。 */
  horizon: z.number().min(0).max(0.85),
  /** 相机视点离地高度，单位为厘米。 */
  eyeCm: z.number().int().min(40).max(400),
})
export const footingSchema = z.object({
  /** 人物脚点距画面顶部的高度比例。 */
  footY: z.number().min(0).max(1),
  /** 人物实际身高，单位为厘米。 */
  heightCm: z.number().int().min(30).max(260),
})
export type GroundPlane = z.infer<typeof groundPlaneSchema>
export type Footing = z.infer<typeof footingSchema>
export const defaultPlane: GroundPlane = { horizon: 0.34, eyeCm: 145 }
export const defaultFeet: Footing = { footY: 0.88, heightCm: 165 }

/**
 * 限制脚底纵坐标，使人物落在地平线下方的有效区域。
 * @example groundFoot(plane, y)
 */
export const groundFoot = (plane: GroundPlane, y: number) => {
  return Math.min(1, Math.max(plane.horizon + 0.02, y))
}

// 地面距离和投影身高共用相同的深度倒数系数。保留超框高度，让检查器能发现头部出框。
/**
 * 根据场景透视平面和落脚位置计算人物高度和中心。
 * @example standingProjection(plane, feet)
 */
export const standingProjection = (plane: GroundPlane, feet: Footing) => {
  const bottom = groundFoot(plane, feet.footY)
  const height = ((bottom - plane.horizon) * feet.heightCm) / plane.eyeCm
  const top = bottom - height
  const middle = bottom - height / 2
  const center = Math.max(0, Math.round(1e4 * middle) / 1e4)
  return { top, height, bottom, middle, center }
}
type Placed = { center?: [number, number]; footing?: Footing }

/**
 * 按指定地面落点调整角色在透视场景中的位置。
 * @example standAt({ actor, plane, x, feet })
 */
export const standAt = <T extends Placed>({
  actor,
  plane,
  x,
  feet,
}: {
  actor: T
  plane: GroundPlane
  x: number
  feet: Footing
}) => {
  const { bottom, center } = standingProjection(plane, feet)
  return { ...actor, footing: { ...feet, footY: bottom }, center: [x, center] as [number, number] }
}

const standingInstruction = ({
  plane,
  feet,
  isOccluded = false,
}: { plane?: GroundPlane; feet?: Footing; isOccluded?: boolean } = {}) => {
  if (!plane || !feet) return ''
  // 保留标定比例，人物被道具遮挡时避免要求画出全身或双脚。
  if (isOccluded) return feet.heightCm + ' cm tall'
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

/**
 * 根据共同透视平面计算多位角色的画面站位。
 * @example stagedSubjects(subjects, plane)
 */
export const stagedSubjects = <T extends Placed & { action?: string; occluded?: boolean }>(
  subjects: T[],
  plane?: GroundPlane,
) => {
  return subjects.map((actor) =>
    actor.footing && actor.center && plane
      ? {
          ...standAt({ actor, plane, x: actor.center[0], feet: actor.footing }),
          action: [
            actor.action,
            standingInstruction({ plane, feet: actor.footing, isOccluded: actor.occluded }),
          ]
            .filter(Boolean)
            .join(', '),
        }
      : actor,
  )
}

// 提取后的立绘按实际墨迹范围适配，忽略源图白边。
type Frame = { x: number; y: number; width: number; height: number }

/**
 * 在目标画格内按脚底落点和透视关系生成站立人物图层。
 * @example standingLayer({ frame, source, ink, x, feet, plane })
 */
export const standingLayer = ({
  frame,
  source,
  ink,
  x,
  feet,
  plane,
}: {
  frame: Frame
  source: { width: number; height: number }
  ink: Frame
  x: number
  feet: Footing
  plane: GroundPlane
}) => {
  if (
    !(ink.width > 0 && ink.height > 0 && frame.width > 0 && frame.height > 0) ||
    !(
      ink.x >= 0 &&
      ink.y >= 0 &&
      ink.x + ink.width <= source.width &&
      ink.y + ink.height <= source.height
    )
  ) {
    throw new UserIssue('角色范围超出原图')
  }
  const { bottom, height } = standingProjection(plane, feet)
  const scale = (frame.height * height) / ink.height
  return {
    x: frame.x + frame.width * x - (ink.x + ink.width / 2) * scale,
    y: frame.y + frame.height * bottom - (ink.y + ink.height) * scale,
    width: source.width * scale,
    height: source.height * scale,
  }
}
