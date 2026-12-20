/** 校验站位和镜头调整参数，将助手的操作转换为可复现的场景变更。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { boardCoordinate } from '@/shared/board/element'
import { stagePlacementSchema } from '@/shared/stage/stage-model'
import {
  actorHeading,
  actorSchema,
  blockingLayoutSchema,
  initialBlocking,
  maxActors,
  type BlockingLayout,
} from '@/shared/blocking/scene-blocking'
import { maxObstacles, obstacleSchema, obstacleTypes } from '@/shared/blocking/scene-obstacles'
import {
  cameraSetupSchema,
  lensSchema,
  shoulderShot,
  toggleFixedLens,
  wrapYaw,
  type CameraScene,
  type Lens,
} from '@/shared/camera/camera-stage'

const actor = actorSchema.shape
const obstacle = obstacleSchema.shape
const actorInput = z.strictObject({
  ...actor,
  name: actor.name.optional(),
  heading: actor.heading
    .optional()
    .describe('俯视图正上方为 0，顺时针，90 向右、180 向下。单独设置会解除面向目标。'),
  face: actor.slot.nullable().optional().describe('持续面向另一人物的 slot，null 解除跟随。'),
})
const obstacleInput = z.strictObject({
  ...obstacle,
  name: obstacle.name.optional(),
  heightCm: obstacle.heightCm
    .optional()
    .describe('离地高度，默认按种类。width、height 为俯视图占地尺寸。'),
})
const camera = blockingLayoutSchema.shape.camera
  .optional()
  .describe('站位图基础机位所在边，默认 bottom，从下向上看。')
const placement = {
  title: z.string().trim().min(1).max(200).optional(),
  x: boardCoordinate.optional().describe('卡片在画布上的横坐标，留空自动排版。'),
  y: boardCoordinate.optional().describe('卡片在画布上的纵坐标。人物和阻挡物另用 0–1 坐标。'),
}
const edits = {
  stage: stagePlacementSchema
    .nullable()
    .optional()
    .describe('引用工程场景，单位米。null 解除当前站位的场景。'),
  camera,
  actors: z
    .array(actorInput.partial().required({ slot: true }))
    .min(1)
    .max(maxActors)
    .optional()
    .describe('按 slot 局部更新。新增人物需 x、y，其他人不变。'),
  obstacles: z
    .array(obstacleInput.partial().required({ id: true }))
    .min(1)
    .max(maxObstacles)
    .optional()
    .describe('按 id 局部更新。新增需 kind、x、y、width、height。'),
  removeActors: z.array(actor.slot).min(1).max(maxActors).optional(),
  removeObstacles: z.array(obstacle.id).min(1).max(maxObstacles).optional(),
}
export const shotOptions = {
  preset: z
    .enum(['level', 'high', 'low', 'overhead', 'opposite', 'shoulder', 'reverse'])
    .optional()
    .describe('平视、俯拍、仰拍、顶拍、环绕 180°、双人过肩、同侧反打。先应用预设再覆盖 lens。'),
  lens: lensSchema
    .partial()
    .extend({
      fixed: lensSchema.shape.fixed
        .nullable()
        .describe('以米锁定绝对机位 x、y 高度、z。此时 yaw 为绝对角度。设为 null 恢复自动取景。'),
      focus: actor.slot.nullable().optional().describe('对焦人物 slot，null 恢复全体。'),
      pitch: lensSchema.shape.pitch.optional().describe('正数俯拍，0 平视，负数仰拍，90 顶拍。'),
      yaw: lensSchema.shape.yaw
        .optional()
        .describe('自动取景时相对基础机位环绕。锁定机位时为绝对转向，0° 朝 −Z，90° 朝 +X。'),
    })
    .strict()
    .optional(),
}
export const comparison = {
  pair: z
    .array(actor.slot)
    .length(2)
    .optional()
    .describe('轴线两端的人物编号，例如 [1,2]。多人时建议指定。'),
}

/**
 * 根据标识校验规则构造场景编辑参数的校验结构。
 * @example sceneInputs(key)
 */
export const sceneInputs = (key: z.ZodType<string>) => {
  const setup = cameraSetupSchema.optional().describe('独立试拍的布局。不能和站位图来源同时设置。')
  return {
    'blocking.create': z.strictObject({
      stage: stagePlacementSchema.optional(),
      ...placement,
      camera,
      actors: z
        .array(actorInput)
        .min(1)
        .max(maxActors)
        .optional()
        .describe('左上为 (0,0)，向右、向下到 (1,1)，slot 为跨格稳定编号。省略使用默认双人。'),
      obstacles: z
        .array(obstacleInput)
        .max(maxObstacles)
        .optional()
        .describe('矩形左上角和宽高均为 0–1。1 对应 A，2 对应 B。'),
    }),
    'blocking.update': z.strictObject({ id: key, ...edits }),
    'blocking.continue': z.strictObject({ sourceCardId: key, ...placement, ...edits }),
    'camera.create': z.strictObject({
      ...placement,
      sourceCardId: key.optional(),
      setup,
      ...shotOptions,
    }),
    'camera.adjust': z.strictObject({
      id: key,
      sourceCardId: key
        .nullable()
        .optional()
        .describe('切换站位图来源。null 解除连线，切回独立布局。'),
      setup,
      ...shotOptions,
    }),
  }
}

