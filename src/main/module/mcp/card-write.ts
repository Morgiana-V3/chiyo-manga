/** 校验助手指定的画布与卡片，将写入动作提交给当前工程。 */
import { createHash } from 'node:crypto'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { findCanvasBoard } from '@/shared/board/element'
import type { ProjectStore } from '@/main/module/project'
import { canvasActions, operation } from '@/main/module/canvas'

export const uuid = z.string().uuid()
export const board = {
  board_id: uuid.optional().describe('命名画布 ID，主画布省略。所有卡片必须位于同一画布。'),
}
export const cardWrite = {
  ...board,
  expected_revision: z.number().int().nonnegative(),
  operation_id: uuid.describe('本次操作的唯一 UUID。结果未知时用 chiyo_get_operation 核对。'),
}

/**
 * 核对会话及编辑状态后，将外部请求的画布卡片操作提交给工程。
 * @example writeCard({ store, type, args, show })
 */
export const writeCard = <
  T extends {
    expected_revision: number
    operation_id: string
    board_id?: string
    targetCardId?: string
    id?: string
  },
>({
  store,
  type,
  args,
  show,
}: {
  store: ProjectStore
  type: string
  args: T
  show: () => void
}) => {
  if (store.isEditing) {
    throw new UserIssue('用户正在输入或拖动画布，请等待编辑结束后读取新上下文', 'WORKSPACE_BUSY')
  }
  if (store.isBusy) {
    throw new UserIssue('正在执行，请等待完成', 'WORKSPACE_BUSY')
  }
  const { expected_revision, operation_id, board_id, targetCardId, ...values } = args
  // 先查原请求的结果，避免重复分配编号、占用新位置或把旧变更再次合入已经编辑过的场景。
  const requestHash = createHash('sha256')
    .update(JSON.stringify({ type, board_id, targetCardId, values }))
    .digest('hex')
  const old = store.operations.get(operation_id)
  let id: string
  if (old) {
    if (old.tool?.requestHash !== requestHash) {
      throw new UserIssue('操作编号已用于不同内容')
    }
    id = old.tool.cardId
  } else {
    if (store.project.revision !== expected_revision) {
      throw new UserIssue('页面已变化，请读取最新页面后重试', 'PROJECT_CHANGED')
    }
    const existing = 'id' in values ? values.id : undefined
    const commandsToApply = [
      operation.parse({ type, ...values, ...(!existing && { ref: 'scene' }) }),
    ]
    if (targetCardId) {
      commandsToApply.push({
        type: 'reference.bind',
        mode: 'blocking',
        sourceCardId: existing ?? 'scene',
        targetRefOrId: targetCardId,
      })
    }
    const actions = canvasActions({
      project: store.project,
      operations: commandsToApply,
      boardId: board_id,
    })
    const first = actions[0]
    if (first?.type === 'board.item.add') {
      id = first.item.id
    } else if (first?.type === 'board.item.update') {
      id = first.id
    } else {
      throw new UserIssue('没有可执行的卡片操作')
    }
    show()
    store.execute({
      input: { type: 'board.edit', boardId: board_id, actions },
      expectedRevision: expected_revision,
      operationId: operation_id,
      source: '外部 Agent',
      tool: { requestHash, cardId: id },
    })
  }
  const node = findCanvasBoard(store.project, board_id)?.items.find((item) => item.id === id)

  return {
    id,
    operation_id,
    board_id,
    targetCardId,
    revision: store.project.revision,
    applied_revision: old?.revision ?? store.project.revision,
    replayed: !!old,
    node: node ?? null,
  }
}
