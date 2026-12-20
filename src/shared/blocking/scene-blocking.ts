/** 管理平面站位中的人物、障碍物和机位，将布局变化同步到关联的镜头参数。 */
import {
  type BlockingLayout,
  type BlockingActor,
  maxActors,
  obstacleTypes,
} from '@/shared/schema/blocking'
import type { NaiV5Recipe, NaiV5Subject } from '@/shared/schema/board'
import { cameraEdges } from '@/shared/schema/camera'
import { cameraComposition } from '@/shared/camera/camera-composition'
import {
  defaultFeet,
  defaultPlane,
  standingProjection,
  standAt,
} from '@/shared/asset/standing-guide'

import { actorHeading, facingTarget } from './scene-orientation'
import {
  cameraPosition,
  floorY,
  footprintContains,
  normalizedPosition,
  obstacleCover,
  obstacleLetter,
  obstruction,
  projectObstacles,
} from './scene-obstacles'

export { bearing, actorHeading } from './scene-orientation'
export { cameraEdges, normalizedPosition }

/**
 * 创建默认的人物站位和相机布局。
 * @example initialBlocking()
 */
export const initialBlocking = (): BlockingLayout => {
  return {
    camera: 'bottom',
    actors: [
      { slot: 1, name: '角色 1', x: 0.28, y: 0.68, heading: 51, face: 2 },
      { slot: 2, name: '角色 2', x: 0.72, y: 0.32, heading: 231, face: 1 },
    ],
  }
}

/**
 * 按角色标识更新指定人物的站位参数。
 * @example changeActor(layout, id, patch)
 */
export const changeActor = (
  layout: BlockingLayout,
  id: number,
  patch: Partial<Omit<BlockingActor, 'slot'>>,
) => {
  return {
    ...layout,
    actors: layout.actors.map((actor) => (actor.slot === id ? { ...actor, ...patch } : actor)),
  }
}

/**
 * 移除指定人物并同步指向该人物的站位关系。
 * @example removeActor(layout, id)
 */
export const removeActor = (layout: BlockingLayout, id: number): BlockingLayout => {
  if (layout.actors.length <= 1) {
    return layout
  }
  const actors = layout.actors
    .filter((actor) => actor.slot !== id)
    .map((actor) => {
      if (actor.face !== id) {
        return actor
      }
      return { ...actor, heading: actorHeading(actor, layout.actors), face: undefined }
    })
  return { ...layout, actors }
}

// 删除其他人物后仍保留角色编号，新增人物优先放在地面上最大的空位。
/**
 * 为新人物分配可用编号和避开现有对象的初始位置。
 * @example newActor(actors, obstacles)
 */
export const newActor = (
  actors: BlockingActor[],
  obstacles: BlockingLayout['obstacles'] = [],
): BlockingActor | undefined => {
  let id = 1
  while (actors.some((actor) => actor.slot === id)) {
    id += 1
  }
  if (id > maxActors) {
    return
  }
  let best = -1
  let point = { x: 0.5, y: 0.5 }
  const grid = [0.5, 0.18, 0.82, 0.34, 0.66]
  if (obstacles.length) {
    grid.push(0.08, 0.92, 0.26, 0.74, 0.42, 0.58)
  }
  for (const x of grid) {
    for (const y of grid) {
      const gap = Math.min(
        ...actors.map((actor) => Math.hypot(x - actor.x, y - actor.y)),
        ...obstacles.map((o) =>
          Math.hypot(
            Math.max(o.x - x, x - o.x - o.width, 0),
            Math.max(o.y - y, y - o.y - o.height, 0),
          ),
        ),
      )
      if (gap <= 0) {
        continue
      }
      if (gap > best) {
        best = gap
        point = { x, y }
      }
    }
  }
  // 全部网格点都有占用时，新人物仍可通过角色名单选中。
  if (best < 0 && obstacles.length) return newActor(actors)
  return { slot: id, name: '角色 ' + id, ...point, heading: 180 }
}

const facing = [
  ['背对镜头', 'back to the viewer'],
  ['朝画面右侧，略背向镜头', 'facing screen right, three-quarter back view'],
  ['面向画面右侧', 'right-facing profile'],
  ['朝画面右侧，略面向镜头', 'facing screen right, three-quarter front view'],
  ['正对镜头', 'facing the viewer'],
  ['朝画面左侧，略面向镜头', 'facing screen left, three-quarter front view'],
  ['面向画面左侧', 'left-facing profile'],
  ['朝画面左侧，略背向镜头', 'facing screen left, three-quarter back view'],
] as const

const band = (value: number) => {
  if (value < 1 / 3) {
    return 0
  }
  return value > 2 / 3 ? 2 : 1
}

