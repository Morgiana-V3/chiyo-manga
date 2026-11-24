import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bookSpreads, defaultBinding } from '../src/shared/book-spreads'
import { createProject, projectSchema } from '../src/shared/model'
import { applyAction } from '../src/shared/actions'
test('右装首页独占左页，翻页后从右侧读起；左装镜像，末页空位只用于显示', () => {
  assert.deepEqual(bookSpreads(4, defaultBinding), [
    [0, null],
    [2, 1],
    [null, 3],
  ])
  assert.deepEqual(bookSpreads(3, { direction: 'ltr', firstSingle: false }), [
    [0, 1],
    [2, null],
  ])
  for (const direction of ['rtl', 'ltr'] as const)
    for (const firstSingle of [true, false])
      for (let count = 1; count <= 100; count++) {
        const pairs = bookSpreads(count, { direction, firstSingle })
        const order = pairs
          .flatMap((pair) => (direction === 'rtl' ? [...pair].reverse() : pair))
          .filter((x) => x !== null)
        assert.deepEqual(
          order,
          Array.from({ length: count }, (_, i) => i),
        )
      }
})
test('旧作品无装订字段，保存方向只修改作品装订参数', () => {
  const old = createProject()
  const binding = { direction: 'ltr' as const, firstSingle: false }
  assert.equal(projectSchema.parse(old).binding, undefined)
  const p = applyAction(old, { type: 'project.binding', binding })
  assert.deepEqual(projectSchema.parse(p).binding, binding)
  assert.deepEqual(p.pages, old.pages)
})
