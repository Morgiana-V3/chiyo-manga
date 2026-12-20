import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { ProjectStore } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import {
  allBoards,
  allBoardItems,
  boardItemSchema,
  type BoardElement,
} from '@/shared/board/element'
import { resolvePortal } from '@/shared/board/board-portals'
import {
  actionSchema,
  assetSchema,
  createProject,
  makeLayer,
  publicationPages,
  pageVariants,
  validateProject,
  type Project,
  type Page,
} from '@/shared/model'
import {
  pageBoardPlan,
  boardSlot,
  canvasVersionChoice,
  initialSheet,
  isPageHome,
} from '@/shared/book/page-workspaces'

const run = (p: Project, input: unknown) => {
  return applyAction({ input: p, action: actionSchema.parse(input) })
}
const card = (fields: Record<string, unknown>) => {
  return boardItemSchema.parse({ id: randomUUID(), x: 0, y: 0, width: 200, height: 300, ...fields })
}
const organize = { type: 'board.organize-pages' } as const
const formal = (p: Project) => publicationPages(p).map((r) => r.page.id)
const sheet = (name: string): Page => {
  return { ...createProject().pages[0], name }
}

test('自由画布先摆两份草稿，选第一份建页后能原位改选第二份', () => {
  const p = run(createProject(), organize)
  const boardId = randomUUID()
  let q = run(p, { type: 'board.add', id: boardId, name: '排版实验' })
  const drafts = [sheet('展厅 · 近景'), sheet('展厅 · 远景')]
  for (const [i, page] of drafts.entries()) {
    q = run(q, {
      type: 'page.add',
      page,
      draftOf: 'standalone',
      boardPlacement: { boardId, id: randomUUID(), width: 240, height: 360, x: i * 290, y: 0 },
    })
  }
  const command = (i: number) => canvasVersionChoice(q, q.boards?.[0], drafts[i].id)
  assert.equal(command(0)?.type, 'page.adopt-variant')
  q = run(q, command(0))
  assert.deepEqual(command(1), { type: 'page.assign', pageId: drafts[1].id, slotId: drafts[0].id })
  q = run(q, command(1))
  assert.deepEqual(formal(q), [p.activePageId, drafts[1].id])
  assert.equal(q.boards?.[0].items.length, 2)
  assert.equal(command(1), undefined)
})

const sample = () => {
  const p = createProject()
  const first = p.pages[0]
  const second = sheet('转场')
  const panel = makeLayer('panel')
  second.layers = [panel]
  p.pages.push(second)
  const f = card({ kind: 'page', pageId: first.id })
  const s = card({ kind: 'page', pageId: second.id, x: 300 })
  const shots = Array.from({ length: 4 }, (_, j) =>
    card({
      kind: 'nai-v5',
      targetPanel: { pageId: second.id, panelId: panel.id },
      recipe: { prompt: '机位 ' + (j + 1) },
      x: 840 - j * 280,
      width: 240,
      height: 160,
    }),
  )
  const ref = card({ kind: 'text', text: '只属于这一页的站位说明', y: 760 })
  const outside = card({ kind: 'text', text: '共用人物说明', x: 1200 })
  const boardId = randomUUID()
  p.board = { items: [f, s] }
  p.boards = [
    {
      id: boardId,
      name: '镜头配方',
      items: [...shots, ref, outside],
      groups: [
        {
          id: randomUUID(),
          title: '转场 · 镜头',
          x: -16,
          y: -40,
          width: 1112,
          height: 1120,
          memberIds: [...shots, ref].map((i) => i.id),
        },
      ],
    },
  ]
  validateProject(p)
  return { p, shots, f, s, ref, outside, first, second, boardId }
}

test('原主画布不再堆积其他页面的工作图，原始图片、独立导入和全局素材均保留', () => {
  const { p, shots, second } = sample()
  const image = (name: string, libraryRole: 'reference' | 'work') => {
    const id = randomUUID()
    return assetSchema.parse({
      id,
      familyId: id,
      name,
      kind: 'artwork',
      libraryRole,
      originBoardId: 'default',
      width: 512,
      height: 512,
      sha256: '1'.repeat(64),
      sourceName: name,
      provenance: '导入',
      createdAt: '',
    })
  }
  const out = image('已采用', 'work')
  const alt = image('未采用', 'work')
  const ref = image('参考角色', 'reference')
  const loose = image('独立参考', 'work')
  p.assets = [out, alt, ref, loose]
  const shot = shots[0]
  assert.ok(shot.kind === 'nai-v5')
  shot.runAssetIds = [out.id, alt.id, ref.id]
  second.layers.push(makeLayer('image', { assetId: out.id }))
  const q = run(p, organize)
  const target = q.boards!.find((b) => b.homePageId === second.id)!.id
  assert.deepEqual(q.assets, [
    { ...out, originBoardId: target },
    { ...alt, originBoardId: target },
    ref,
    loose,
  ])
  assert.equal(out.originBoardId, 'default')
})