/**
 * 计算角色在镜头中的位置、景深和遮挡情况。
 * @example blockingPositions(layout)
 */
export const blockingPositions = (layout: BlockingLayout) => {
  const barriers = projectObstacles(layout)
  return layout.actors.map((actor) => {
    const [screenX, depth] = cameraPosition(layout.camera, actor).map(normalizedPosition)
    const heading = actorHeading(actor, layout.actors)
    const direction = (heading - cameraEdges[layout.camera].angle + 360) % 360
    const [orientation, english] = facing[Math.round(direction / 45) % 8]
    const side = band(screenX)
    const distance = band(depth)
    const horizontal = ['画面左侧', '画面中央', '画面右侧'][side]
    const layer = ['后景', '中景', '前景'][distance]
    const target = facingTarget(actor, layout.actors)
    // 水平且未裁切的镜头可以近似使用人物垂直中心。已经标定脚点时沿用镜头自己的地面和身高。
    const footY = floorY(depth)
    const figure = standingProjection(defaultPlane, { ...defaultFeet, footY })
    const covers = barriers
      .map((o) => obstacleCover({ obstacle: o, screenX, depth, figure }))
      .filter((c) => !!c)
      .sort((a, b) => b.area - a.area)
    const inside = layout.obstacles?.find((item) => footprintContains(item, actor))
    const blocked = obstruction(layout, actor, target)
    const center: [number, number] = [screenX, figure.center]
    const hints = [
      ['on the left of the frame', 'in the center of the frame', 'on the right of the frame'][side],
      ['background', 'midground', 'foreground'][distance],
      english,
    ]
    // 近景对话或过肩镜头中，两人即使重叠三分之一画幅，前后与左右顺序仍然重要。
    if (layout.actors.length === 2) {
      const other = layout.actors[0].slot === actor.slot ? layout.actors[1] : layout.actors[0]
      const [otherX, otherDepth] = cameraPosition(layout.camera, other).map(normalizedPosition)
      if (side === band(otherX) && screenX !== otherX) {
        hints.push(screenX < otherX ? 'left of the other person' : 'right of the other person')
      }
      if (distance === band(otherDepth) && depth !== otherDepth) {
        hints.push(depth > otherDepth ? 'closer to the viewer' : 'farther from the viewer')
      }
      if (target && !blocked) {
        hints.push('facing the other person')
      }
    }
    if (blocked) {
      hints.push('line of sight blocked by the ' + obstacleTypes[blocked.item.kind].english)
    }
    if (covers[0]) {
      hints.push(covers[0].hint)
    }
    const instruction = hints.join(', ')
    return {
      actor,
      covers,
      inside,
      blocked,
      heading,
      direction,
      screenX,
      depth,
      horizontal,
      layer,
      orientation,
      target,
      figure,
      center,
      instruction,
    }
  })
}

/**
 * 将人物位置、朝向和障碍物整理为镜头描述。
 * @example blockingDescription(layout)
 */
