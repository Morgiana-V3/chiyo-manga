import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, makeLayer } from '../src/shared/model'
import { applyAction } from '../src/shared/actions'
test('跨页补画前后插页、旧调用追加、重排后仍选中原图层，失效锚点原子拒绝', () => {
  let p = createProject()
  const first = p.pages[0]
  const second = { ...first, id: crypto.randomUUID(), name: '后页' }
  p = applyAction(p, { type: 'page.add', page: second })
  const newPage = { ...first, id: crypto.randomUUID(), name: '序页' }
  p = applyAction(p, { type: 'page.add', page: newPage, anchor: { id: first.id, side: 'before' } })
  assert.deepEqual(
    p.pages.map((a) => a.id),
    [newPage.id, first.id, second.id],
  )
  const layer = makeLayer('text', { text: '来了来了。' })
  p = applyAction(p, { type: 'layer.add', layer })
  const moved = applyAction(p, {
    type: 'page.move',
    id: newPage.id,
    anchor: { id: second.id, side: 'after' },
  })
  assert.deepEqual(
    moved.pages.map((a) => a.id),
    [first.id, second.id, newPage.id],
  )
  assert.equal(moved.activePageId, newPage.id)
  assert.equal(moved.selectedId, layer.id)
  assert.deepEqual(moved.pages[2], p.pages[0])
  for (const id of [newPage.id, crypto.randomUUID()]) {
    assert.throws(() =>
      applyAction(p, { type: 'page.move', id: newPage.id, anchor: { id, side: 'before' } }),
    )
  }
  assert.throws(() =>
    applyAction(p, {
      type: 'page.add',
      page: second,
      anchor: { id: crypto.randomUUID(), side: 'after' },
    }),
  )
  assert.deepEqual(
    p.pages.map((a) => a.id),
    [newPage.id, first.id, second.id],
  )
})
