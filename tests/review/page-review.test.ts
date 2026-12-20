import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

import { compareProjects } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import { actionSchema, createProject, makeLayer, projectSchema, type Project } from '@/shared/model'
import { allBoards } from '@/shared/board/element'
import {
  reviewChoices,
  reviewCriteria,
  reviewProgress,
  reviewRows,
  reviewSize,
  reviewTarget,
  type PageReview,
} from '@/shared/review/page-review'
import { reviewContext } from '@/shared/review/review-context'

const run = (p: Project, action: unknown, by: 'ai' | 'human' = 'human') =>
  applyAction({
    input: p,
    action: actionSchema.parse(action),
    updatedAt: p.updatedAt,
    reviewer: by,
  })
const source = (pageId: string, x = 10) => {
  return {
    id: randomUUID(),
    kind: 'page',
    pageId,
    x,
    y: 10,
    width: 200,
    height: 300,
    z: 0,
  } as const
}
const sheet = (x = 300, review: PageReview = {}) => {
  return { id: randomUUID(), kind: 'review', review, x, y: 10, ...reviewSize, z: 1 } as const
}
const add = (p: Project, item: unknown, boardId?: string) => {
  return run(p, { type: 'board.item.add', item, boardId })
}
const update = (id: string, review: unknown) => {
  return { type: 'board.item.update', id, patch: { review } }
}
const data = (p: Project, id: string) => {
  const item = allBoards(p)
    .flatMap((b) => b.items)
    .find((i) => i.id === id)
  assert.ok(item?.kind === 'review')
  return item.review
}
const check = ({
  p,
  id,
  checks,
  by = 'human',
}: {
  p: Project
  id: string
  checks: unknown[]
  by?: 'human' | 'ai'
}) => {
  return run(p, update(id, { checks }), by)
}
const approved = reviewCriteria.map(({ key }) => ({ key, status: 'pass' }))
const versioned = () => {
  const p = createProject()
  const original = source(p.activePageId)
  const version = { ...createProject().pages[0], name: '背影 · 备选' }
  const draft = source(version.id, 1320)
  const pages = run(p, { type: 'page.add', page: version, draftOf: original.pageId })
  return { p: add(add(pages, original), draft), original, draft }
}

test('落入编组时只看组内构图，多版不猜，明确选定后整理位置、换正稿都不转移结论', () => {
  const { p, original, draft } = versioned()
  const one = sheet()
  const many = sheet(750)
  const grouped = run(p, {
    type: 'board.group',
    edit: {
      kind: 'create',
      group: {
        id: randomUUID(),
        title: '正稿',
        x: 0,
        y: 0,
        width: 700,
        height: 400,
        memberIds: [original.id],
      },
    },
  })
  const q = add(add(grouped, one), many)
  assert.equal(data(q, one.id).pageId, original.pageId)
  assert.equal(data(q, many.id).pageId, undefined)
  assert.equal(reviewChoices(q.board!, one.id).members[0].id, original.id)
  assert.equal(reviewChoices(q.board!, many.id).members.length, 2)
  assert.throws(() => check({ p: q, id: many.id, checks: approved }), /先关联/)
  assert.throws(() => run(q, update(many.id, { pageId: randomUUID() })), /当前画布/)
  const chosen = run(q, update(many.id, { pageId: draft.pageId }))
  const done = check({ p: chosen, id: many.id, checks: approved })
  const moved = run(done, { type: 'board.item.update', id: many.id, patch: { x: 335 } })
  const adopted = run(moved, { type: 'page.adopt-variant', pageId: draft.pageId })
  assert.equal(data(adopted, many.id).pageId, draft.pageId)
  assert.equal(reviewProgress(data(adopted, many.id)).pass, 5)
  assert.equal(data(adopted, one.id).pageId, original.pageId)
  assert.throws(
    () => run(adopted, update(many.id, { pageId: original.pageId }), 'ai'),
    /已有验收结论/,
  )
  const reset = run(adopted, update(many.id, { pageId: original.pageId }))
  assert.deepEqual(data(reset, many.id), { pageId: original.pageId })
})