test('新建书稿批量分画布，已有封面可直接复用，跨页保留两个版位', () => {
  const p = createProject()
  const cover = { ...p.pages[0], chapter: 'cover' as const }
  const spread = { ...sheet('横跨两页'), spread: true, width: 2400 }
  const final = sheet('收束')
  assert.equal(initialSheet(p)?.id, cover.id)
  assert.equal(pageBoardPlan(p).create, 0)
  const q = run(p, {
    type: 'pages.insert',
    anchor: { id: cover.id, side: 'use-blank' },
    pages: [cover, spread, final],
    pageBoards: true,
  })
  assert.deepEqual(
    publicationPages(q).map((r) => [r.start, r.end]),
    [
      [1, 1],
      [2, 3],
      [4, 4],
    ],
  )
  assert.deepEqual(
    allBoards(q).map((b) => b.homePageId),
    formal(q),
  )
  assert.ok(allBoards(q).every((b) => b.items.length === 1))
  assert.equal(pageBoardPlan(q).pending.length, 0)
  assert.equal(initialSheet(q), undefined)
  assert.deepEqual(run(q, organize), { ...q, revision: q.revision + 1 })
})

test('从工具栏建立第一张页面，不在试读中多留一页空白', () => {
  const p = createProject()
  const id = p.activePageId
  const item = card({ kind: 'page', pageId: id })
  const q = run(p, {
    type: 'page.add',
    page: { ...p.pages[0], spread: true, width: 2400 },
    boardPlacement: item,
    anchor: { id, side: 'use-blank' },
    pageBoards: true,
  })
  assert.deepEqual(formal(q), [id])
  assert.equal(q.board?.items[0].id, item.id)
  assert.equal(q.board?.homePageId, id)
  assert.equal(initialSheet(q), undefined)
  p.pages[0].story = '不能覆盖'
  assert.equal(initialSheet(p), undefined)
  assert.throws(
    () => run(p, { type: 'page.add', anchor: { id, side: 'use-blank' }, page: q.pages[0] }),
    /空白页/,
  )
})

test('旧稿按绑定关系整理，保留每个节点和自定义分组相对位置，游离素材不动', () => {
  const { p, shots, first, second, ref, outside } = sample()
  const original = structuredClone(p)
  const plan = pageBoardPlan(p)
  assert.equal(plan.recipes, 4)
  assert.deepEqual(p, original)
  const q = run(p, organize)
  assert.deepEqual(p, original)
  assert.deepEqual(q, run(p, organize))
  assert.equal(q.board?.homePageId, first.id)
  const home = q.boards?.find((b) => b.homePageId === second.id)
  assert.ok(home)
  assert.deepEqual(
    home.groups?.[0].memberIds,
    [...shots, ref].map((i) => i.id),
  )
  assert.deepEqual(q.boards?.[0].items, [outside])
  assert.deepEqual(q.pages, p.pages)
  const ids = (book: Project) =>
    allBoardItems(book)
      .map((i) => i.id)
      .sort()
  assert.deepEqual(ids(q), ids(p))
  assert.deepEqual(
    home.items.filter((i) => i.kind === 'nai-v5').map((i) => i.recipe.prompt),
    ['机位 1', '机位 2', '机位 3', '机位 4'],
  )
  const y = (i: BoardElement) => home.items.find((x) => x.id === i.id)!.y
  assert.equal(y(ref) - y(shots[0]), ref.y - shots[0].y)
  assert.deepEqual(run(q, organize), { ...q, revision: q.revision + 1 })
})

test('只整理一页不误带其他页，自动横排镜头换行后仍按原先的右起方向阅读', () => {
  const { p, first, second, shots } = sample()
  const source = p.boards![0]
  source.items = shots
  source.groups![0].memberIds = shots.map((i) => i.id)
  const q = run(p, { ...organize, pageIds: [second.id] })
  assert.equal(q.board?.items.length, 1)
  assert.ok(q.board?.items.some((i) => i.kind === 'page' && i.pageId === first.id))
  const target = q.boards![0]
  assert.equal(target.homePageId, second.id)
  assert.equal(target.id, source.id)
  assert.equal(target.name, second.name)
  const [a, b, c, d] = shots.map((s) => target.items.find((i) => i.id === s.id)!)
  assert.ok(a.x > b.x && c.x > d.x && a.y === b.y && c.y === d.y && a.y < c.y)
  assert.ok(target.groups![0].width < 900)
  assert.equal(pageBoardPlan(q, [second.id]).pending.length, 0)
  assert.equal(pageBoardPlan(q).pending.length, 1)
})

