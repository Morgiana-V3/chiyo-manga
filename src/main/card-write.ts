import { createHash } from 'node:crypto'
import { z } from 'zod'
import { findCanvasBoard } from '../shared/board'
import type { ProjectStore } from './project-store'
import { canvasActions, operation } from './workspace-operations'

export const uuid = z.string().uuid()
export const board = {
  board_id: uuid.optional().describe('命名画布 ID，主画布省略。所有卡片必须位于同一画布。'),
}
export const cardWrite = {
  ...board,
  expected_revision: z.number().int().nonnegative(),
  operation_id: uuid.describe('本次操作的唯一 UUID。结果未知时用 chiyo_get_operation 核对。'),
}

export function writeCard<
  T extends {
    expected_revision: number
    operation_id: string
    board_id?: string
    targetCardId?: string
    id?: string
  },
>(store: ProjectStore, type: string, args: T, show: () => void) {
  if (store.editing) throw new Error('用户正在输入或拖动画布，请等待编辑结束后读取新上下文')
  if (store.busy) throw new Error('正在执行，请等待完成')
  const { expected_revision, operation_id, board_id, targetCardId, ...values } = args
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
    else throw new Error('没有可执行的卡片操作')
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
