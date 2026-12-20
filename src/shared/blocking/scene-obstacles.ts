/** 根据障碍物形状计算控制点、局部尺寸和投影轮廓，处理平面编辑变换。 */
import {
  type BlockingObstacle,
  maxObstacles,
  minSide,
  obstacleTypes,
  type BlockingActor,
  type BlockingLayout,
  type CameraEdge,
} from '@/shared/schema/blocking'
import { defaultPlane } from '@/shared/asset/standing-guide'

type Point = { x: number; y: number }
export const handles = ['nw', 'ne', 'sw', 'se'] as const
export type ObstacleHandle = (typeof handles)[number]

/**
 * 将从 1 开始的障碍物编号转换为字母标签。
 * @example obstacleLetter(1)
 */
export const obstacleLetter = (id: number) => {
  return String.fromCharCode(64 + id)
}

/**
 * 将站位坐标限制在零到一之间并保留两位小数。
 * @example normalizedPosition(0.555)
 */
export const normalizedPosition = (value: number) => {
  return Math.round(100 * Math.max(0, Math.min(1, value))) / 100
}

/**
 * 按拖动起止点建立障碍物，无法创建时返回 undefined。
 * @example drawObstacle(items, start, end)
 */
export const drawObstacle = (
  items: BlockingObstacle[],
  start: Point,
  end: Point,
): BlockingObstacle | undefined => {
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

// 编辑时按整数百分比吸附。导入数据可能更精细，在边缘按实际剩余空间限制。
const bounded = (value: number, max: number) => {
  const rounded = normalizedPosition(Math.min(value, max))
  return rounded > max + Number.EPSILON ? max : rounded
}

/**
 * 平移障碍物并限制其边界。
 * @example moveObstacle(item, left, top)
 */
export const moveObstacle = (
  item: BlockingObstacle,
  left: number,
  top: number,
): BlockingObstacle => {
  return {
    ...item,
    x: bounded(left, 1 - item.width),
    y: bounded(top, 1 - item.height),
  }
}

/**
 * 从指定角点调整障碍物的覆盖区域。
 * @example resizeObstacle(item, corner, point)
 */
export const resizeObstacle = (
  item: BlockingObstacle,
  corner: ObstacleHandle,
  point: Point,
): BlockingObstacle => {
  const right = item.x + item.width
  const bottom = item.y + item.height
  const isWest = corner.endsWith('w')
  const isNorth = corner.startsWith('n')
  const x = isWest ? bounded(point.x, right - minSide) : item.x
  const y = isNorth ? bounded(point.y, bottom - minSide) : item.y
  const width = Math.max(minSide, bounded((isWest ? right : point.x) - x, 1 - x))
  const height = Math.max(minSide, bounded((isNorth ? bottom : point.y) - y, 1 - y))
  return { ...item, x, y, width, height }
}

/**
 * 在站位图中更新指定障碍物。
 * @example changeObstacle(layout, item)
 */
export const changeObstacle = (layout: BlockingLayout, item: BlockingObstacle): BlockingLayout => {
  return {
    ...layout,
    obstacles: layout.obstacles?.map((other) => (other.id === item.id ? item : other)),
  }
}

/**
 * 按标识从站位图中移除障碍物。
 * @example removeObstacle(layout, id)
 */
export const removeObstacle = (layout: BlockingLayout, id: number): BlockingLayout => {
  const obstacles = layout.obstacles?.filter((item) => item.id !== id)
  const next = { ...layout, obstacles }
  if (!obstacles?.length) {
    delete next.obstacles
  }
  return next
}

// 站位图采用世界坐标。机位旋转时屏幕右方和近处方向一起变化，不能用原始纵坐标直接代表远近。
/**
 * 根据相机所在边将站位坐标换算为镜头坐标。
 * @example cameraPosition(edge, { x, y })
 */
export const cameraPosition = (edge: CameraEdge, { x, y }: Point) => {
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

/**
 * 将人物景深换算为画面中的地面纵坐标。
 * @example floorY(depth)
 */
export const floorY = (depth: number) => {
  return 0.54 + 0.42 * depth
}

/**
 * 将场内障碍物投影到当前画面。
 * @example const obstacles = projectObstacles(layout)
 */
export const projectObstacles = (layout: BlockingLayout) => {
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
type ProjectedObstacle = ReturnType<typeof projectObstacles>[number]

/**
 * 判断站位点是否落在障碍物的地面范围内。
 * @example footprintContains(item, point)
 */
export const footprintContains = (item: BlockingObstacle, point: Point) => {
  return (
    point.x > item.x &&
    point.x < item.x + item.width - 1e-8 &&
    point.y > item.y &&
    point.y < item.y + item.height - 1e-8
  )
}

// 只判断视线是否穿过墙体内部，擦过边角或经过较低的柜台仍能对视。
/**
 * 计算达到视线高度的障碍物与两点视线的交点，无阻挡时返回 undefined。
 * @example sightIntersection(item, a, b)
 */
export const sightIntersection = (item: BlockingObstacle, a: Point, b: Point) => {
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

/**
 * 估算障碍物遮挡人物的部位、面积及可见状态。
 * @example obstacleCover({ obstacle, screenX, depth, figure })
 */
export const obstacleCover = ({
  obstacle: o,
  screenX,
  depth,
  figure,
}: {
  obstacle: ProjectedObstacle
  screenX: number
  depth: number
  figure: Figure
}) => {
  if (depth >= o.near || o.top >= figure.bottom) {
    return
  }
  // 肩宽沿用 340 × 160 预览中同一人物轮廓的比例。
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
  const isHidden = horizontal >= 0.98 && vertical >= 0.99
  let part = '腿脚'
  let hint = 'feet obscured by the ' + noun
  if (isHidden) {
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
  return { item: o.item, part, hint, hidden: isHidden, area: vertical * horizontal }
}

/**
 * 查找人物与注视目标之间的阻挡，未被阻挡时返回 undefined。
 * @example obstruction(layout, actor, target)
 */
export const obstruction = (
  layout: BlockingLayout,
  actor: BlockingActor,
  target?: BlockingActor,
) => {
  if (target) {
    for (const item of layout.obstacles ?? []) {
      const crossing = sightIntersection(item, actor, target)
      if (crossing) {
        return crossing
      }
    }
  }
}

/**
 * 将镜头内障碍物的位置和特征转换为提示词。
 * @example obstaclePrompt(layout)
 */
export const obstaclePrompt = (layout: BlockingLayout) => {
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

export {
  maxObstacles,
  obstacleTypes,
  obstacleSchema,
  type BlockingObstacle,
} from '@/shared/schema/blocking'
