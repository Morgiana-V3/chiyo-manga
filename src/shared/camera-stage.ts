/** 构造镜头场景和初始机位，统一空间单位、取景参数与相机方向的换算。 */
import type { BlockingActor, BlockingLayout } from '@/shared/schema/blocking'
import {
  type Lens,
  type CameraSetup,
  type Vec3,
  cameraRatios,
  cameraEdges,
} from '@/shared/schema/camera'

export type CameraScene = BlockingLayout & {
  /** 决定画幅、视角与机位的镜头设置。 */
  lens: Lens
}

/**
 * 生成新建镜头的默认参数。
 * @example initialLens()
 */
export const initialLens = (): Lens => {
  return {
    yaw: 0,
    pitch: 0,
    roll: 0,
    focalMm: 35,
    ratio: '16:9',
    scale: 'full',
    zoom: 0.8,
    panX: 0,
    panY: 0,
  }
}

/**
 * 从预设生成相机位置和初始人物站位。
 * @example cameraSetup(setup)
 */
export const cameraSetup = (setup: CameraSetup): BlockingLayout => {
  const left = { slot: 1, name: '角色 1', x: 0.38, y: 0.5, heading: 180 }
  const right = { slot: 2, name: '角色 2', x: 0.62, y: 0.5, heading: 180 }
  const camera = 'bottom'
  switch (setup) {
    case 'single':
      return { camera, actors: [{ ...left, x: 0.5 }] }
    case 'parallel':
      return {
        camera,
        actors: [
          { ...left, x: 0.43 },
          { ...right, x: 0.57 },
        ],
      }
    case 'depth':
      return {
        camera,
        actors: [
          { ...left, x: 0.44, y: 0.66 },
          { ...right, x: 0.56, y: 0.34 },
        ],
      }
    case 'dialogue':
      return {
        camera,
        actors: [
          { ...left, y: 0.55, face: 2 },
          { ...right, y: 0.45, face: 1 },
        ],
      }
  }
}

/**
 * 按俯仰角度判断镜头属于顶拍、俯拍、平视还是仰拍。
 * @example cameraAngle(45)
 */
export const cameraAngle = (pitch: number) => {
  if (pitch > 78) return '顶拍'
  if (pitch > 2) return '俯拍'
  if (pitch < -2) return '仰拍'
  return '平视'
}

/**
 * 按镜头比例选择 V5 分辨率和 GPT 画幅。
 * @example cameraOutput('3:4')
 */
export const cameraOutput = (ratio: Lens['ratio']) => {
  const [width, height] = {
    '16:9': [1344, 768],
    '4:3': [1152, 896],
    '1:1': [1024, 1024],
    '3:4': [896, 1152],
    '9:16': [768, 1344],
  }[ratio]
  let gpt: '1024x1024' | '1536x1024' | '1024x1536' = '1024x1024'
  if (width > height) {
    gpt = '1536x1024'
  }
  if (width < height) {
    gpt = '1024x1536'
  }
  return { resolution: { width, height }, gpt }
}

/**
 * 将水平角归一到 [-180°, 180°) 区间。
 * @example wrapYaw(270)
 */
export const wrapYaw = (angle: number) => {
  return (((angle % 360) + 540) % 360) - 180
}

// 平面图向右和向下分别对应右手场景坐标系的 X 和 Z 轴，Y 轴表示离地高度，单位为米。
export const stageMetres = 6
const figureMetres = 1.72
export const radians = Math.PI / 180

/**
 * 按场景跨度把归一化站位和以米计的高度转换为三维世界坐标。
 * @example worldPoint({ x: 0.5, y: 0.5 }, 1.6)
 */
export const worldPoint = (
  point: Pick<BlockingActor, 'x' | 'y'>,
  height = 0,
  span: number = stageMetres,
): Vec3 => {
  return [(point.x - 0.5) * span, height, (point.y - 0.5) * span]
}

