import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ProjectStore } from '@/main/module/project'
import { bindingEdge, bookSpreads, defaultBinding } from '@/shared/book/book-spreads'
import { createProject, projectSchema } from '@/shared/model'
import { applyAction } from '@/shared/actions'

test('右装首页独占左页，翻页后从右侧读起；左装镜像，末页空位只用于显示', () => {
  assert.deepEqual(bookSpreads(4, defaultBinding), [
    [0, null],
    [2, 1],
    [null, 3],
  ])
  assert.deepEqual(bookSpreads(3, { direction: 'ltr', firstPageSingle: false }), [
    [0, 1],
    [2, null],
  ])
  for (const direction of ['rtl', 'ltr'] as const) {
    for (const isFirstPageSingle of [true, false]) {
      for (let count = 1; count <= 100; count++) {
        const pairs = bookSpreads(count, { direction, firstPageSingle: isFirstPageSingle })
        const order = pairs
          .flatMap((pair) => (direction === 'rtl' ? [...pair].reverse() : pair))
          .filter((x) => x !== null)
        assert.deepEqual(
          order,
          Array.from({ length: count }, (_, i) => i),
        )
      }
    }
  }
})
test('旧作品无装订字段，保存方向只修改作品装订参数', () => {
  const old = createProject()
  const binding = { direction: 'ltr' as const, firstPageSingle: false }
  assert.equal(projectSchema.parse(old).binding, undefined)
  const p = applyAction({ input: old, action: { type: 'project.binding', binding } })
  assert.deepEqual(projectSchema.parse(p).binding, binding)
  assert.deepEqual(p.pages, old.pages)
})

test('装订边与正式页序一致，备选页跳过；双页在目标画布成组放置、撤销和重做', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-spread-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  for (const direction of ['rtl', 'ltr'] as const) {
    for (const isFirstPageSingle of [true, false]) {
      const project = createProject()
      project.binding = { direction, firstPageSingle: isFirstPageSingle }
      const [p1, p2, p3] = [project.pages[0], createProject().pages[0], createProject().pages[0]]
      const alt = { ...createProject().pages[0], adopted: false }
      project.pages = [p1, alt, p2, p3]
      const isFirstOnLeft = (direction === 'rtl') === isFirstPageSingle
      assert.deepEqual(
        [p1, p2, p3, alt].map((p) => bindingEdge(project, p.id)),
        isFirstOnLeft
          ? ['right', 'left', 'right', undefined]
          : ['left', 'right', 'left', undefined],
      )
      const [first, second] = isFirstPageSingle ? [p2, p3] : [p1, p2]
      const [left, right] = direction === 'rtl' ? [second, first] : [first, second]
      const boardId = crypto.randomUUID()
      const blocker = {
        id: crypto.randomUUID(),
        kind: 'text' as const,
        text: '保留',
        x: 30,
        y: 20,
        width: 500,
        height: 450,
        z: 1,
      }
      const card = {
        id: crypto.randomUUID(),
        kind: 'page' as const,
        pageId: left.id,
        x: 700,
        y: 700,
        width: 400,
        height: 225,
        z: 2,
      }
      project.boards = [{ id: boardId, name: '工作画布', items: [blocker, card] }]
      project.board = { items: [{ ...card, id: crypto.randomUUID(), pageId: right.id }] }
      store.replace({ project })
      const execute = (action: unknown) =>
        store.execute({
          input: action,
          expectedRevision: store.project.revision,
          operationId: crypto.randomUUID(),
        })
      execute({
        type: 'board.place-spread',
        boardId,
        pageIds: [left.id, right.id],
        newItemIds: [crypto.randomUUID(), crypto.randomUUID()],
      })
      const placed = structuredClone(store.project.boards![0].items)
      const [kept, l, r] = placed
      assert.deepEqual(kept, blocker)
      assert.equal(l.id, card.id)
      assert.ok(l.kind === 'page' && l.pageId === left.id)
      assert.equal(l.width, card.width)
      assert.equal(l.x + Math.min(l.width, (l.height * left.width) / left.height), r.x)
      assert.equal(l.y, r.y)
      assert.ok(l.x >= blocker.x + blocker.width)
      assert.deepEqual(store.project.board, project.board)
      execute({ type: 'history.undo' })
      assert.deepEqual(store.project.boards, project.boards)
      execute({ type: 'history.redo' })
      assert.deepEqual(store.project.boards![0].items, placed)
    }
  }
})
