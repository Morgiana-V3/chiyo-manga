import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import sharp from 'sharp'

import { linkedPageSequences } from '@/shared/book/linked-pages'
import type { Portal } from '@/shared/board/board-portals'
import { createProject, type Page, type Project, validateProject } from '@/shared/model'
import { duplicateVariant } from '@/shared/book/page-variants'
import { reviewImages } from '@/main/module/canvas'

const example = () => {
  const book = createProject()
  const originals = [book.pages[0], createProject().pages[0], createProject().pages[0]]
  originals[0].spread = true
  book.pages = [...originals]
  const versions = originals.map((page) =>
    duplicateVariant({ project: book, source: page, newPageId: randomUUID() }),
  )
  const size = { x: 16, y: 52, width: 220, height: 330, z: 1 }
  const card = (page: Page) => ({
    ...size,
    id: randomUUID(),
    kind: 'page' as const,
    pageId: page.id,
  })
  const center = card(versions[1])
  const bookend = (index: number, x: number) => {
    const target = card(versions[index])
    const other = { id: randomUUID(), name: '同名', items: [card(originals[index]), target] }
    const link: Portal = {
      ...size,
      x,
      id: randomUUID(),
      kind: 'portal',
      target: { boardId: other.id, itemId: target.id },
    }
    return { other, link }
  }
  const previous = bookend(0, 540)
  const next = bookend(2, 274)
  const items = [center, next.link, previous.link]
  const group = {
    id: randomUUID(),
    title: '分镜试排',
    x: 0,
    y: 0,
    width: 780,
    height: 400,
    memberIds: items.map((c) => c.id),
  }
  book.board = { items, groups: [group] }
  book.boards = [previous.other, next.other]
  validateProject(book)
  return { book, originals, versions, center, group, previous, next }
}

const ids = (pages: Page[]) => pages.map((page) => page.id)

test('连读以组内明确的构图链接选择相邻版本，跨页占两个页码，标题与排列顺序不影响匹配', () => {
  const { book, versions, center, previous, next } = example()
  const [set] = linkedPageSequences(book)
  assert.equal(set.currentId, center.id)
  assert.deepEqual(set.portals, [previous.link.id, next.link.id])
  assert.deepEqual(ids([set.previous, set.current, set.next]), ids(versions))
  assert.deepEqual([set.start, set.end], [1, 4])
  book.board!.items.reverse()
  assert.deepEqual(linkedPageSequences(book), [set])
})

test('不把整画布、无效目标、其他画布的同名版本或有歧义的联动当作连读', () => {
  const { book, previous, next, group, center } = example()
  const left = previous.link.target
  const right = next.link.target
  const absent = (doc: Project) => assert.deepEqual(linkedPageSequences(doc), [])
  previous.link.target = { boardId: left.boardId }
  absent(book)
  previous.link.target = { boardId: left.boardId, itemId: right.itemId }
  absent(book)
  previous.link.target = { ...right }
  absent(book)
  previous.link.target = left
  const extra = { ...previous.link, id: randomUUID() }
  book.board!.items.push(extra)
  group.memberIds.push(extra.id)
  absent(book)
  group.memberIds.pop()
  assert.equal(linkedPageSequences(book).length, 1)
  const copy = { ...center, id: randomUUID() }
  book.board!.items.push(copy)
  group.memberIds.push(copy.id)
  absent(book)
})

test('验收默认看相邻正稿，指定连读才看相邻备选。联动失效时不会静默替换，选稿和结论保持原样', async () => {
  const { book, originals, versions, center, previous } = example()
  const sheet = {
    ...center,
    id: randomUUID(),
    kind: 'review' as const,
    review: { pageId: center.pageId },
  }
  book.board!.items.push(sheet)
  const before = structuredClone(book)
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()
  const render = async () => 'data:image/png;base64,' + png.toString('base64')
  const regular = await reviewImages({ project: book, item: center, boardId: undefined, render })
  assert.deepEqual(
    regular.map((r) => r.meta.pageId),
    ids([originals[0], versions[1], originals[2]]),
  )
  const linked = await reviewImages({
    project: book,
    item: sheet,
    boardId: undefined,
    render,
    edge: 500,
    isLinked: true,
  })
  assert.deepEqual(
    linked.map((r) => r.meta.pageId),
    ids(versions),
  )
  assert.deepEqual(
    linked.map((r) => r.meta.role),
    ['previous', 'current', 'next'],
  )
  assert.deepEqual(book, before)
  previous.link.target = {}
  await assert.rejects(
    reviewImages({
      project: book,
      item: sheet,
      boardId: undefined,
      render,
      edge: 500,
      isLinked: true,
    }),
    /无法确定连读版本/,
  )
})