const difference = (a: Vec3, b: Vec3): Vec3 => {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
const combine = (a: Vec3, b: Vec3, amount: number): Vec3 => {
  return [a[0] + b[0] * amount, a[1] + b[1] * amount, a[2] + b[2] * amount]
}
const dot = (a: Vec3, b: Vec3) => {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

const viewAxes = (yaw: number, pitch: number, roll: number) => {
  const sin = Math.sin(yaw * radians)
  const cos = Math.cos(yaw * radians)
  const upTilt = Math.sin(pitch * radians)
  const horizontal = Math.cos(pitch * radians)
  const forward: Vec3 = [sin * horizontal, -upTilt, -cos * horizontal]
  const level: Vec3 = [cos, 0, sin]
  const vertical: Vec3 = [sin * upTilt, horizontal, -cos * upTilt]
  const offset = Math.sin(roll * radians)
  const scale = Math.cos(roll * radians)
  const right = combine([cos * scale, 0, sin * scale], vertical, offset)
  const up = combine(
    [vertical[0] * scale, vertical[1] * scale, vertical[2] * scale],
    level,
    -offset,
  )
  return { forward, right, up }
}

// 考虑透视后让选定的人物部位留在安全区内，调整焦距时保持指定景别。
/**
 * 根据相机、角色和镜头参数计算观察视角及投影比例。
 * @example cameraView({ actors, obstacles, camera, lens, stage }, ratio)
 */
export const cameraView = (
  { actors, obstacles, camera, lens, stage }: CameraScene,
  ratio = cameraRatios[lens.ratio],
) => {
  const focus = actors.find((actor) => actor.slot === lens.focus)
  const subjects = focus ? [focus] : actors
  const yaw = lens.fixed ? lens.yaw : wrapYaw(lens.yaw + cameraEdges[camera].angle)
  const { forward, right, up } = viewAxes(yaw, lens.pitch, lens.roll)
  const bottom = { full: 0, medium: 0.83, close: 1.32 }[lens.scale]
  const pivot: Vec3 = [0, (bottom + figureMetres) / 2, 0]
  const marks = subjects.map((actor) => worldPoint(actor, 0, stage?.span))
  const props = !focus && lens.scale === 'full' ? (obstacles ?? []) : []
  const corners = props.flatMap((prop) =>
    [prop.x, prop.x + prop.width].flatMap((x) =>
      [prop.y, prop.y + prop.height].flatMap((y) =>
        [0, prop.heightCm / 100].map((h) => worldPoint({ x, y }, h, stage?.span)),
      ),
    ),
  )
  for (const index of [0, 2]) {
    const points = [...marks, ...corners].map((mark) => mark[index])
    pivot[index] = (Math.min(...points) + Math.max(...points)) / 2
  }
  const fx = lens.focalMm / (36 * Math.min(1, ratio))
  const fy = fx * ratio
  let fit = 0.3
  const include = (point: Vec3) => {
    const corner = difference(point, pivot)
    const reach = Math.max(Math.abs(dot(corner, right)) * fx, Math.abs(dot(corner, up)) * fy)
    fit = Math.max(fit, reach / 0.435 - dot(corner, forward))
  }
  for (const corner of corners) {
    include(corner)
  }
  const radius = lens.scale === 'close' ? 0.14 : 0.25
  for (const [x, , z] of marks) {
    for (const y of [bottom, figureMetres]) {
      for (const dx of [-radius, radius]) {
        for (const dz of [-radius, radius]) {
          include([x + dx, y, z + dz])
        }
      }
    }
  }
  // 更陡的仰拍需要更近的拍摄距离，镜头绕向脚部时仍须保持在地面以上。
  const limit = forward[1] > 0 ? (pivot[1] - 0.06) / forward[1] : Infinity
  const distance = Math.min(Math.max(fit / lens.zoom, 0.28), limit)
  const eye: Vec3 = lens.fixed
    ? [lens.fixed.x, lens.fixed.y, lens.fixed.z]
    : combine(pivot, forward, -distance)
  const cx = 0.5 + lens.panX
  const cy = 0.5 + lens.panY
  const local = (point: Vec3): Vec3 => {
    const delta = difference(point, eye)
    return [dot(delta, right), dot(delta, up), dot(delta, forward)]
  }
  const project = (point: Vec3) => {
    const [x, y, depth] = local(point)
    if (depth < 0.04) return
    return { x: cx + (fx * x) / depth, y: cy - (fy * y) / depth, depth }
  }
  return {
    yaw,
    ratio,
    fx,
    fy,
    cx,
    cy,
    eye,
    right,
    up,
    forward,
    fit,
    distance,
    local,
    project,
    limited: !lens.fixed && distance === limit,
  }
}
export type CameraView = ReturnType<typeof cameraView>

/**
 * 切换固定机位并换算镜头方向，保持取景连续。
 * @example toggleFixedLens(scene)
 */
export const toggleFixedLens = (scene: CameraScene): Lens => {
  const { lens, camera } = scene
  if (lens.fixed)
    return { ...lens, fixed: undefined, yaw: wrapYaw(lens.yaw - cameraEdges[camera].angle) }
  const {
    eye: [x, y, z],
    yaw,
  } = cameraView(scene)
  return { ...lens, fixed: { x, y, z }, yaw }
}

/**
 * 根据场地跨度和相机位置生成场景镜头参数。
 * @example locationLens(span, edge)
 */
export const locationLens = (span: number, edge: BlockingLayout['camera'] = 'bottom'): Lens => {
  const angle = cameraEdges[edge].angle
  const rad = angle * radians
  const x = -0.16 * span
  const z = 0.43 * span
  return {
    ...initialLens(),
    fixed: {
      x: x * Math.cos(rad) - z * Math.sin(rad),
      y: 1.55,
      z: z * Math.cos(rad) + x * Math.sin(rad),
    },
    yaw: wrapYaw(19 + angle),
    pitch: -6,
    focalMm: 28,
  }
}

/**
 * 为站位图选择初始镜头，有场景时按场地大小适配。
 * @example planLens(layout)
 */
export const planLens = (layout: BlockingLayout) => {
  return layout.stage ? locationLens(layout.stage.span, layout.camera) : initialLens()
}

// 正反打的两个机位都在动作轴同侧，前景肩膀靠近画边，视线对准对方眼睛。
/**
 * 根据双人站位生成过肩或反打镜头，站位不满足条件时返回 undefined。
 * @example const lens = shoulderShot({ scene, isReversed: true })
 */
export const shoulderShot = ({
  scene,
  isReversed,
}: {
  scene: CameraScene
  isReversed: boolean
}): Lens | undefined => {
  if (scene.actors.length !== 2) return
  const near = scene.actors[isReversed ? 1 : 0]
  const far = scene.actors[isReversed ? 0 : 1]
  const gap = Math.hypot(near.x - far.x, near.y - far.y) * (scene.stage?.span ?? stageMetres)
  if (gap < 0.4) return
  const side = isReversed ? -1 : 1
  const heading = Math.atan2(far.x - near.x, near.y - far.y) / radians
  const lens: Lens = {
    ...initialLens(),
    ratio: scene.lens.ratio,
    focus: far.slot,
    scale: 'close',
    yaw: wrapYaw(
      heading -
        side * Math.min(26, Math.atan(0.34 / gap) / radians) -
        cameraEdges[scene.camera].angle,
    ),
    panX: 0.15 * side,
    panY: 0.06,
  }
  const view = cameraView({ ...scene, lens })
  const offset = Math.sin((heading - view.yaw) * radians) * gap
  const distance =
    Math.cos((heading - view.yaw) * radians) * gap + (Math.abs(offset) * view.fx) / 0.49
  return { ...lens, zoom: Math.max(0.25, Math.min(5, view.fit / distance)) }
}

export {
  cameraSetups,
  cameraSetupSchema,
  type CameraSetup,
  cameraRatios,
  cameraScales,
  cameraAngles,
  lensSchema,
  type Lens,
} from '@/shared/schema/camera'