test('同名构图仅限本画布，原卡移出保留打回理由，禁止无目标写入或复制结论', () => {
  const p = createProject()
  const original = source(p.activePageId)
  const card = sheet()
  const boardId = randomUUID()
  const q = run(add(p, original), { type: 'board.add', id: boardId, name: '其他画布' })
  assert.throws(() => add(q, sheet(100, { pageId: p.activePageId }), boardId), /当前画布/)
  const reason = '第 3 格的伤痕换边了'
  const reviewed = check({
    p: add(q, card),
    id: card.id,
    checks: [{ key: 'character', status: 'reject', reason }],
  })
  const copy = sheet(800, data(reviewed, card.id))
  assert.equal(reviewProgress(data(add(reviewed, copy), copy.id)).pending, 5)
  const detached = run(reviewed, { type: 'board.item.remove', id: original.id })
  assert.equal(reviewTarget(detached.board, original.pageId), undefined)
  assert.equal(data(detached, card.id).checks?.character?.reason, reason)
  assert.throws(() => check({ p: detached, id: card.id, checks: approved }), /先关联/)
  assert.equal(data(projectSchema.parse(detached), card.id).checks?.character?.reason, reason)
})

test('五项独立记录，打回原因必填且只允许写在打回项，AI 不能篡改人工结论', () => {
  const p = createProject()
  const card = sheet()
  const start = add(add(p, source(p.activePageId)), card)
  assert.equal(reviewRows(data(start, card.id)).length, 5)
  for (const changes of [
    [],
    [approved[0], approved[0]],
    [{ key: 'action', status: 'reject', reason: '   ' }],
    [{ key: 'action', status: 'reject' }],
    [{ key: 'space', status: 'pass', by: 'human' }],
    [{ key: 'story', status: 'pending', reason: '无效' }],
    [{ key: 'extra', status: 'pass' }],
    [{ key: 'story', status: 'reject', reason: 'x'.repeat(1001) }],
  ]) {
    assert.throws(() => check({ p: start, id: card.id, checks: changes }))
  }
  const reason = '第 2 格右手拿票，第 3 格换成左手。统一为右手并对照两格。'
  const human = check({
    p: start,
    id: card.id,
    checks: [{ key: 'action', status: 'reject', reason: ' ' + reason + ' ' }],
  })
  const ai = check({ p: human, id: card.id, checks: [approved[1], approved[2]], by: 'ai' })
  const review = data(ai, card.id)
  assert.equal(review.checks?.action?.reason, reason)
  assert.equal(review.checks?.action?.by, 'human')
  assert.equal(review.checks?.space?.by, 'ai')
  assert.deepEqual(reviewProgress(review), { pass: 2, pending: 2, reject: 1, status: 'reject' })
  assert.throws(() => check({ p: ai, id: card.id, checks: approved, by: 'ai' }), /人工结论/)
  assert.throws(
    () => check({ p: ai, id: card.id, checks: [{ key: 'action', status: 'pending' }], by: 'ai' }),
    /人工结论/,
  )
  const manual = check({
    p: ai,
    id: card.id,
    checks: [approved[2], { key: 'action', status: 'pending' }],
  })
  assert.equal(data(manual, card.id).checks?.space?.by, 'human')
  assert.equal(data(manual, card.id).checks?.action, undefined)
  const passed = check({ p: manual, id: card.id, checks: approved, by: 'ai' })
  assert.equal(reviewProgress(data(passed, card.id)).status, 'pass')
  assert.equal(data(passed, card.id).checks?.space?.by, 'human')
  const locked = run(passed, { type: 'board.item.update', id: card.id, patch: { locked: true } })
  assert.throws(() => check({ p: locked, id: card.id, checks: approved }), /解锁/)
})

test('实图变化只撤回相关的通过项，保留打回理由，布局和管理性操作不影响结论', () => {
  const p = createProject()
  const panel = makeLayer('panel')
  const text = makeLayer('text', { text: '出发啦。' })
  p.pages[0].layers = [panel, text]
  const card = sheet()
  const q = check({ p: add(add(p, source(p.activePageId)), card), id: card.id, checks: approved })
  const layer = (id: string, patch: unknown) => ({
    type: 'layer.update',
    pageId: p.activePageId,
    id,
    patch,
  })
  const moved = run(q, { type: 'board.item.update', id: card.id, patch: { x: 780 } })
  const renamed = run(moved, layer(panel.id, { name: '近景', prompt: '角色提示' }))
  assert.equal(reviewProgress(data(renamed, card.id)).pass, 5)
  const lettered = run(renamed, layer(text.id, { text: '快出发！' }))
  assert.deepEqual(
    reviewRows(data(lettered, card.id))
      .filter((c) => c.status === 'pending')
      .map((c) => c.key),
    ['story', 'expression'],
  )
  const rejected = check({
    p: lettered,
    id: card.id,
    checks: [{ key: 'character', status: 'reject', reason: '核对袖口' }],
  })
  const art = run(rejected, layer(panel.id, { x: 114 }))
  assert.deepEqual(reviewProgress(data(art, card.id)), {
    pass: 0,
    pending: 4,
    reject: 1,
    status: 'reject',
  })
  assert.equal(data(art, card.id).checks?.character?.reason, '核对袖口')
})

