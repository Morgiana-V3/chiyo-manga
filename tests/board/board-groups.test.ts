import { randomUUID } from 'node:crypto'
import test from 'node:test'
import assert from 'node:assert/strict'

import { applyAction } from '@/shared/actions'
import {
  actionSchema,
  createProject,
  projectSchema,
  validateProject,
  type Project,
} from '@/shared/model'

const apply = (project: Project, action: unknown) => {
  return applyAction({ input: project, action: actionSchema.parse(action) })
}
const createGroup = (x = 0, id = randomUUID(), memberIds: string[] = []) => {
  return {
    type: 'board.group',
    edit: {
      kind: 'create',
      group: { id, title: '分组', x, y: 0, width: 320, height: 200, memberIds },
    },
  }
}
const text = (x: number, y = 40, width = 100) => {
  return { kind: 'text', id: randomUUID(), text: '文字', x, y, width, height: 100, z: 0 }
}
const add = (project: Project, item: ReturnType<typeof text>) => {
  return apply(project, { type: 'board.item.add', item })
}
test('拖入按中心点命中，批量拖入使用同一份边界，拖出保留空分组', () => {
  const initial = apply(createProject(), createGroup())
  const a = text(200, 70, 220)
  const b = text(295, 15)
  const updated = apply(initial, {
    type: 'board.edit',
    actions: [a, b].map((item) => ({ type: 'board.item.add', item })),
  })
  const group = updated.board!.groups![0]
  assert.deepEqual(group.memberIds, [a.id])
  assert.equal(group.width, 436)
  assert.equal(initial.board!.groups![0].width, 320)
  const out = apply(updated, { type: 'board.item.update', id: a.id, patch: { x: 600 } })
  assert.deepEqual(out.board!.groups![0].memberIds, [])
  assert.equal(out.board!.items.length, 2)
})
test('组移动同一事务平移全部成员，调整大小不裁切，取消分组只移除外框', () => {
  const a = text(20)
  const b = text(150)
  const id = randomUUID()
  const grouped = apply(add(add(createProject(), a), b), createGroup(0, id, [a.id, b.id]))
  const current = apply(grouped, {
    type: 'board.group',
    edit: { kind: 'move', id, dx: 380, dy: 110 },
  })
  const restored = projectSchema.parse(JSON.parse(JSON.stringify(current)))
  validateProject(restored)
  assert.deepEqual(
    restored.board!.items.map((i) => i.x),
    [400, 530],
  )
  assert.deepEqual(restored.board!.groups![0].memberIds, [a.id, b.id])
  const resized = apply(restored, {
    type: 'board.group',
    edit: { kind: 'resize', id, bounds: { x: 380, y: 110, width: 80, height: 80 } },
  })
  assert.equal(resized.board!.groups![0].width, 266)
  const ungrouped = apply(resized, { type: 'board.group', edit: { kind: 'remove', id } })
  assert.deepEqual(ungrouped.board!.groups, [])
  assert.deepEqual(ungrouped.board!.items, restored.board!.items)
})
test('重叠优先最后一个组，跨组移动及删除清理旧成员，锁定成员阻止整组移动', () => {
  const content = text(50)
  const first = apply(createProject(), createGroup())
  const second = add(apply(first, createGroup(40)), content)
  const groups = second.board!.groups!
  assert.deepEqual(groups[0].memberIds, [])
  assert.deepEqual(groups[1].memberIds, [content.id])
  const locked = apply(second, {
    type: 'board.item.update',
    id: content.id,
    patch: { locked: true },
  })
  assert.throws(
    () =>
      apply(locked, {
        type: 'board.group',
        edit: { kind: 'move', id: groups[1].id, dx: 40, dy: 50 },
      }),
    /解锁/,
  )
  const moved = apply(second, { type: 'board.item.update', id: content.id, patch: { x: -30 } })
  assert.deepEqual(moved.board!.groups![0].memberIds, [content.id])
  assert.deepEqual(moved.board!.groups![1].memberIds, [])
  const removed = apply(moved, { type: 'board.item.remove', id: content.id })
  assert.deepEqual(removed.board!.groups![0].memberIds, [])
})
