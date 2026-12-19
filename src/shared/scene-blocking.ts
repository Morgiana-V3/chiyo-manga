import { z } from 'zod'
import { stagePlacementSchema, type StageSource } from './stage-model'
import { cameraEdges, lensSchema } from './camera-stage'
import { cameraComposition } from './camera-composition'
import { actorHeading, facingTarget } from './scene-orientation'
export { bearing, actorHeading } from './scene-orientation'
import { defaultFeet, defaultPlane, standingProjection, standAt } from './standing-guide'
import type { NaiV5Recipe, NaiV5Subject } from './board'
import {
  cameraPosition,
  floorY,
  footprintContains,
  normalizedPosition,
  obstacleCover,
  obstacleLetter,
  obstacleTypes,
  obstaclesSchema,
  obstruction,
  projectObstacles,
} from './scene-obstacles'
export { cameraEdges, normalizedPosition }

export const maxActors = 22
const slot = z.number().int().min(1).max(maxActors)
const unit = z.number().min(0).max(1)
export const actorSchema = z.object({
  slot,
  name: z.string().trim().min(1).max(40),
  appearance: z.string().trim().max(300).optional(),
  x: unit,
  y: unit,
  heading: z.number().int().min(0).max(359),
  face: slot.optional(),
})

export const blockingLayoutSchema = z
  .object({
    camera: z.enum(['bottom', 'left', 'top', 'right']),
    actors: z.array(actorSchema).min(1).max(maxActors),
    obstacles: obstaclesSchema.optional(),
    stage: stagePlacementSchema.optional(),
  })
  .refine(({ actors }) => {
    const slots = new Set(actors.map((actor) => actor.slot))
    return (
      slots.size === actors.length &&
      actors.every((actor) => !actor.face || (actor.face !== actor.slot && slots.has(actor.face)))
    )
  }, '角色编号重复或朝向目标无效')

// Only a resolved shot or a generation snapshot can contain a lens. A floor
// plan always owns its original world coordinates.
const sceneSchema = blockingLayoutSchema.safeExtend({ lens: lensSchema.optional() })
// A reference belongs to one generation wire, not every use of that camera.
const sceneGuide = z.strictObject({
  strength: z.number().min(0.01).max(0.99),
  noise: z.number().min(0).max(0.99).optional(),
  // No treatment keeps existing shots (including stand-ins) unchanged.
  treatment: z.enum(['line', 'tone']).optional(),
}).optional()
export const blockingLinkSchema = z.union([
  z.strictObject({ sourceCardId: z.string().uuid(), sceneGuide }),
  z.strictObject({ snapshot: sceneSchema, sceneGuide }),
])
export type BlockingLayout = z.infer<typeof sceneSchema> & StageSource
export type BlockingLink = z.infer<typeof blockingLinkSchema>
export type BlockingActor = z.infer<typeof actorSchema>
export type CameraEdge = BlockingLayout['camera']

export function initialBlocking(): BlockingLayout {
  return {
    camera: 'bottom',
    actors: [
      { slot: 1, name: '角色 1', x: 0.28, y: 0.68, heading: 51, face: 2 },
      { slot: 2, name: '角色 2', x: 0.72, y: 0.32, heading: 231, face: 1 },
    ],
  }
}

export function changeActor(
  layout: BlockingLayout,
  id: number,
  patch: Partial<Omit<BlockingActor, 'slot'>>,
) {
  return {
    ...layout,
    actors: layout.actors.map((actor) => (actor.slot === id ? { ...actor, ...patch } : actor)),
  }
}

export function removeActor(layout: BlockingLayout, id: number): BlockingLayout {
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

// The number belongs to the character, even after deleting a different marker.
// Choose the largest free space on the floor for new actors.
export function newActor(
  actors: BlockingActor[],
  obstacles: BlockingLayout['obstacles'] = [],
): BlockingActor | undefined {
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
  if (obstacles.length) grid.push(0.08, 0.92, 0.26, 0.74, 0.42, 0.58)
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
      if (gap <= 0) continue
      if (gap > best) {
        best = gap
        point = { x, y }
      }
    }
  }
  // If all grid points are occupied, keep the new actor accessible from the roster.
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

function band(value: number) {
  if (value < 1 / 3) {
    return 0
  }
  return value > 2 / 3 ? 2 : 1
}

export function blockingPositions(layout: BlockingLayout) {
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
    // A level, uncropped shot approximates the actor's vertical centre.
    // Retain the shot's own plane and height when it uses calibrated feet.
    const footY = floorY(depth)
    const figure = standingProjection(defaultPlane, { ...defaultFeet, footY })
    const covers = barriers
      .map((o) => obstacleCover(o, screenX, depth, figure))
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
    // Two actors can share a third of the frame while their order still
    // matters for a close conversation or an over-the-shoulder shot.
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

export function blockingDescription(layout: BlockingLayout) {
  if (layout.lens) return cameraComposition({ ...layout, lens: layout.lens }).description
  const positions = blockingPositions(layout)
  function name(actor: BlockingActor) {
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

// Resolve only for preview and generation. The original V5 prompts, centres,
// negative captions and hand-adjusted perspective remain editable on disconnect.
type BlockingPosition =
  | ReturnType<typeof blockingPositions>[number]
  | ReturnType<typeof cameraComposition>['roles'][number]
type ProjectedSubject = NaiV5Subject & {
  slot: number
  placement?: BlockingPosition
  action?: string
  occluded?: boolean
}

export function blockingSubjects(
  recipe: Pick<NaiV5Recipe, 'subjects' | 'plane'>,
  layout: BlockingLayout,
  shot = layout.lens ? cameraComposition({ ...layout, lens: layout.lens }) : undefined,
) {
  // Match by stable number before packing the final captions. A removed marker
  // must never shift someone else's prompt to a different person.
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
      placed = standAt(subject, plane, center[0], { ...subject.footing, footY })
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