test('备选稿读取本版和相邻正稿，跨页占两页，改邻页重审人物、方位与衔接', () => {
  const { p, draft, original } = versioned()
  const prev = { ...createProject().pages[0], spread: true, width: 2400 }
  const next = createProject().pages[0]
  const more = run(p, {
    type: 'page.add',
    page: prev,
    anchor: { id: original.pageId, side: 'before' },
  })
  const q = run(more, { type: 'page.add', page: next })
  const context = reviewContext(q, draft.pageId)
  assert.equal(context.folio, 3)
  assert.equal(context.current.id, draft.pageId)
  assert.equal(context.previous?.id, prev.id)
  assert.equal(context.next?.id, next.id)
  const card = sheet(840, { pageId: draft.pageId })
  const passed = check({ p: add(q, card), id: card.id, checks: approved })
  const redraw = run(passed, {
    type: 'layer.add',
    pageId: original.pageId,
    layer: makeLayer('panel'),
  })
  assert.equal(reviewProgress(data(redraw, card.id)).pass, 5)
  const changed = run(redraw, { type: 'layer.add', pageId: next.id, layer: makeLayer('panel') })
  assert.deepEqual(
    reviewRows(data(changed, card.id))
      .filter((c) => c.status === 'pending')
      .map((c) => c.key),
    ['character', 'space', 'action'],
  )
})

test('合并时可同时保留不同项，同项冲突的状态、理由和来源整体选择，不能把结论移到另一版', () => {
  const { p, original, draft } = versioned()
  const card = sheet(300, { pageId: original.pageId })
  const base = add(p, card)
  const local = check({ p: base, id: card.id, checks: [approved[0]] })
  const remote = check({
    p: base,
    id: card.id,
    checks: [{ key: 'action', status: 'reject', reason: '第 2 格轮廓跳变' }],
    by: 'ai',
  })
  const merged = compareProjects({ base, local, incoming: remote }).project
  assert.ok(merged)
  assert.equal(data(merged, card.id).checks?.story?.by, 'human')
  assert.equal(data(merged, card.id).checks?.action?.by, 'ai')
  const opposed = check({ p: base, id: card.id, checks: [approved[3]] })
  const conflict = compareProjects({ base, local: opposed, incoming: remote })
  assert.equal(conflict.project, undefined)
  const index = conflict.changes.findIndex((c) => c.side === 'conflict')
  assert.equal(conflict.changes[index].field, '动作与衔接')
  assert.match(conflict.changes[index].incoming, /AI · 打回 · 第 2 格轮廓跳变/)
  for (const side of ['local', 'incoming'] as const) {
    const resolved = compareProjects({
      base,
      local: opposed,
      incoming: remote,
      picks: { [index]: side },
    }).project
    assert.ok(resolved)
    assert.deepEqual(
      data(resolved, card.id).checks?.action,
      data(side === 'local' ? opposed : remote, card.id).checks?.action,
    )
  }
  const changed = run(base, update(card.id, { pageId: draft.pageId }))
  assert.equal(compareProjects({ base, local: changed, incoming: remote }).project, undefined)
})

test('一方修画另一方通过时不沿用旧图结论，若在改后图上通过则保留', () => {
  const p = createProject()
  const card = sheet()
  const base = add(add(p, source(p.activePageId)), card)
  const remote = check({ p: base, id: card.id, checks: approved, by: 'ai' })
  const local = run(base, { type: 'layer.add', pageId: p.activePageId, layer: makeLayer('panel') })
  const merged = compareProjects({ base, local, incoming: remote }).project
  assert.ok(merged)
  assert.equal(reviewProgress(data(merged, card.id)).pending, 5)
  const here = check({ p: local, id: card.id, checks: approved })
  const elsewhere = run(base, { type: 'project.rename', name: '第一卷' })
  const fresh = compareProjects({ base, local: here, incoming: elsewhere }).project
  assert.ok(fresh)
  assert.equal(reviewProgress(data(fresh, card.id)).pass, 5)
})
