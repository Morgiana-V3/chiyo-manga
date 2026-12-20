/** 统一站位角色的识别色、朝向角和注视目标计算。 */
import type { BlockingActor } from '@/shared/schema/blocking'

const subjectColors = ['#e9a6bd', '#91bcea', '#8ac6a9', '#dfbc81', '#b8a2dc', '#e9a890']

/**
 * 根据角色序号循环选取区分站位用的颜色。
 * @example subjectColor(index)
 */
export const subjectColor = (index: number) => {
  return subjectColors[index % subjectColors.length]
}

/**
 * 将平面位移换算为从正上方顺时针计算的方位角度。
 * @example bearing(1, 0)
 */
export const bearing = (dx: number, dy: number) => {
  return (Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360
}

/**
 * 查找与当前人物位置不同的注视目标，不存在时返回 undefined。
 * @example facingTarget(actor, actors)
 */
export const facingTarget = (actor: BlockingActor, actors: BlockingActor[]) => {
  return actors.find(
    (entry) => entry.slot === actor.face && (entry.x !== actor.x || entry.y !== actor.y),
  )
}

/**
 * 优先根据注视目标计算人物朝向，未指定目标时沿用自身方向。
 * @example actorHeading(actor, actors)
 */
export const actorHeading = (actor: BlockingActor, actors: BlockingActor[]) => {
  const target = facingTarget(actor, actors)
  if (target) {
    return bearing(target.x - actor.x, target.y - actor.y)
  }
  return actor.heading
}
