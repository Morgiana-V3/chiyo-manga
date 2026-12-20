/** 根据外部 Agent 的查询范围提供画布上下文，预检变更提案并给出动作摘要。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { actionSchema, boardEditStepSchema, type Action } from '@/shared/model'
import { applyAction } from '@/shared/actions'
import { canvasFocusSchema, type CanvasFocus } from '@/shared/agent/workspace-agent'
import {
  boardItems,
  canvasSummary,
  canvasVocabulary,
  inspectCanvasItem,
  renderPreview,
  canvasActions,
  operation,
} from '@/main/module/canvas'
import type { ProjectStore } from '@/main/module/project'

const uuid = z.string().uuid()
const boardId = uuid.nullable().describe('主画布填 null，其他画布填画布 UUID。')
export const getCanvasSchema = z.strictObject({
  board_id: boardId.optional().describe('省略跟随前台。主画布填 null，其他画布填 UUID。'),
  item_ids: z
    .array(uuid)
    .max(12)
    .optional()
    .describe('需要细节的节点 ID，省略取编辑中和当前选中节点，空数组只取清单。'),
  include_preview: z.boolean().optional().describe('一并取最多四个节点的实际预览，默认关闭。'),
})
export const planCanvasSchema = z.strictObject({
  board_id: boardId,
  expected_project_id: uuid,
  expected_session: z.number().int().nonnegative(),
  expected_revision: z.number().int().nonnegative(),
  operations: z.array(operation).min(1).max(60),
  mode: z
    .enum(['validate', 'propose'])
    .optional()
    .describe('默认 validate 仅预检。propose 将方案发到前台，需提供 title 和 reason。'),
  title: z.string().trim().min(1).max(200).optional(),
  reason: z.string().trim().min(1).max(10000).optional(),
})
export const describeActionSchema = z.strictObject({
  family: z
    .enum(['action', 'canvas'])
    .optional()
    .describe('默认 action 为底层动作。canvas 为画布 AI 操作。'),
  type: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('省略返回类型目录。指定完整类型时返回其参数 JSON Schema。'),
})

// 工具摘要取自实际动作判别字段，执行时仍用完整联合类型校验每次调用。
const names = actionSchema.options.map((entry) => entry.shape.type.value)
const commands = operation.options.map((entry) => entry.shape.type.value)
const steps = boardEditStepSchema.options.map((entry) => entry.shape.type.value)
export const compactAction = z
  .looseObject({ type: z.enum(names) })
  .describe('完整参数见 chiyo_describe_action，family=action。')
const compactOperation = z
  .looseObject({ type: z.enum(commands) })
  .describe('完整参数见 chiyo_describe_action，family=canvas。')
export const planListing = planCanvasSchema.extend({
  operations: z.array(compactOperation).min(1).max(60),
})
const compactBatch = z.object({
  type: z.literal('board.edit'),
  boardId: uuid.optional(),
  actions: z
    .array(z.looseObject({ type: z.enum(steps) }))
    .min(1)
    .max(120)
    .describe('各子步骤用 family=action 查询，不可再嵌套 board.edit。'),
})

/**
 * 查询可用操作名称或指定动作的参数定义。
 * @example canvasService.describeAction(query)
 */
const describeAction = (query: z.infer<typeof describeActionSchema>) => {
  const { family = 'action', type } = query
  if (!type) return { family, types: family === 'canvas' ? commands : names }
  const schema =
    family === 'canvas'
      ? operation.options.find((entry) => entry.shape.type.value === type)
      : actionSchema.options.find((entry) => entry.shape.type.value === type)
  if (!schema) {
    throw new UserIssue('未知操作类型，请先省略 type 查询该 family 的可用类型', 'INVALID_INPUT')
  }
  const inputSchema = z.toJSONSchema(
    family === 'action' && type === 'board.edit' ? compactBatch : schema,
    { io: 'input' },
  )
  return { family, type, inputSchema }
}

