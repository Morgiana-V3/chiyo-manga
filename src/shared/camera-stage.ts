import { z } from 'zod'
import type { BlockingActor, BlockingLayout } from './scene-blocking'

export const cameraEdges = {
  bottom: { label: '下方', angle: 0 },
  left: { label: '左侧', angle: 90 },
  top: { label: '上方', angle: 180 },
  right: { label: '右侧', angle: 270 },
} as const

export const cameraSetups = {
  dialogue: '相向',
  single: '单人',
  parallel: '并肩',
  depth: '前后',
}
export const cameraSetupSchema = z.enum(['dialogue', 'single', 'parallel', 'depth'])
export type CameraSetup = z.infer<typeof cameraSetupSchema>
export const cameraRatios = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '3:4': 3 / 4, '9:16': 9 / 16 }
export const cameraScales = { full: '全身', medium: '半身', close: '近景' }
export const cameraAngles = [
  { label: '仰拍', pitch: -12 },
  { label: '平视', pitch: 0 },
  { label: '俯拍', pitch: 35 },
  { label: '顶拍', pitch: 90 },
]
export const lensSchema = z.strictObject({
  // While fixed, yaw is absolute and the optical centre stays in world metres.
  fixed: z
    .strictObject({
      x: z.number().min(-10000).max(10000),
      y: z.number().min(0.01).max(10000),
      z: z.number().min(-10000).max(10000),
    })
    .optional(),
  backgroundOnly: z.boolean().optional(),
  yaw: z.number().min(-180).max(180),
  pitch: z.number().min(-60).max(90),
  roll: z.number().min(-45).max(45),
  focalMm: z.number().int().min(16).max(120),
  ratio: z.enum(['16:9', '4:3', '1:1', '3:4', '9:16']),
  scale: z.enum(['full', 'medium', 'close']),
  focus: z.number().int().min(1).max(22).optional(),
  zoom: z.number().min(0.25).max(5),
  panX: z.number().min(-0.75).max(0.75),
  panY: z.number().min(-0.75).max(0.75),
})
export type Lens = z.infer<typeof lensSchema>
export type CameraScene = BlockingLayout & { lens: Lens }

export function initialLens(): Lens {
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

export function cameraSetup(setup: CameraSetup): BlockingLayout {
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

export function cameraAngle(pitch: number) {
  if (pitch > 78) return '顶拍'
  if (pitch > 2) return '俯拍'
  if (pitch < -2) return '仰拍'
  return '平视'
}

export function cameraOutput(ratio: Lens['ratio']) {
  const [width, height] = {
    '16:9': [1344, 768],
    '4:3': [1152, 896],
    '1:1': [1024, 1024],
    '3:4': [896, 1152],
    '9:16': [768, 1344],
  }[ratio]
  let gpt: '1024x1024' | '1536x1024' | '1024x1536' = '1024x1024'
  if (width > height) gpt = '1536x1024'
  if (width < height) gpt = '1024x1536'
  return { resolution: { width, height }, gpt }
}

export function wrapYaw(angle: number) {
  return (((angle % 360) + 540) % 360) - 180
}

// Plan x grows rightwards and y towards the bottom edge. In the stage's
// right-handed metric space that becomes X,Z. Y is height above the floor.
export const stageMetres = 6
export const figureMetres = 1.72
export const radians = Math.PI / 180
export type Vec3 = [number, number, number]
export function worldPoint(
  point: Pick<BlockingActor, 'x' | 'y'>,
  height = 0,
  span: number = stageMetres,
): Vec3 {
  return [(point.x - 0.5) * span, height, (point.y - 0.5) * span]
}

function difference(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function combine(a: Vec3, b: Vec3, amount: number): Vec3 {
  return [a[0] + b[0] * amount, a[1] + b[1] * amount, a[2] + b[2] * amount]
}
function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function viewAxes(yaw: number, pitch: number, roll: number) {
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

// Fit the chosen portion of each subject inside the safe area, taking
// perspective into account. Changing focal length keeps the chosen shot size.
export function cameraView(
  { actors, obstacles, camera, lens, stage }: CameraScene,
  ratio = cameraRatios[lens.ratio],
) {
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
  function include(point: Vec3) {
    const corner = difference(point, pivot)
    const reach = Math.max(Math.abs(dot(corner, right)) * fx, Math.abs(dot(corner, up)) * fy)
    fit = Math.max(fit, reach / 0.435 - dot(corner, forward))
  }
  for (const corner of corners) include(corner)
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
  // A steeper low angle has to be photographed from closer in. Keep the
  // camera above the floor even when orbiting towards a subject's feet.
  const limit = forward[1] > 0 ? (pivot[1] - 0.06) / forward[1] : Infinity
  const distance = Math.min(Math.max(fit / lens.zoom, 0.28), limit)
  const eye: Vec3 = lens.fixed
    ? [lens.fixed.x, lens.fixed.y, lens.fixed.z]
    : combine(pivot, forward, -distance)
  const cx = 0.5 + lens.panX
  const cy = 0.5 + lens.panY
  function local(point: Vec3): Vec3 {
    const delta = difference(point, eye)
    return [dot(delta, right), dot(delta, up), dot(delta, forward)]
  }
  function project(point: Vec3) {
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

export function toggleFixedLens(scene: CameraScene): Lens {
  const { lens, camera } = scene
  if (lens.fixed)
    return { ...lens, fixed: undefined, yaw: wrapYaw(lens.yaw - cameraEdges[camera].angle) }
  const {
    eye: [x, y, z],
    yaw,
  } = cameraView(scene)
  return { ...lens, fixed: { x, y, z }, yaw }
}

export function locationLens(span: number, edge: BlockingLayout['camera'] = 'bottom'): Lens {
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

export function planLens(layout: BlockingLayout) {
  return layout.stage ? locationLens(layout.stage.span, layout.camera) : initialLens()
}

// Keep both reverse shots on the same side of the line of action. Offset the
// foreground shoulder towards the edge, then aim at the other person's eyes.
export function shoulderShot(scene: CameraScene, reverse: boolean): Lens | undefined {
  if (scene.actors.length !== 2) return
  const near = scene.actors[reverse ? 1 : 0]
  const far = scene.actors[reverse ? 0 : 1]
  const gap = Math.hypot(near.x - far.x, near.y - far.y) * (scene.stage?.span ?? stageMetres)
  if (gap < 0.4) return
  const side = reverse ? -1 : 1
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
