/** 整理同一布景的镜头及其地面取景范围，供复制机位与延续拍摄使用。 */
import { blockingLayoutSchema } from '@/shared/schema/blocking'
import type { BlockingCard, CameraCard } from '@/shared/schema/board'
import { lensSchema, type Vec3 } from '@/shared/schema/camera'
import type { Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { allBoards, findCanvasBoard } from '@/shared/board/element'
import {
  cameraSetup,
  cameraView,
  locationLens,
  toggleFixedLens,
  type CameraScene,
} from '@/shared/camera/camera-stage'

import { placeStage, type StageModel } from './stage-model'
import { sectionHeight } from './stage-section'

export { sectionHeight }

/**
 * 列出引用指定画布站位图的场景镜头。
 * @example linkedStageCameras(project, boardId, planId)
 */
export const linkedStageCameras = (
  project: Project,
  boardId: string | undefined,
  planId: string,
) => {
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

// 用实际视锥与水平截面求交，适配偏移、滚转和俯拍。这里只表示取景范围，墙后可见性由深度缓冲判断。
type FloorPoint = [number, number]

/**
 * 计算镜头可见范围在场地平面上的投影轮廓。
 * @example stageFootprint(scene)
 */
export const stageFootprint = (scene: CameraScene) => {
  if (!scene.stage) return
  const { span } = scene.stage
  const { eye, yaw, local, cx, cy, fx, fy } = cameraView(scene)
  let points: FloorPoint[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  const cut = (plane: (p: Vec3) => number) => {
    const result: FloorPoint[] = []
    const distance = ([x, z]: FloorPoint) =>
      plane(local([(x - 0.5) * span, sectionHeight, (z - 0.5) * span]))
    for (let i = 0; i < points.length; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      const da = distance(a)
      const db = distance(b)
      if (da >= 0) {
        result.push(a)
      }
      const isOutside = da < 0
      if (isOutside !== db < 0) {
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

// 跨画布只复制镜头初值，插入后的编辑作用于新建的关联对象。
/**
 * 收集工程画布中可复用的场景镜头。
 * @example stageShots(project)
 */
export const stageShots = (project: Project) => {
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
      if (item.kind !== 'camera' || !item.blocking) {
        continue
      }
      const link = item.blocking
      const layout = 'snapshot' in link ? link.snapshot : plans.get(link.sourceCardId)
      if (!layout?.stage) {
        continue
      }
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

// 人物移动前先固定自动取景镜头的当前光心。按结构复制站位数据，排除响应式对象和网格数据。
const copyShot = (scene: CameraScene) => {
  return {
    layout: blockingLayoutSchema.parse(scene),
    lens: lensSchema.parse(scene.lens.fixed ? scene.lens : toggleFixedLens(scene)),
  }
}

/**
 * 结合来源节点和前一站位创建衔接镜头。
 * @example const next = continuedShot(project, boardId, source)
 */
export const continuedShot = (
  project: Project,
  boardId: string | undefined,
  source: BlockingCard | CameraCard,
) => {
  const board = findCanvasBoard(project, boardId)
  if (!board) return
  const id =
    source.kind === 'camera' && source.blocking && 'sourceCardId' in source.blocking
      ? source.blocking.sourceCardId
      : source.id
  const previous = source.kind === 'blocking' ? source : board.items.find((item) => item.id === id)
  if (previous?.kind !== 'blocking') return
  const cameras = source.kind === 'camera' ? [source] : linkedStageCameras(project, boardId, id)
  if (cameras.length > 1) {
    throw new UserIssue('有多个取景，请在想沿用的 3D 镜头上点「接下一格」')
  }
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

/**
 * 为灰模创建初始站位，复用已有镜头时校验场景标识。
 * @example const start = stageStart(model)
 */
export const stageStart = (model: StageModel, scene?: CameraScene) => {
  if (scene) {
    if (scene.stage?.modelId !== model.id) {
      throw new UserIssue('此镜头已换用其他场景')
    }
    return copyShot(scene)
  }
  const stage = placeStage(model)
  return { layout: { ...cameraSetup('single'), stage }, lens: locationLens(stage.span) }
}