type Inputs = ReturnType<typeof sceneInputs>
type PlanInput = z.infer<
  Inputs['blocking.create'] | Inputs['blocking.update'] | Inputs['blocking.continue']
>
type ShotOptions = z.infer<Inputs['camera.adjust']>

const checkKeys = ({
  label,
  keys,
  removed,
  existing,
}: {
  label: string
  keys: number[]
  removed: number[]
  existing: number[]
}) => {
  const all = [...keys, ...removed]
  if (new Set(all).size !== all.length) {
    throw new UserIssue(label + '编号重复或同时要求修改和删除')
  }
  for (const key of removed) {
    if (!existing.includes(key)) {
      throw new UserIssue('要删除的' + label + '不存在，编号 ' + key)
    }
  }
}

// 卡片内的坐标独立于画布位置。即使删除前面的项目，原有人物槽位和道具编号仍需保持有效。
/**
 * 根据场景编辑指令更新场景布局，保留未指定的基础设置。
 * @example sceneService.editLayout(input, base)
 */
const editLayout = (input: PlanInput, base?: BlockingLayout): BlockingLayout => {
  const removed = 'removeActors' in input ? (input.removeActors ?? []) : []
  const deleted = 'removeObstacles' in input ? (input.removeObstacles ?? []) : []
  const original = base?.actors ?? (input.actors ? [] : initialBlocking().actors)
  const props = base?.obstacles ?? []
  checkKeys({
    label: '人物',
    keys: input.actors?.map((a) => a.slot) ?? [],
    removed,
    existing: original.map((a) => a.slot),
  })
  checkKeys({
    label: '阻挡物',
    keys: input.obstacles?.map((o) => o.id) ?? [],
    removed: deleted,
    existing: props.map((o) => o.id),
  })
  const actors = new Map(original.filter((a) => !removed.includes(a.slot)).map((a) => [a.slot, a]))
  for (const entry of actors.values()) {
    if (entry.face && removed.includes(entry.face)) {
      actors.set(entry.slot, { ...entry, heading: actorHeading(entry, original), face: undefined })
    }
  }
  for (const patch of input.actors ?? []) {
    const before = actors.get(patch.slot)
    const value = actorInput.parse({ ...before, ...patch })
    const isRelease =
      patch.face === null || (patch.heading !== undefined && patch.face === undefined)
    const heading =
      patch.heading ??
      (before && isRelease ? actorHeading(before, original) : (value.heading ?? 180))
    actors.set(patch.slot, {
      ...value,
      name: value.name ?? '角色 ' + patch.slot,
      heading,
      face: isRelease ? undefined : (value.face ?? undefined),
    })
  }
  const obstacles = new Map(props.filter((o) => !deleted.includes(o.id)).map((o) => [o.id, o]))
  for (const patch of input.obstacles ?? []) {
    const before = obstacles.get(patch.id)
    const value = obstacleInput.parse({ ...before, ...patch })
    const defaults = obstacleTypes[value.kind]
    const changed = before && before.kind !== value.kind
    const name =
      changed && before.name === obstacleTypes[before.kind].name ? defaults.name : value.name
    obstacles.set(value.id, {
      ...value,
      name: patch.name ?? name ?? defaults.name,
      heightCm:
        patch.heightCm ?? (changed ? defaults.heightCm : (value.heightCm ?? defaults.heightCm)),
    })
  }
  if (!actors.size) {
    throw new UserIssue('站位图至少需要一名人物')
  }
  return blockingLayoutSchema.parse({
    camera: input.camera ?? base?.camera ?? 'bottom',
    stage: input.stage === null ? undefined : (input.stage ?? base?.stage),
    actors: [...actors.values()],
    obstacles: obstacles.size ? [...obstacles.values()] : undefined,
  })
}

/**
 * 按镜头预设调整取景，过肩和反打镜头会检查双人站位。
 * @example sceneService.adjustLens(scene, options)
 */
const adjustLens = (scene: CameraScene, options: Pick<ShotOptions, 'preset' | 'lens'>): Lens => {
  const { preset, lens } = options
  let base = scene.lens
  if (preset === 'shoulder' || preset === 'reverse') {
    const shot = shoulderShot({ scene, isReversed: preset === 'reverse' })
    if (!shot) {
      throw new UserIssue('过肩和反打需要恰好两人，且两人间距至少 0.4 米')
    }
    base = shot
  } else if (preset === 'opposite') {
    base = { ...base, yaw: wrapYaw(base.yaw + 180) }
  } else if (preset) {
    base = { ...base, pitch: { level: 0, high: 35, low: -12, overhead: 90 }[preset] }
  }
  if (lens?.fixed === null && base.fixed) {
    base = toggleFixedLens({ ...scene, lens: base })
  }
  const focus = lens?.focus === undefined ? base.focus : (lens.focus ?? undefined)
  const hasEntry = scene.actors.some((a) => a.slot === focus)
  if (lens?.focus && !hasEntry) {
    throw new UserIssue('镜头中没有指定对焦人物 ' + lens.focus + ' 号')
  }
  return lensSchema.parse({
    ...base,
    ...lens,
    fixed: lens?.fixed ?? base.fixed,
    focus: hasEntry ? focus : undefined,
  })
}

/**
 * 根据结构化指令调整场地布局和镜头参数。
 * @example sceneService.adjustLens(scene, options)
 */
const sceneService = { editLayout, adjustLens }

export { sceneService }