export type ReadFocus = () => Promise<CanvasFocus | undefined>

/**
 * 读取画布上下文，按请求附加选中项和预览图。
 * @example await canvasService.getCanvas({ store, query, readFocus, renderPage })
 */
const getCanvas = async ({
  store,
  query,
  readFocus,
  renderPage,
}: {
  store: ProjectStore
  query: z.infer<typeof getCanvasSchema>
  readFocus: ReadFocus
  renderPage: (pageId: string) => Promise<string>
}) => {
  const project = store.project
  const revision = project.revision
  const documentSession = store.projectSession
  const verify = () => {
    if (store.projectSession !== documentSession || store.project.revision !== revision) {
      throw new UserIssue('读取期间工程已变化，请重新获取画布', 'PROJECT_CHANGED')
    }
  }
  const focus = canvasFocusSchema.optional().parse(await readFocus())
  verify()
  if (
    focus &&
    (focus.projectId !== project.id ||
      focus.revision !== revision ||
      (focus.documentSession !== undefined && focus.documentSession !== documentSession))
  ) {
    throw new UserIssue('前台正在切换工程或同步版本，请稍后重新获取画布', 'PROJECT_CHANGED')
  }
  const header = {
    projectId: project.id,
    projectName: project.name,
    revision,
    documentSession,
    busy: store.isBusy,
    editing: store.isEditing,
    view: focus?.kind ?? 'unavailable',
    activeBoardId: focus?.kind === 'board' ? (focus.boardId ?? null) : undefined,
    boards: [
      { id: null, name: project.board?.name ?? '画布 1' },
      ...(project.boards ?? []).map(({ id, name }) => ({ id, name })),
    ],
    vocabulary: canvasVocabulary,
  }
  if (query.board_id === undefined && focus?.kind !== 'board') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            ...header,
            canvas: null,
            reason: '前台未显示画布，请先选择画布或显式提供 board_id。',
          }),
        },
      ],
    }
  }
  const id = query.board_id === undefined ? focus?.boardId : (query.board_id ?? undefined)
  const isActive = focus?.kind === 'board' && focus.boardId === id
  const canvas = canvasSummary(project, id, isActive ? focus : undefined)
  const selected = [
    ...new Set([
      ...(canvas.editing ? [canvas.editing.itemId] : []),
      ...(canvas.selection ? [canvas.selection] : []),
      ...canvas.selectedIds,
    ]),
  ]
  const ids = query.item_ids
    ? [...new Set(query.item_ids)]
    : selected.slice(0, query.include_preview ? 4 : 12)
  if (query.include_preview && ids.length > 4) {
    throw new UserIssue('一次最多预览四个节点，请缩小 item_ids', 'INVALID_INPUT')
  }
  const items = boardItems(project, id)
  const details = []
  const images: { type: 'image'; mimeType: string; data: string }[] = []
  for (const itemId of ids) {
    const item = items.find((i) => i.id === itemId)
    if (!item) {
      throw new UserIssue('节点不在指定画布，请使用 item.id，不要传 pageId 或图层 ID')
    }
    const { source, detail } = inspectCanvasItem(item, project, id)
    if (!query.include_preview) {
      details.push(detail)
      continue
    }
    const preview = await renderPreview({ item: source ?? item, store, project, renderPage })
    verify()
    const match = preview?.image_url.url.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/)
    const previewIndex = match ? images.length : undefined
    if (match) {
      images.push({ type: 'image', mimeType: match[1], data: match[2] })
    }
    details.push({ ...detail, hasPreview: !!match, previewIndex })
  }
  verify()
  const report = {
    ...header,
    canvas,
    details,
    moreSelected: !query.item_ids && selected.length > ids.length,
  }
  return { content: [{ type: 'text', text: JSON.stringify(report) }, ...images] }
}

/**
 * 检查画布操作所依赖的工程版本并准备执行方案。
 * @example canvasService.planCanvas(store, query, show)
 */
