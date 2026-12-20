import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { test } from 'node:test'

import { canvasActions, operation } from '@/main/module/canvas'
import { productionName, productionPath } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import { boardItemSchema } from '@/shared/board/element'
import {
  actionSchema,
  createProject,
  makeLayer,
  publicationPages,
  projectSchema,
  type Project,
} from '@/shared/model'

const run = (project: Project, input: unknown) =>
  applyAction({ input: project, action: actionSchema.parse(input) })

const example = () => {
  const p = createProject()
  const page = p.pages[0]
  const panel = makeLayer('panel')
  page.layers = [panel]
  const item = { x: 0, y: 0, width: 300, height: 400 }
  const sheet = boardItemSchema.parse({ ...item, id: randomUUID(), kind: 'page', pageId: page.id })
  const target = { pageId: page.id, panelId: panel.id }
  const text = boardItemSchema.parse({
    ...item,
    x: 360,
    id: randomUUID(),
    kind: 'text',
    text: '保留前景的柜台',
    note: { target },
  })
  const free = boardItemSchema.parse({
    ...item,
    x: 720,
    id: randomUUID(),
    kind: 'text',
    text: '通用备忘',
  })
  p.board = { items: [sheet, text, free] }
  return { p, sheet, text, free, target }
}

test('按页整理带走绑定的备注，同一画布换稿不会把原格的意见套用到新画格', () => {
  const { p, sheet, text, free, target } = example()
  p.pages.unshift(createProject().pages[0])
  p.board!.items.push(
    boardItemSchema.parse({ ...sheet, id: randomUUID(), pageId: p.pages[0].id, x: -350 }),
  )
  const arranged = run(p, { type: 'board.organize-pages' })
  const board = arranged.boards!.find((b) => b.homePageId === target.pageId)!
  assert.ok(board.items.some((i) => i.id === text.id))
  assert.ok(arranged.board!.items.some((i) => i.id === free.id))
  const newPageId = randomUUID()
  const made = run(arranged, {
    type: 'page.duplicate-variant',
    sourcePageId: target.pageId,
    sourceItemId: sheet.id,
    newPageId,
  })
  const next = run(made, { type: 'page.adopt-variant', pageId: newPageId })
  const saved = projectSchema.parse(JSON.parse(JSON.stringify(next)))
  assert.deepEqual(
    publicationPages(saved).map((r) => r.page.id),
    [p.pages[0].id, newPageId],
  )
  const note = saved.boards!.find((b) => b.id === board.id)!.items.find((i) => i.id === text.id)
  assert.ok(note?.kind === 'text')
  assert.deepEqual(note.note, { target, done: false })
  assert.equal(note.text, '保留前景的柜台')
  assert.ok(
    saved.pages
      .find((page) => page.id === target.pageId)
      ?.layers.some((l) => l.id === target.panelId),
  )
})

test('备注完成状态可改，可取消关联，锁定节点和非文字类型不能改备注', () => {
  const { p, sheet, text, target } = example()
  const update = (id: string, note: unknown) => ({ type: 'board.item.update', id, patch: { note } })
  const done = run(p, update(text.id, { done: true, target }))
  const memo = done.board!.items.find((i) => i.id === text.id)
  assert.ok(memo?.kind === 'text' && memo.note?.done)
  assert.equal(memo.text, '保留前景的柜台')
  const detached = run(done, update(text.id, { done: false }))
  const changed = detached.board!.items.find((i) => i.id === text.id)
  assert.ok(changed?.kind === 'text')
  assert.deepEqual(changed.note, { done: false })
  assert.throws(() => run(p, update(sheet.id, { done: true })))
  assert.throws(() => run(p, update(text.id, { target: { panelId: target.panelId } })))
  text.locked = true
  assert.throws(() => run(p, update(text.id, { done: true })))
})

test('产物默认按作品分目录，消除路径跳转和保留名称，长文件名也保留格式', (t) => {
  const desktop = mkdtempSync(join(tmpdir(), 'chiyo-paths-'))
  t.after(() => rmSync(desktop, { recursive: true, force: true }))
  const book = join(desktop, '漫画产物', '样张')
  assert.equal(productionPath({ desktop, title: '样张' }), join(book, '样张.chiyo'))
  const png = productionPath({ desktop, title: '样张', file: '01.png', section: '漫画原页' })
  assert.equal(png, join(book, '漫画原页', '01.png'))
  assert.ok(statSync(dirname(png)).isDirectory())
  assert.equal(
    productionPath({ desktop, title: '样张', file: '光线.png', section: '素材' }),
    join(book, '素材', '光线.png'),
  )
  assert.equal(productionName('..'), '未命名漫画')
  assert.equal(productionName('NUL.txt'), '_NUL.txt')
  assert.equal(
    dirname(productionPath({ desktop, title: '..', file: '../跳出.html' })),
    join(desktop, '漫画产物', '未命名漫画'),
  )
  assert.match(
    productionPath({ desktop, title: '样张', file: '页'.repeat(128) + '.html' }),
    /\.html$/u,
  )
})

test('画布 AI 把意见排在指定版本旁，更新进度时保留绑定，只能指定本画布的格子', () => {
  const { p, target, sheet, free } = example()
  const request = {
    type: 'note.add',
    id: sheet.id,
    text: '保留接触点',
    panelRefOrId: target.panelId,
  }
  const actions = canvasActions({
    project: p,
    operations: [
      operation.parse(request),
      operation.parse({ type: 'note.add', id: sheet.id, text: '复核上下页' }),
    ],
  })
  const next = run(p, { type: 'board.edit', actions })
  const [first, second] = next.board!.items.slice(-2)
  assert.ok(first.kind === 'text' && second.kind === 'text')
  assert.deepEqual(first.note, { done: false, target })
  assert.deepEqual(second.note?.target, { pageId: target.pageId })
  assert.ok(first.x >= sheet.x + sheet.width)
  assert.ok(first.y >= free.y + free.height + 28)
  assert.ok(second.y >= first.y + first.height + 28)
  const status = (id: string) => operation.parse({ type: 'note.status', id, done: true })
  const updated = run(next, {
    type: 'board.edit',
    actions: canvasActions({ project: next, operations: [status(first.id)] }),
  })
  const note = updated.board!.items.find((i) => i.id === first.id)
  assert.ok(note?.kind === 'text')
  assert.deepEqual(note.note, { done: true, target })
  assert.equal(note.text, request.text)
  assert.deepEqual(updated.pages, p.pages)
  assert.throws(() => canvasActions({ project: p, operations: [status(free.id)] }), /备注节点/)
  assert.throws(
    () =>
      canvasActions({
        project: p,
        operations: [operation.parse({ ...request, id: randomUUID() })],
      }),
    /当前画布/,
  )
  assert.throws(
    () =>
      canvasActions({
        project: p,
        operations: [operation.parse({ ...request, panelRefOrId: randomUUID() })],
      }),
    /画格/,
  )
  assert.throws(() => operation.parse({ ...request, text: ' ' }))
})
