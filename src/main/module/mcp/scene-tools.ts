/** 注册站位和镜头类 MCP 工具，复用画布的场景检查、试拍及编辑动作。 */
import { z } from 'zod'

import { resolveBlocking } from '@/shared/board/element'
import { motionDescription } from '@/shared/blocking/scene-motion'
import type { ProjectStore } from '@/main/module/project'
import { sceneInputs, cameraPng, inspectShot, previewQuery, shotQuery } from '@/main/module/canvas'

import { uuid, board, cardWrite, writeCard } from './card-write'

const write = {
  ...cardWrite,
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

/**
 * 判断工具名是否属于三维场景编辑。
 * @example isSceneTool(name)
 */
export const isSceneTool = (name: string): name is SceneTool => {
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

const asText = (value: unknown) => {
  return { type: 'text', text: JSON.stringify(value) }
}

/**
 * 将外部工具请求转换为场景布局或镜头操作。
 * @example await runSceneTool({ store, name, args, show })
 */
export const runSceneTool = async ({
  store,
  name,
  args,
  show,
}: {
  store: ProjectStore
  name: SceneTool
  args: unknown
  show: () => void
}) => {
  if (name === 'chiyo_camera_preview' || name === 'chiyo_camera_analyze') {
    const query: z.infer<typeof sceneSchemas.chiyo_camera_preview> = sceneSchemas[name].parse(args)
    const { scene, report } = inspectShot(store.project, query.board_id, query)
    if (name === 'chiyo_camera_analyze') return { content: [asText(report)] }
    const { width, height, data } = await cameraPng({
      scene,
      edge: query.edge,
      hasLabels: query.labels,
    })
    return {
      content: [
        asText({ ...report, width, height }),
        { type: 'image', mimeType: 'image/png', data },
      ],
    }
  }
  const receipt = writeCard({
    store,
    type: commands[name],
    args: sceneSchemas[name].parse(args),
    show,
  })
  const { node } = receipt
  const previous = node?.kind === 'blocking' && resolveBlocking(store.project, node.previous)
  const movement =
    node?.kind === 'blocking' && previous ? motionDescription(previous, node.layout) : undefined
  return {
    content: [
      asText({
        ...receipt,
        movement,
      }),
    ],
  }
}
