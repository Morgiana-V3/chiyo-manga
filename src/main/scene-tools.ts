import { createHash } from 'node:crypto'
import { z } from 'zod'
import { findCanvasBoard, resolveBlocking } from '../shared/board'
import { motionDescription } from '../shared/scene-motion'
import type { ProjectStore } from './project-store'
import { sceneInputs } from './scene-operations'
import { cameraPng, inspectShot, previewQuery, shotQuery } from './scene-inspection'
import { canvasActions, operation } from './workspace-operations'

const uuid = z.string().uuid()
const board = {
  board_id: uuid.optional().describe('命名画布 ID，主画布省略。所有卡片必须位于同一画布。'),
}
const write = {
  ...board,
  expected_revision: z.number().int().nonnegative(),
  operation_id: uuid.describe('本次操作的唯一 UUID。结果未知时用 chiyo_get_operation 核对。'),
  targetCardId: uuid
    .optional()
    .describe('可选的 V5 或 GPT 生图节点，同步接线，不覆盖已有来源，不触发生图。'),
}
const input = sceneInputs(uuid)
export const sceneSchemas = {
  chiyo_blocking_create: input['blocking.create'].extend(write),
  chiyo_blocking_update: input['blocking.update'].extend(write),
  chiyo_blocking_continue: input['blocking.continue'].extend(write),
  chiyo_camera_create: input['camera.create'].extend(write),
  chiyo_camera_adjust: input['camera.adjust'].extend(write),
  chiyo_camera_preview: previewQuery.extend(board),
  chiyo_camera_analyze: shotQuery.extend(board),
}
type SceneTool = keyof typeof sceneSchemas
export const sceneDescriptions: Record<SceneTool, string> = {
  chiyo_blocking_create:
    '创建站位图，设置人物落点、朝向和矩形阻挡物。返回 id 供续格、取景或连线。省略人物时使用相向双人。',
  chiyo_blocking_update:
    '按站位图 id 调整机位边、人物和阻挡物。按 slot 或 id 增量合并，删除用 removeActors、removeObstacles。连接的镜头会跟随。',
  chiyo_blocking_continue:
    '从 sourceCardId 站位图新建下一格并保留对照连线，只需提交变化的字段。保留人物编号，返回新格 id 和走位变化。原格不变。',
  chiyo_camera_create:
    '新建 3D 镜头。传 sourceCardId 跟随站位图，或用 setup 独立试拍。可设角度、景别、焦距与画幅，返回镜头 id。',
  chiyo_camera_adjust:
    '按镜头 id 修改部分 lens、应用预设或更换站位来源。过肩和反打用 shoulder、reverse，环绕半周用 opposite。',
  chiyo_camera_preview:
    '只读取景，返回带透视和遮挡的实际简图 PNG 与构图数据。可传 preset、lens 临时试拍，不写入工程或调用生图。',
  chiyo_camera_analyze:
    '只读分析镜头或站位图中的人物位置、朝向、遮挡和视线。续格自动对比上一格唯一的镜头，多个候选传 compareTo。可用 preset、lens 试拍对照。',
}
export function isSceneTool(name: string): name is SceneTool {
  return Object.hasOwn(sceneSchemas, name)
}
export const readOnlySceneTools = ['chiyo_camera_preview', 'chiyo_camera_analyze']

const commands = {
  chiyo_blocking_create: 'blocking.create',
  chiyo_blocking_update: 'blocking.update',
  chiyo_blocking_continue: 'blocking.continue',
  chiyo_camera_create: 'camera.create',
  chiyo_camera_adjust: 'camera.adjust',
} as const

function asText(value: unknown) {
  return { type: 'text', text: JSON.stringify(value) }
}

export async function runSceneTool(
  store: ProjectStore,
  name: SceneTool,
  args: unknown,
  show: () => void,
) {
  if (name === 'chiyo_camera_preview' || name === 'chiyo_camera_analyze') {
    const query: z.infer<typeof sceneSchemas.chiyo_camera_preview> = sceneSchemas[name].parse(args)
    const { scene, report } = inspectShot(store.project, query.board_id, query)
    if (name === 'chiyo_camera_analyze') return { content: [asText(report)] }
    const { width, height, data } = await cameraPng(scene, query.edge, query.labels)
    return {
      content: [
        asText({ ...report, width, height }),
        { type: 'image', mimeType: 'image/png', data },
      ],
    }
  }
  if (store.editing) throw new Error('用户正在输入或拖动画布，请等待编辑结束后读取新上下文')
  if (store.busy) throw new Error('正在执行，请等待完成')
  const { expected_revision, operation_id, board_id, targetCardId, ...values } =
    sceneSchemas[name].parse(args)
  const type = commands[name]
  // Replay the original request before allocating ids, choosing a free position,
  // or merging patches into a scene which may already have been edited again.
  const requestHash = createHash('sha256')
    .update(JSON.stringify({ type, board_id, targetCardId, values }))
    .digest('hex')
  const old = store.operations.get(operation_id)
  let id: string
  if (old) {
    if (old.tool?.requestHash !== requestHash) throw new Error('操作编号已用于不同内容')
    id = old.tool.cardId
  } else {
    if (store.project.revision !== expected_revision)
      throw new Error('页面已变化，请读取最新页面后重试')
    const existing = 'id' in values ? values.id : undefined
    const commandsToApply = [
      operation.parse({ type, ...values, ...(!existing && { ref: 'scene' }) }),
    ]
    if (targetCardId)
      commandsToApply.push({
        type: 'reference.bind',
        mode: 'blocking',
        sourceCardId: existing ?? 'scene',
        targetRefOrId: targetCardId,
      })
    const actions = canvasActions(store.project, commandsToApply, board_id)
    const first = actions[0]
    if (first?.type === 'board.item.add') id = first.item.id
    else if (first?.type === 'board.item.update') id = first.id
    else throw new Error('没有可执行的站位或镜头操作')
    show()
    store.execute(
      { type: 'board.edit', boardId: board_id, actions },
      expected_revision,
      operation_id,
      '外部 Agent',
      { requestHash, cardId: id },
    )
  }
  const node = findCanvasBoard(store.project, board_id)?.items.find((item) => item.id === id)
  const previous = node?.kind === 'blocking' && resolveBlocking(store.project, node.previous)
  const movement =
    node?.kind === 'blocking' && previous ? motionDescription(previous, node.layout) : undefined
  return {
    content: [
      asText({
        id,
        operation_id,
        board_id,
        targetCardId,
        revision: store.project.revision,
        applied_revision: old?.revision ?? store.project.revision,
        replayed: !!old,
        node: node ?? null,
        movement,
      }),
    ],
  }
}
