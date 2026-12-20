import assert from 'node:assert/strict'
import test from 'node:test'

import { bookNavigation, matchPage } from '@/renderer/src/service/book-navigation'
import { createProject } from '@/shared/model'
import { blankBookPage } from '@/shared/book-spreads'

test('正稿前后翻页跳过备选和跨页第二面，按纸本页码检索能定位跨页任意一侧', () => {
  const project = createProject()
  const cover = project.pages[0]
  const wide = blankBookPage({ paper: cover, start: 2, isSpread: true })
  wide.name = '隧道口'
  wide.variantGroupId = crypto.randomUUID()
  const option = { ...wide, id: crypto.randomUUID(), name: '逆光', adopted: false }
  const last = blankBookPage({ paper: cover, start: 4, isSpread: false })
  project.pages = [cover, wide, option, last]
  const first = bookNavigation(project, cover.id)
  assert.equal(first.rtl, true)
  assert.equal(first.total, 4)
  assert.equal(first.previous, undefined)
  assert.equal(first.next?.label, 'P2–P3')
  const alternate = bookNavigation(project, option.id)
  assert.equal(alternate.current?.official, false)
  assert.equal(alternate.current?.start, 2)
  assert.equal(alternate.previous?.page.id, cover.id)
  assert.equal(alternate.next?.page.id, last.id)
  const spread = bookNavigation(project, wide.id).current!
  for (const query of ['2', 'P3', 'p2', ' 3 ', '隧道']) {
    assert.ok(matchPage(spread, query))
  }
  assert.equal(matchPage(spread, '1'), false)
  assert.equal(matchPage(spread, '4'), false)
  assert.equal(matchPage(alternate.current!, '备选'), true)
  project.binding = { direction: 'ltr', firstPageSingle: true }
  const end = bookNavigation(project, last.id)
  assert.equal(end.rtl, false)
  assert.equal(end.current?.start, 4)
  assert.equal(end.previous?.page.id, wide.id)
  assert.equal(end.next, undefined)
})

test('独立备选没有虚构的页码或相邻页，仍可通过页名查找', () => {
  const project = createProject()
  const spare = blankBookPage({ paper: project.pages[0], start: 2, isSpread: false })
  spare.name = '尾页备选'
  spare.adopted = false
  project.pages.push(spare)
  const nav = bookNavigation(project, spare.id)
  assert.equal(nav.current?.label, '独立备选')
  assert.equal(nav.total, 1)
  assert.equal(nav.next, undefined)
  assert.equal(nav.previous, undefined)
  assert.equal(matchPage(nav.current!, '尾页'), true)
  assert.equal(matchPage(nav.current!, '0'), false)
})
