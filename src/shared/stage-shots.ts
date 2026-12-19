import { allBoards, findCanvasBoard, type BlockingCard, type CameraCard } from './board'
import {
  cameraSetup,
  cameraView,
  locationLens,
  lensSchema,
  toggleFixedLens,
  type CameraScene,
  type Vec3,
} from './camera-stage'
import type { Project } from './model'
import { blockingLayoutSchema } from './scene-blocking'
import { placeStage, type StageModel } from './stage-model'
import { sectionHeight } from './stage-section'
export { sectionHeight }

export function linkedStageCameras(project: Project, boardId: string | undefined, planId: string) {
  return (
    findCanvasBoard(project, boardId)?.items.filter(
      (item): item is CameraCard =>
        item.kind === 'camera' &&
        !!item.blocking &&
        'sourceCardId' in item.blocking &&
        item.blocking.sourceCardId === planId,
    ) ?? []
  )
}

// Intersect the actual view frustum with the plan's horizontal section.
// This also works for a shifted, rolled or overhead camera. It represents
// framing only. Visibility behind walls is evaluated by the depth buffer.
type FloorPoint = [number, number]
export function stageFootprint(scene: CameraScene) {
  if (!scene.stage) return
  const { span } = scene.stage
  const { eye, yaw, local, cx, cy, fx, fy } = cameraView(scene)
  let points: FloorPoint[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  function cut(plane: (p: Vec3) => number) {
    const result: FloorPoint[] = []
    const distance = ([x, z]: FloorPoint) =>
      plane(local([(x - 0.5) * span, sectionHeight, (z - 0.5) * span]))
    for (let i = 0; i < points.length; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      const da = distance(a)
      const db = distance(b)
      if (da >= 0) result.push(a)
      const outside = da < 0
      if (outside !== db < 0) {
        const t = da / (da - db)
        result.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
      }
    }
    points = result
  }
  cut(([, , z]) => z - 0.04)
  cut(([x, , z]) => cx * z + fx * x)
  cut(([x, , z]) => (1 - cx) * z - fx * x)
  cut(([, y, z]) => cy * z - fy * y)
  cut(([, y, z]) => (1 - cy) * z + fy * y)
  const extent = Math.max(span, 2 * Math.abs(eye[0]), 2 * Math.abs(eye[2]))
  return { points, x: 0.5 + eye[0] / extent, y: 0.5 + eye[2] / extent, outside: extent > span, yaw }
}

// Only a shot’s initial values cross boards. Edits after insertion affect the new pair.
export function stageShots(project: Project) {
  const shots: { value: string; label: string; scene: CameraScene }[] = []
  const boards = allBoards(project)
  const plans = new Map(
    boards
      .flatMap((board) => board.items)
      .filter((item) => item.kind === 'blocking')
      .map((item) => [item.id, item.layout]),
  )
  for (const board of boards) {
    let number = 0
    for (const item of board.items) {
      if (item.kind !== 'camera' || !item.blocking) continue
      const link = item.blocking
      const layout = 'snapshot' in link ? link.snapshot : plans.get(link.sourceCardId)
      if (!layout?.stage) continue
      number++
      shots.push({
        value: item.id,
        label: (board.name || '主画布') + ' · ' + number + ' ' + (item.title || '镜头'),
        scene: { ...layout, lens: item.lens },
      })
    }
  }
  return shots
}

// Pin an auto-fitted shot to its current optical centre before the cast moves.
// Clone the blocking data through its schema to leave reactive and mesh data behind.
export function copyShot(scene: CameraScene) {
  return {
    layout: blockingLayoutSchema.parse(scene),
    lens: lensSchema.parse(scene.lens.fixed ? scene.lens : toggleFixedLens(scene)),
  }
}

export function continuedShot(
  project: Project,
  boardId: string | undefined,
  source: BlockingCard | CameraCard,
) {
  const board = findCanvasBoard(project, boardId)
  if (!board) return
  const id =
    source.kind === 'camera' && source.blocking && 'sourceCardId' in source.blocking
      ? source.blocking.sourceCardId
      : source.id
  const previous = source.kind === 'blocking' ? source : board.items.find((item) => item.id === id)
  if (previous?.kind !== 'blocking') return
  const cameras = source.kind === 'camera' ? [source] : linkedStageCameras(project, boardId, id)
  if (cameras.length > 1) throw new Error('有多个取景，请在想沿用的 3D 镜头上点「接下一格」')
  const camera = cameras[0]
  if (!camera) return
  return {
    ...copyShot({ ...previous.layout, lens: camera.lens }),
    previous: { sourceCardId: previous.id },
    setup: camera.setup,
    position: [
      previous.x,
      Math.max(previous.y + previous.height, camera.y + camera.height) + 100,
    ] as [number, number],
  }
}

export function stageStart(model: StageModel, scene?: CameraScene) {
  if (scene) {
    if (scene.stage?.modelId !== model.id) throw new Error('此镜头已换用其他场景')
    return copyShot(scene)
  }
  const stage = placeStage(model)
  return { layout: { ...cameraSetup('single'), stage }, lens: locationLens(stage.span) }
}
