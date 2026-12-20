/** 解析镜头检查请求，按选定机位提取投影信息、对比镜头和预览图。 */
import sharp from 'sharp'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { cameraScene, findCanvasBoard, type BoardElement } from '@/shared/board/element'
import { analyzeCamera } from '@/shared/camera/camera-analysis'
import { renderStudio, studioLabels } from '@/shared/camera/camera-render'
import { planLens, type CameraScene } from '@/shared/camera/camera-stage'
import { bindStage } from '@/shared/stage/stage-model'
import type { Project } from '@/shared/model'

import { comparison, shotOptions, sceneService } from './scene-operations'

const cardId = z.string().uuid().describe('当前画布的镜头 ID，也可传站位图 ID 以默认镜头试拍。')
export const shotQuery = z.strictObject({
  id: cardId,
  compareTo: cardId
    .optional()
    .describe('指定上一镜头或站位图 ID。省略时试拍对比原机位，已续格的镜头对比上一格的唯一镜头。'),
  ...comparison,
  ...shotOptions,
})
export const previewQuery = shotQuery.extend({
  edge: z.number().int().min(160).max(1600).optional().describe('PNG 最长边像素，默认 640。'),
  labels: z.boolean().optional().describe('显示可放下的人物编号和阻挡物字母，默认开启。'),
})
export const cameraInspection = z.discriminatedUnion('type', [
  shotQuery.extend({ type: z.literal('camera.preview') }),
  shotQuery.extend({ type: z.literal('camera.analyze') }),
])

/**
 * 按指定边长渲染镜头，返回像素尺寸和 Base64 编码的 PNG。
 * @example await cameraPng({ scene, edge: 768, hasLabels: false })
 */
export const cameraPng = async ({
  scene,
  edge = 640,
  hasLabels = true,
}: {
  scene: CameraScene
  edge?: number
  hasLabels?: boolean
}) => {
  const frame = renderStudio(scene, edge)
  const { width, height, pixels } = frame
  const image = sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } })
  if (hasLabels) {
    const marks = studioLabels(scene, frame, (label, size) => size * 0.62 * label.length)
    if (marks.length) {
      // 标识只允许数字槽位与 A 到 Z 的障碍物编号。
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        width +
        '" height="' +
        height +
        '">' +
        marks
          .map(
            ({ label, x, y, size, color }) =>
              '<text text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="700" font-size="' +
              size +
              '" fill="' +
              color +
              '" x="' +
              x +
              '" y="' +
              (y + size * 0.35) +
              '">' +
              label +
              '</text>',
          )
          .join('') +
        '</svg>'
      image.composite([{ input: Buffer.from(svg) }])
    }
  }
  return { width, height, data: (await image.png().toBuffer()).toString('base64') }
}

// 同一站位可以关联多个机位。只有当前画布上存在唯一候选时才能推断上一镜。
const priorShot = (items: BoardElement[], id: string) => {
  const item = items.find((card) => card.id === id)
  if (item?.kind === 'blocking' && item.previous) {
    const previous = item.previous
    if ('snapshot' in previous)
      return {
        source: 'previous_snapshot',
        snapshot: { ...previous.snapshot, lens: planLens(previous.snapshot) },
      }
    if (items.some((card) => card.id === previous.sourceCardId && card.kind === 'blocking'))
      return { source: 'previous_plan', id: previous.sourceCardId }
  }
  if (item?.kind !== 'camera' || !item.blocking || !('sourceCardId' in item.blocking)) return
  const planId = item.blocking.sourceCardId
  const plan = items.find((card) => card.id === planId)
  if (plan?.kind !== 'blocking' || !plan.previous || !('sourceCardId' in plan.previous)) return
  const previousId = plan.previous.sourceCardId
  if (!items.some((card) => card.kind === 'blocking' && card.id === previousId)) return
  const candidates = items
    .filter(
      (card) =>
        card.kind === 'camera' &&
        card.blocking &&
        'sourceCardId' in card.blocking &&
        card.blocking.sourceCardId === previousId,
    )
    .map((card) => card.id)
  if (candidates.length === 1) return { source: 'previous_camera', id: candidates[0] }
  if (candidates.length > 1) return { source: 'ambiguous', candidates }
}

/**
 * 按画布和查询条件核对镜头数据。
 * @example inspectShot(project, boardId, query)
 */
export const inspectShot = (
  project: Project,
  boardId: string | undefined,
  query: z.infer<typeof shotQuery>,
) => {
  const items = findCanvasBoard(project, boardId)?.items ?? []
  const frame = (id: string): CameraScene => {
    const item = items.find((candidate) => candidate.id === id)
    if (item?.kind === 'camera') return cameraScene(project, item)
    if (item?.kind === 'blocking')
      return bindStage({ ...item.layout, lens: planLens(item.layout) }, project)
    throw new UserIssue('需要当前画布上的镜头或站位图')
  }
  const base = frame(query.id)
  const isTrial = !!query.preset || !!Object.keys(query.lens ?? {}).length
  const scene = isTrial ? { ...base, lens: sceneService.adjustLens(base, query) } : base
  const inferred = !query.compareTo && !isTrial ? priorShot(items, query.id) : undefined
  const compareTo = query.compareTo ?? (isTrial ? query.id : inferred?.id)
  let comparisonSource = inferred?.source
  if (query.compareTo) {
    comparisonSource = 'explicit'
  } else if (isTrial) {
    comparisonSource = 'trial'
  }
  const analysis = analyzeCamera(
    scene,
    compareTo ? frame(compareTo) : inferred?.snapshot && bindStage(inferred.snapshot, project),
    query.pair,
  )
  return {
    scene,
    report: {
      id: query.id,
      revision: project.revision,
      trial: isTrial,
      compareTo,
      comparisonSource,
      candidates: inferred?.candidates,
      ...analysis,
    },
  }
}
