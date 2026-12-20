/** 校验平面站位、遮挡物与固定镜头的快照，保留角色槽位的引用关系。 */

import { z } from 'zod'

import { stagePlacementSchema, type StageSource } from '@/shared/stage/stage-model'

import { lensSchema } from './camera'

export const maxObstacles = 26
export const minSide = 0.02
export const obstacleTypes = {
  crate: { name: '矮箱', english: 'crate', heightCm: 50 },
  table: { name: '桌子', english: 'table', heightCm: 75 },
  counter: { name: '柜台', english: 'counter', heightCm: 105 },
  wall: { name: '墙', english: 'wall', heightCm: 230 },
} as const
// 平面图中的宽和高描述占地范围。离地高度独立设置，同一矩形可以表示箱子或墙。
const extent = z.number().min(minSide).max(1)
export const obstacleSchema = z
  .object({
    /** 站位图内的遮挡物编号，从 1 开始。 */
    id: z.number().int().min(1).max(maxObstacles),
    /** 站位图中显示的物体名称。 */
    name: z.string().trim().min(1).max(40),
    /** 箱、桌、柜台或墙等遮挡物类型。 */
    kind: z.enum(['crate', 'table', 'counter', 'wall']),
    /** 占地矩形左上角的归一化横坐标。 */
    x: z.number().min(0).max(1),
    /** 占地矩形左上角的归一化纵坐标。 */
    y: z.number().min(0).max(1),
    /** 占地宽度相对站位图宽度的比例。 */
    width: extent,
    /** 占地纵深相对站位图高度的比例。 */
    height: extent,
    /** 物体离地的实际高度，单位为厘米。 */
    heightCm: z.number().int().min(1).max(400),
  })
  .refine(
    (o) => o.x + o.width <= 1 + Number.EPSILON && o.y + o.height <= 1 + Number.EPSILON,
    '阻挡物超出站位图',
  )
export const obstaclesSchema = z
  .array(obstacleSchema)
  .max(maxObstacles)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, '阻挡物编号重复')
export type BlockingObstacle = z.infer<typeof obstacleSchema>
export const maxActors = 22
const slot = z.number().int().min(1).max(maxActors)
const unit = z.number().min(0).max(1)
export const actorSchema = z.object({
  /** 站位图内唯一的角色编号，从 1 开始。 */
  slot,
  /** 在站位图和镜头中显示的角色名。 */
  name: z.string().trim().min(1).max(40),
  /** 角色外观提示。 */
  appearance: z.string().trim().max(300).optional(),
  /** 站位图中的归一化横坐标。 */
  x: unit,
  /** 站位图中的归一化纵坐标。 */
  y: unit,
  /** 角色自身朝向，单位为度，范围为 0 到 359。 */
  heading: z.number().int().min(0).max(359),
  /** 角色要面向的另一角色编号，省略时使用自身朝向。 */
  face: slot.optional(),
})
export const blockingLayoutSchema = z
  .object({
    /** 机位位于站位图的哪一侧。 */
    camera: z.enum(['bottom', 'left', 'top', 'right']),
    /** 场景内的角色与站位，至少一人。 */
    actors: z.array(actorSchema).min(1).max(maxActors),
    /** 放置在站位图上的遮挡物。 */
    obstacles: obstaclesSchema.optional(),
    /** 关联的三维布景及其空间变换。 */
    stage: stagePlacementSchema.optional(),
  })
  .refine(({ actors }) => {
    const slots = new Set(actors.map((actor) => actor.slot))
    return (
      slots.size === actors.length &&
      actors.every((actor) => !actor.face || (actor.face !== actor.slot && slots.has(actor.face)))
    )
  }, '角色编号重复或朝向目标无效')
// 只有已解析的镜头或生成快照才包含镜头参数。平面站位始终持有原始世界坐标。
const sceneSchema = blockingLayoutSchema.safeExtend({
  /** 解析站位或存为快照时附带的镜头参数。 */
  lens: lensSchema.optional(),
})
// 参考图只属于一条生图连线，避免影响复用同一机位的其他画面。
const sceneGuide = z
  .strictObject({
    /** 使用场景参考重绘的强度，范围为 0.01 到 0.99。 */
    strength: z.number().min(0.01).max(0.99),
    /** 叠加到场景参考中的噪声比例。 */
    noise: z.number().min(0).max(0.99).optional(),
    // 未指定处理方式时保留现有镜头及其替身人物。
    /** 参考图的线稿或明暗处理，省略时保留原镜头效果。 */
    treatment: z.enum(['line', 'tone']).optional(),
  })
  .optional()
export const blockingLinkSchema = z.union([
  z.strictObject({
    /** 需要随之更新的站位图或镜头节点。 */
    sourceCardId: z.string().uuid(),
    /** 只对当前连线生效的生图参考设置。 */
    sceneGuide,
  }),
  z.strictObject({
    /** 固定的场景快照，不随后续站位调整而变化。 */
    snapshot: sceneSchema,
    /** 只对当前连线生效的生图参考设置。 */
    sceneGuide,
  }),
])
export type BlockingLayout = z.infer<typeof sceneSchema> & StageSource
export type BlockingLink = z.infer<typeof blockingLinkSchema>
export type BlockingActor = z.infer<typeof actorSchema>
export type CameraEdge = BlockingLayout['camera']