const planCanvas = (
  store: ProjectStore,
  query: z.infer<typeof planCanvasSchema>,
  show: () => void,
) => {
  const project = store.project
  if (store.isBusy || store.isEditing) {
    throw new UserIssue('正在执行或手动编辑，请完成后重新读取画布', 'WORKSPACE_BUSY')
  }
  if (
    project.id !== query.expected_project_id ||
    store.projectSession !== query.expected_session ||
    project.revision !== query.expected_revision
  ) {
    throw new UserIssue('工程、会话或版本已变化，请重新获取画布', 'PROJECT_CHANGED')
  }
  const boardId = query.board_id ?? undefined
  boardItems(project, boardId)
  const { mode = 'validate', title, reason } = query
  if (mode === 'propose' && (!title || !reason)) {
    throw new UserIssue('提交前台方案需要 title 和 reason')
  }
  if (
    query.operations.some(
      (op) => op.type === 'review.update' && op.checks?.some((row) => row.status !== 'pending'),
    )
  ) {
    throw new UserIssue(
      '请先通过 chiyo_review_inspect 核对实图，再用 chiyo_review_update 提交验收结论',
    )
  }
  const actions = canvasActions({
    project,
    operations: query.operations,
    boardId,
    inspectedPages: new Set(),
  })
  if (!actions.length) {
    throw new UserIssue('操作没有产生可应用的变化')
  }
  const action: Action = actionSchema.parse({ type: 'board.edit', boardId, actions })
  if (mode === 'propose' && title && reason) {
    const proposal = store.propose({ title, reason, actions: [action], revision: project.revision })
    show()
    return {
      mode,
      proposalId: proposal.id,
      status: proposal.status,
      revision: proposal.revision,
      steps: actions.length,
    }
  }
  const candidate = applyAction({
    input: project,
    action,
    updatedAt: project.updatedAt,
    reviewer: 'ai',
  })
  const before = canvasSummary(project, boardId)
  const after = canvasSummary(candidate, boardId)
  const prev = new Map(before.items.map((i) => [i.id, JSON.stringify(i)]))
  const removed = before.items
    .filter((i) => !after.items.some((a) => a.id === i.id))
    .map((i) => i.id)
  // 台词或几何数据变化时，图层数量与页面概览可能都保持不变。
  const touched = new Set(
    actions.flatMap((step) => ('pageId' in step && step.pageId ? [step.pageId] : [])),
  )
  const layerChanges = candidate.pages
    .filter((p) => touched.has(p.id))
    .map((page) => {
      const old = project.pages.find((p) => p.id === page.id)
      const original = new Map(old?.layers.map((l) => [l.id, JSON.stringify(l)]))
      const current = new Set(page.layers.map((l) => l.id))
      const modified = page.layers.filter((l) => original.get(l.id) !== JSON.stringify(l))
      const removed = [...original.keys()].filter((id) => !current.has(id))
      return {
        pageId: page.id,
        modified: modified.map(({ id, kind, name }) => ({ id, kind, name })),
        removed,
      }
    })
    .filter((row) => row.modified.length || row.removed.length)
  const changedPages = new Set(layerChanges.map((p) => p.pageId))
  const changed = after.items.filter(
    (i) =>
      prev.get(i.id) !== JSON.stringify(i) ||
      (i.kind === 'page' &&
        'pageId' in i &&
        typeof i.pageId === 'string' &&
        changedPages.has(i.pageId)),
  )
  return {
    mode,
    revision: project.revision,
    steps: actions.map((s) => s.type),
    changed,
    removed,
    layerChanges,
    notice: '预检没有写入。预演中新建元素的 ID 仅用于预览，提交时请继续使用批内引用。',
  }
}

/**
 * 向外部助理提供画布检查和编辑计划。
 * @example await canvasService.getCanvas({ store, query, readFocus, renderPage })
 */
const canvasService = { describeAction, getCanvas, planCanvas }

export { canvasService }
