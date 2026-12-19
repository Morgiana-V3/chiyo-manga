import sharp from 'sharp'
import { z } from 'zod'
import { cameraScene, findCanvasBoard, type BoardElement } from '../shared/board'
import { analyzeCamera } from '../shared/camera-analysis'
import { renderStudio, studioLabels } from '../shared/camera-render'
import { planLens, type CameraScene } from '../shared/camera-stage'
import { bindStage } from '../shared/stage-model'
import type { Project } from '../shared/model'
import { adjustLens, comparison, shotOptions } from './scene-operations'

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

export async function cameraPng(scene: CameraScene, edge = 640, labels = true) {
  const frame = renderStudio(scene, edge)
  const { width, height, pixels } = frame
  const image = sharp(Buffer.from(pixels.buffer), { raw: { width, height, channels: 4 } })
  if (labels) {
    const marks = studioLabels(scene, frame, (label, size) => size * 0.62 * label.length)
    if (marks.length) {
      // Labels come only from numeric slots and A–Z obstacle ids.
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

// A plan can feed several different cameras. Only infer an earlier camera
// when there is exactly one candidate on this board.
function priorShot(items: BoardElement[], id: string) {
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

export function inspectShot(
  project: Project,
  boardId: string | undefined,
  query: z.infer<typeof shotQuery>,
) {
  const items = findCanvasBoard(project, boardId)?.items ?? []
  function frame(id: string): CameraScene {
    const item = items.find((candidate) => candidate.id === id)
    if (item?.kind === 'camera') return cameraScene(project, item)
    if (item?.kind === 'blocking')
      return bindStage({ ...item.layout, lens: planLens(item.layout) }, project)
    throw new Error('需要当前画布上的镜头或站位图')
  }
  const base = frame(query.id)
  const trial = !!query.preset || !!Object.keys(query.lens ?? {}).length
  const scene = trial ? { ...base, lens: adjustLens(base, query) } : base
  const inferred = !query.compareTo && !trial ? priorShot(items, query.id) : undefined
  const compareTo = query.compareTo ?? (trial ? query.id : inferred?.id)
  let comparisonSource = inferred?.source
  if (query.compareTo) comparisonSource = 'explicit'
  else if (trial) comparisonSource = 'trial'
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
      trial,
      compareTo,
      comparisonSource,
      candidates: inferred?.candidates,
      ...analysis,
    },
  }
}
