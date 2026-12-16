import { z } from 'zod'
import type { BlockingActor, BlockingLayout, CameraEdge } from './scene-blocking'
import { defaultPlane } from './standing-guide'

export const maxObstacles = 26
export const minSide = 0.02
export const obstacleTypes = {
  crate: { name: '矮箱', english: 'crate', heightCm: 50 },
  table: { name: '桌子', english: 'table', heightCm: 75 },
  counter: { name: '柜台', english: 'counter', heightCm: 105 },
  wall: { name: '墙', english: 'wall', heightCm: 230 },
} as const

// Width and height are the two spans on the plan. Height above ground is
// independent of the footprint so the same rectangle can be a box or a wall.
const extent = z.number().min(minSide).max(1)
export const obstacleSchema = z
  .object({
    id: z.number().int().min(1).max(maxObstacles),
    name: z.string().trim().min(1).max(40),
    kind: z.enum(['crate', 'table', 'counter', 'wall']),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: extent,
    height: extent,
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
type Point = { x: number; y: number }
export const handles = ['nw', 'ne', 'sw', 'se'] as const
export type ObstacleHandle = (typeof handles)[number]

export function obstacleLetter(id: number) {
  return String.fromCharCode(64 + id)
}

export function normalizedPosition(value: number) {
  return Math.round(100 * Math.max(0, Math.min(1, value))) / 100
}

export function drawObstacle(
  items: BlockingObstacle[],
  start: Point,
  end: Point,
): BlockingObstacle | undefined {
  if (items.length >= maxObstacles) {
    return
  }
  const x1 = normalizedPosition(start.x)
  const x2 = normalizedPosition(end.x)
  const y1 = normalizedPosition(start.y)
  const y2 = normalizedPosition(end.y)
  const width = normalizedPosition(Math.abs(x2 - x1))
  const height = normalizedPosition(Math.abs(y2 - y1))
  if (width < minSide || height < minSide) {
    return
  }
  let id = 1
  while (items.some((o) => o.id === id)) {
    id++
  }
  return {
    id,
    kind: 'counter',
    name: obstacleTypes.counter.name,
    heightCm: obstacleTypes.counter.heightCm,
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width,
    height,
  }
}

// Coordinates edited in the UI snap to whole percentages. Imported layouts may
// have finer measurements, so clamp to the exact remaining space at the boundary.
function bounded(value: number, max: number) {
  const rounded = normalizedPosition(Math.min(value, max))
  return rounded > max + Number.EPSILON ? max : rounded
}

export function moveObstacle(item: BlockingObstacle, left: number, top: number): BlockingObstacle {
  return {
    ...item,
    x: bounded(left, 1 - item.width),
    y: bounded(top, 1 - item.height),
  }
}

export function resizeObstacle(
  item: BlockingObstacle,
  corner: ObstacleHandle,
  point: Point,
): BlockingObstacle {
  const right = item.x + item.width
  const bottom = item.y + item.height
  const west = corner.endsWith('w')
  const north = corner.startsWith('n')
  const x = west ? bounded(point.x, right - minSide) : item.x
  const y = north ? bounded(point.y, bottom - minSide) : item.y
  const width = Math.max(minSide, bounded((west ? right : point.x) - x, 1 - x))
  const height = Math.max(minSide, bounded((north ? bottom : point.y) - y, 1 - y))
  return { ...item, x, y, width, height }
}

export function changeObstacle(layout: BlockingLayout, item: BlockingObstacle): BlockingLayout {
  return {
    ...layout,
    obstacles: layout.obstacles?.map((other) => (other.id === item.id ? item : other)),
  }
}

export function removeObstacle(layout: BlockingLayout, id: number): BlockingLayout {
  const obstacles = layout.obstacles?.filter((item) => item.id !== id)
  const next = { ...layout, obstacles }
  if (!obstacles?.length) {
    delete next.obstacles
  }
  return next
}

// The plan stays in world coordinates. Rotating the camera changes screen
// right and near together. Depth is never a raw image Y coordinate.
export function cameraPosition(edge: CameraEdge, { x, y }: Point) {
  switch (edge) {
    case 'bottom':
      return [x, y]
    case 'left':
      return [y, 1 - x]
    case 'top':
      return [1 - x, 1 - y]
    case 'right':
      return [1 - y, x]
  }
}

export function floorY(depth: number) {
  return 0.54 + 0.42 * depth
}

export function projectObstacles(layout: BlockingLayout) {
  return (layout.obstacles ?? []).map((item) => {
    const [x1, d1] = cameraPosition(layout.camera, item).map(normalizedPosition)
    const [x2, d2] = cameraPosition(layout.camera, {
      x: item.x + item.width,
      y: item.y + item.height,
    }).map(normalizedPosition)
    const left = Math.min(x1, x2)
    const right = Math.max(x1, x2)
    const near = Math.max(d1, d2)
    const far = Math.min(d1, d2)
    const bottom = floorY(near)
    const topAt = (d: number) =>
      floorY(d) - ((floorY(d) - defaultPlane.horizon) * item.heightCm) / defaultPlane.eyeCm
    const frontTop = topAt(near)
    const top = Math.min(topAt(far), frontTop)
    return { item, left, right, near, far, bottom, top, frontTop }
  })
}
export type ProjectedObstacle = ReturnType<typeof projectObstacles>[number]

export function footprintContains(item: BlockingObstacle, point: Point) {
  return (
    point.x > item.x &&
    point.x < item.x + item.width - 1e-8 &&
    point.y > item.y &&
    point.y < item.y + item.height - 1e-8
  )
}

// Clip a segment against the interior only. Grazing the side or corner of a
// wall does not interrupt eye contact, nor does a low counter.
export function sightIntersection(item: BlockingObstacle, a: Point, b: Point) {
  if (
    item.heightCm < defaultPlane.eyeCm ||
    footprintContains(item, a) ||
    footprintContains(item, b)
  ) {
    return
  }
  let enter = 0
  let exit = 1
  for (const axis of ['x', 'y'] as const) {
    const delta = b[axis] - a[axis]
    const lo = item[axis] + 1e-8
    const hi = item[axis] + (axis === 'x' ? item.width : item.height) - 1e-8
    if (!delta) {
      if (a[axis] < lo || a[axis] > hi) {
        return
      }
      continue
    }
    const t1 = (lo - a[axis]) / delta
    const t2 = (hi - a[axis]) / delta
    enter = Math.max(enter, Math.min(t1, t2))
    exit = Math.min(exit, Math.max(t1, t2))
  }
  if (enter < exit) {
    const t = (enter + exit) / 2
    return { item, x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
  }
}

type Figure = { bottom: number; height: number }
export function obstacleCover(
  o: ProjectedObstacle,
  screenX: number,
  depth: number,
  figure: Figure,
) {
  if (depth >= o.near || o.top >= figure.bottom) {
    return
  }
  // Use the shoulder width of the same silhouette shown in the 340 × 160 preview.
  const half = (figure.height * 0.14 * 160) / 340
  const left = Math.max(0, screenX - half)
  const right = Math.min(1, screenX + half)
  const span = Math.min(right, o.right) - Math.max(left, o.left)
  if (span <= 0) {
    return
  }
  const vertical = Math.min(1, (figure.bottom - o.top) / figure.height)
  const horizontal = span / (right - left)
  const noun = obstacleTypes[o.item.kind].english
  const hidden = horizontal >= 0.98 && vertical >= 0.99
  let part = '腿脚'
  let hint = 'feet obscured by the ' + noun
  if (hidden) {
    part = '全身'
    hint = 'fully hidden behind the ' + noun
  } else if (horizontal < 0.85) {
    part = o.left > left ? '右侧身体' : '左侧身体'
    if (o.left > left && o.right < right) {
      part = '部分身体'
    }
    hint = 'partially obscured by the ' + noun
  } else if (vertical >= 0.7) {
    part = '大半个身体'
    hint = 'mostly hidden behind the ' + noun
  } else if (vertical >= 0.35) {
    part = '下半身'
    hint = 'lower body obscured by the ' + noun
  }
  return { item: o.item, part, hint, hidden, area: vertical * horizontal }
}

export function obstruction(layout: BlockingLayout, actor: BlockingActor, target?: BlockingActor) {
  if (target) {
    for (const item of layout.obstacles ?? []) {
      const crossing = sightIntersection(item, actor, target)
      if (crossing) {
        return crossing
      }
    }
  }
}

export function obstaclePrompt(layout: BlockingLayout) {
  return projectObstacles(layout)
    .map(({ item, left, right, near, far }) => {
      const type = obstacleTypes[item.kind]
      const name = item.name === type.name ? type.english : item.name + ' (' + type.english + ')'
      const x = (left + right) / 2
      const d = (near + far) / 2
      let side = 'in the center'
      if (right - left > 0.72) {
        side = 'spanning the frame'
      } else if (x < 1 / 3) {
        side = 'on the left'
      } else if (x > 2 / 3) {
        side = 'on the right'
      }
      let layer = 'midground'
      if (d < 1 / 3) {
        layer = 'background'
      } else if (d > 2 / 3) {
        layer = 'foreground'
      }
      return name + ' ' + side + ', ' + layer + ', ' + item.heightCm + ' cm tall'
    })
    .join(', ')
}