test('待移动的镜头已锁定或仍在生图时不作部分迁移', () => {
  const { p, shots } = sample()
  shots[0].locked = true
  assert.throws(() => run(p, organize), /锁定/)
  assert.equal(p.board?.items.length, 2)
  const shot = shots[0]
  assert.ok(shot.kind === 'nai-v5')
  shot.locked = false
  shot.status = 'running'
  assert.throws(() => run(p, organize), /生图/)
  assert.equal(p.boards?.length, 1)
})

test('同画布复制为备选，换稿不改书稿位置，撤稿和删除后选用剩余版本', () => {
  const { p, first, second, s } = sample()
  second.chapter = { title: '第一幕' }
  const arranged = run(p, organize)
  const id = randomUUID()
  const multi = run(arranged, {
    type: 'page.duplicate-variant',
    sourcePageId: second.id,
    sourceItemId: s.id,
    newPageId: id,
  })
  const b = multi.boards!.find((x) => x.homePageId === second.id)!
  const copy = b.items.find((i) => i.kind === 'page' && i.pageId === id)!
  const master = b.items.find((i) => i.id === s.id)!
  assert.ok(copy.x + copy.width < master.x)
  assert.ok(isPageHome(multi, b, id))
  assert.equal(boardSlot(multi, b)?.id, second.id)
  assert.deepEqual(formal(multi), [first.id, second.id])
  multi.pages.find((a) => a.id === second.id)!.chapter = { title: '前夜' }
  const picked = run(multi, { type: 'page.assign', slotId: second.id, pageId: id })
  assert.deepEqual(formal(picked), [first.id, id])
  assert.deepEqual(picked.pages.find((x) => x.id === id)?.chapter, { title: '前夜' })
  assert.equal(picked.pages.find((x) => x.id === second.id)?.chapter, undefined)
  assert.throws(
    () => run(picked, { type: 'page.assign', slotId: first.id, pageId: second.id }),
    /其他正式页/,
  )
  const board = picked.boards!.find((x) => x.id === b.id)!
  assert.equal(board.homePageId, id)
  assert.equal(pageBoardPlan(picked).pending.length, 0)
  assert.equal(
    run(picked, { type: 'page.withdraw', pageId: id }).boards?.find((x) => x.id === b.id)
      ?.homePageId,
    second.id,
  )
  const removed = run(picked, { type: 'page.remove', pageId: id })
  assert.deepEqual(formal(removed), [first.id, second.id])
  assert.equal(removed.boards?.find((x) => x.id === b.id)?.homePageId, second.id)
  assert.equal(removed.pages[1].variantGroupId, undefined)
})

test('独立画布的草稿可以替换指定页或单独加入书稿，原稿仍留在原画布', () => {
  const p = run(createProject(), organize)
  const slot = p.activePageId
  const id = randomUUID()
  const boardId = randomUUID()
  const q = run(p, { type: 'board.add', id: boardId, name: '第二种排法' })
  const candidate = sheet('留白版')
  const draft = run(q, {
    type: 'page.add',
    page: candidate,
    draftOf: 'standalone',
    boardPlacement: { boardId, id, width: 200, height: 300, x: 0, y: 0 },
  })
  assert.deepEqual(formal(draft), [slot])
  assert.equal(pageBoardPlan(draft).pending.length, 0)
  const other = run(draft, { type: 'page.adopt-variant', pageId: candidate.id })
  assert.deepEqual(formal(other), [slot, candidate.id])
  assert.equal(other.boards?.[0].homePageId, candidate.id)
  const book = run(draft, { type: 'page.assign', slotId: slot, pageId: candidate.id })
  assert.deepEqual(formal(book), [candidate.id])
  assert.equal(book.board?.homePageId, undefined)
  assert.equal(book.boards?.[0].homePageId, candidate.id)
  assert.equal(book.boards?.[0].items[0].id, id)
  assert.deepEqual(book.board?.items, p.board?.items)
  assert.equal(pageVariants(book, book.pages[0]).length, 2)
  const original = run(book, { type: 'page.adopt-variant', pageId: slot })
  assert.equal(original.board?.homePageId, slot)
  assert.equal(original.boards?.[0].homePageId, undefined)
})