export const blockingDescription = (layout: BlockingLayout) => {
  if (layout.lens) return cameraComposition({ ...layout, lens: layout.lens }).description
  const positions = blockingPositions(layout)
  const name = (actor: BlockingActor) => {
    if (layout.actors.some((other) => other.slot !== actor.slot && other.name === actor.name)) {
      return actor.name + '（' + actor.slot + '号）'
    }
    return actor.name
  }
  const rows = positions.map(
    ({ actor, screenX, depth, horizontal, layer, orientation, target, blocked }) => {
      const toward = target ? '，面向' + name(target) : ''
      const appearance = actor.appearance ? '（' + actor.appearance + '）' : ''
      return (
        name(actor) +
        appearance +
        '在' +
        horizontal +
        '的' +
        layer +
        '（横向 ' +
        Math.round(screenX * 100) +
        '%，纵深 ' +
        Math.round(depth * 100) +
        '%），' +
        orientation +
        toward +
        (blocked ? '，两人之间的视线被' + blocked.item.name + '挡住' : '') +
        '。'
      )
    },
  )
  const lines = [
    '以观众视角为准，保持人物身份、左右和前后关系，勿镜像。横向从左到右、纵深从远到近，均为 0–100%。',
    ...rows,
  ]
  const range = (a: number, b: number) => Math.round(a * 100) + '%–' + Math.round(b * 100) + '%'
  for (const { item, left, right, near, far } of projectObstacles(layout)) {
    const repeated = layout.obstacles?.some(
      (other) => other.id !== item.id && other.name === item.name,
    )
    const label = repeated ? item.name + ' ' + obstacleLetter(item.id) : item.name
    const noun =
      label +
      '（高 ' +
      item.heightCm +
      ' 厘米，横向 ' +
      range(left, right) +
      '，纵深 ' +
      range(far, near) +
      '）'
    const overlaps = positions.flatMap(({ actor, covers }) => {
      const match = covers.find((cover) => cover.item.id === item.id)
      return match ? [name(actor) + '的' + match.part] : []
    })
    lines.push(noun + (overlaps.length ? '在镜头中挡住' + overlaps.join('、') : '') + '。')
  }
  if (positions.length === 2) {
    const [a, b] = positions
    if (a.screenX === b.screenX && a.depth === b.depth) {
      return [...lines, '两人的落点重合。'].join('\n')
    }
    const parts = []
    if (a.screenX !== b.screenX) {
      const [left, right] = a.screenX < b.screenX ? [a, b] : [b, a]
      parts.push(name(left.actor) + '在' + name(right.actor) + '左边')
    } else {
      parts.push('两人前后对齐')
    }
    if (a.depth !== b.depth) {
      parts.push(name(a.depth > b.depth ? a.actor : b.actor) + '更靠近镜头')
    } else {
      parts.push('两人在同一景深')
    }
    if (a.target && b.target) {
      parts.push('两人相向')
    }
    lines.push(parts.join('，') + '。')
  } else if (positions.length > 2) {
    const order = (axis: 'screenX' | 'depth') => {
      const groups = new Map<number, string[]>()
      for (const entry of positions) {
        const group = groups.get(entry[axis]) ?? []
        group.push(name(entry.actor))
        groups.set(entry[axis], group)
      }
      return [...groups].sort(([a], [b]) => a - b).map(([, names]) => names.join('与'))
    }
    const columns = order('screenX')
    const tiers = order('depth').reverse()
    lines.push(
      columns.length === 1 ? '所有人前后对齐。' : '从左到右依次为' + columns.join('、') + '。',
    )
    lines.push(
      tiers.length === 1 ? '所有人和镜头等距。' : '从近到远依次为' + tiers.join('、') + '。',
    )
  }
  return lines.join('\n')
}

// 只在预览和生成时解析联动。断开后保留原 V5 提示词、角色中心、负面描述和手调透视。
type BlockingPosition =
  | ReturnType<typeof blockingPositions>[number]
  | ReturnType<typeof cameraComposition>['roles'][number]
type ProjectedSubject = NaiV5Subject & {
  slot: number
  placement?: BlockingPosition
  action?: string
  occluded?: boolean
}

/**
 * 将配方中的角色与站位匹配，空镜返回空数组。
 * @example blockingSubjects(recipe, layout, shot)
 */
export const blockingSubjects = (
  recipe: Pick<NaiV5Recipe, 'subjects' | 'plane'>,
  layout: BlockingLayout,
  shot = layout.lens ? cameraComposition({ ...layout, lens: layout.lens }) : undefined,
) => {
  // 先按稳定的人物编号匹配，再压紧最终的角色描述列表。移除标记时不能把提示词错配给其他人物。
  if (layout.lens?.backgroundOnly) return []
  const subjects = new Map<number, ProjectedSubject>()
  recipe.subjects.forEach((subject, index) =>
    subjects.set(index + 1, { ...subject, slot: index + 1 }),
  )
  if (shot) {
    for (const role of shot.roles) {
      const slot = role.actor.slot
      if (!role.visible) {
        subjects.delete(slot)
        continue
      }
      const source = subjects.get(slot)
      subjects.set(slot, {
        slot,
        prompt: source?.prompt ?? (role.actor.appearance || role.actor.name),
        negative: source?.negative ?? '',
        center: role.center,
        placement: role,
        action: role.instruction,
        occluded: role.occluded,
      })
    }
    return [...subjects.values()].sort((a, b) => a.slot - b.slot)
  }
  for (const placement of blockingPositions(layout)) {
    const { actor, center, instruction, depth } = placement
    const subject = subjects.get(actor.slot) ?? {
      slot: actor.slot,
      prompt: actor.appearance || actor.name,
      negative: '',
    }
    const { plane } = recipe
    let placed: NaiV5Subject = { ...subject, center }
    if (plane && subject.footing) {
      const footY = plane.horizon + (0.3 + depth * 0.64) * (1 - plane.horizon)
      placed = standAt({ actor: subject, plane, x: center[0], feet: { ...subject.footing, footY } })
    }
    subjects.set(actor.slot, {
      ...placed,
      slot: actor.slot,
      placement,
      action: instruction,
      occluded: placement.covers.length > 0,
    })
  }
  return [...subjects.values()].sort((a, b) => a.slot - b.slot)
}

export {
  maxActors,
  actorSchema,
  blockingLayoutSchema,
  blockingLinkSchema,
  type BlockingLayout,
  type BlockingLink,
  type BlockingActor,
} from '@/shared/schema/blocking'