test('画布联动跟随当前正稿，指定节点始终锁定原版，丢失后可以重新选取', () => {
  let p = run(createProject(), organize)
  const orig = p.board!.items[0]
  const newPageId = randomUUID()
  p = run(p, {
    type: 'page.duplicate-variant',
    sourcePageId: p.activePageId,
    newPageId,
    place: true,
  })
  const boardId = randomUUID()
  p = run(p, { type: 'board.add', id: boardId, name: '审阅' })
  const whole = card({ kind: 'portal', target: {} })
  const fixed = card({ kind: 'portal', target: { itemId: orig.id } })
  assert.ok(whole.kind === 'portal' && fixed.kind === 'portal')
  const add = (book: Project, item: BoardElement) =>
    run(book, { type: 'board.item.add', boardId, item })
  p = add(add(p, whole), fixed)
  assert.throws(() => add(p, card({ kind: 'portal', target: { boardId } })), /另一张/)
  assert.throws(
    () =>
      run(p, {
        type: 'board.item.add',
        item: card({ kind: 'portal', target: { boardId, itemId: fixed.id } }),
      }),
    /移除/,
  )
  const old = p.pages[0].id
  p = run(p, { type: 'page.adopt-variant', pageId: newPageId })
  assert.equal(resolvePortal(p, whole.target)?.page?.id, newPageId)
  assert.equal(resolvePortal(p, fixed.target)?.page?.id, old)
  p = run(p, { type: 'board.item.remove', id: orig.id })
  assert.equal(resolvePortal(p, fixed.target), undefined)
  const target = { itemId: p.board!.items[0].id }
  p = run(p, { type: 'board.item.update', id: fixed.id, patch: { target } })
  const revised = p.boards![0].items.find((i) => i.id === fixed.id)
  assert.ok(revised?.kind === 'portal')
  assert.equal(resolvePortal(p, revised.target)?.page?.id, newPageId)
})

test('整理后联动定位到节点的新画布，删除来源不会删除其他板的联动卡', () => {
  const { p, s, second, boardId } = sample()
  const portal = card({ kind: 'portal', target: { itemId: s.id } })
  let q = run(p, { type: 'board.item.add', item: portal, boardId })
  q = run(q, organize)
  const link = q.boards![0].items.find((i) => i.id === portal.id)
  assert.ok(link?.kind === 'portal' && link.target.boardId)
  assert.equal(resolvePortal(q, link.target)?.page?.id, second.id)
  q = run(q, { type: 'board.remove', boardId: link.target.boardId })
  assert.equal(resolvePortal(q, link.target), undefined)
  assert.ok(allBoardItems(q).some((i) => i.id === portal.id))
})

test('100 页书稿也可以创建备选，增加第 101 张正式页仍有明确上限', () => {
  const p = createProject()
  const pages = Array.from({ length: 100 }, (_, i) =>
    i === 0 ? p.pages[0] : sheet('页 ' + (i + 1)),
  )
  const book = run(p, {
    type: 'pages.insert',
    pages,
    anchor: { id: pages[0].id, side: 'use-blank' },
    pageBoards: true,
  })
  assert.equal(allBoards(book).length, 100)
  const q = run(book, {
    type: 'page.duplicate-variant',
    sourcePageId: pages[0].id,
    newPageId: randomUUID(),
    place: true,
  })
  assert.equal(q.pages.length, 101)
  assert.equal(formal(q).length, 100)
  assert.throws(() => run(q, { type: 'page.add', page: sheet('超限') }), /100 张正式页/)
})

test('旧工程按页整理可以整体撤销与重做，保存重开仍能找到原先绑定的镜头', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-page-boards-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const { p, shots, second } = sample()
  store.replace({ project: p })
  const send = (input: unknown) =>
    store.execute({ input, expectedRevision: store.project.revision, operationId: randomUUID() })
  send(organize)
  const boards = structuredClone(allBoards(store.project))
  send({ type: 'history.undo' })
  assert.deepEqual(allBoards(store.project), allBoards(p))
  send({ type: 'history.redo' })
  assert.deepEqual(allBoards(store.project), boards)
  const path = join(dir, '重开.chiyo')
  store.save(path)
  store.open(path)
  assert.deepEqual(allBoards(store.project), boards)
  assert.equal(
    allBoards(store.project).find((b) => b.items.some((i) => i.id === shots[0].id))?.homePageId,
    second.id,
  )
})
