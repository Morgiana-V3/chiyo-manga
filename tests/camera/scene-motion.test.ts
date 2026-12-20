import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { applyAction } from '@/shared/actions'
import {
  actionSchema,
  createProject,
  makeLayer,
  projectSchema,
  validateProject,
  type Project,
} from '@/shared/model'
import {
  allBoardItems,
  boardItemSchema,
  resolveBlocking,
  type BlockingCard,
} from '@/shared/board/element'
import {
  changeActor,
  initialBlocking,
  removeActor,
  type BlockingLayout,
  type BlockingLink,
} from '@/shared/blocking/scene-blocking'
import { compareBlocking, motionDescription, screenChanges } from '@/shared/blocking/scene-motion'
import { blockingSequences } from '@/renderer/src/service/camera'
import { wireTarget } from '@/renderer/src/service/board'

const scene = (): BlockingLayout => {
  return {
    camera: 'bottom',
    actors: [
      { slot: 1, name: '林夏', x: 0.16, y: 0.64, heading: 90 },
      { slot: 2, name: '迟川', x: 0.82, y: 0.64, heading: 270 },
      { slot: 3, name: '站长', x: 0.55, y: 0.14, heading: 180 },
    ],
    obstacles: [
      {
        id: 1,
        name: '售票台',
        kind: 'counter',
        x: 0.33,
        y: 0.3,
        width: 0.39,
        height: 0.13,
        heightCm: 105,
      },
    ],
  }
}
const frame = { x: 20, y: 10, width: 360, height: 360, z: 1 }
const plan = (layout: BlockingLayout, previous?: BlockingLink): BlockingCard => {
  return { ...frame, id: randomUUID(), kind: 'blocking', layout, previous }
}
const run = (project: Project, action: unknown) => {
  return applyAction({ input: project, action: actionSchema.parse(action) })
}
const update = (project: Project, id: string, patch: object) => {
  return run(project, { type: 'board.item.update', id, patch })
}
const card = (project: Project, id: string) => {
  const found = allBoardItems(project).find((item) => item.id === id)
  assert.ok(found?.kind === 'blocking')
  return found
}

test('同一页的移动、原地转身和反打各自独立，反打不能生成虚假位移', () => {
  const start = scene()
  const close = changeActor(start, 1, { x: 0.4 })
  const turn = changeActor(close, 1, { heading: 0 })
  const reverse = { ...turn, camera: 'top' } as const
  const move = compareBlocking(start, close)
  assert.equal(move.summary, '1 人移动')
  assert.equal(move.changed[0].label, '向右移动')
  assert.equal(move.changed[0].position, '(16, 64) → (40, 64)')
  assert.equal(compareBlocking(close, turn).changed[0].label, '左转 90°')
  assert.equal(compareBlocking(turn, reverse).summary, '机位 下方 → 上方 · 人物未动')
  assert.equal(compareBlocking(turn, reverse).changed.length, 0)
  assert.match(screenChanges(turn, reverse).get(2) ?? '', /右侧中景 → 左侧中景/)
  assert.match(screenChanges(turn, reverse).get(3) ?? '', /下半身被挡 → 无遮挡/)
  const text = motionDescription(turn, reverse)
  assert.match(text, /人物落点和朝向均未改变/)
  assert.match(text, /迟川.*右侧中景 → 左侧中景/)
  assert.doesNotMatch(text, /向左移动|向右移动|转身/)
  for (const camera of ['left', 'top', 'right'] as const) {
    assert.equal(compareBlocking(start, { ...start, camera }).changed.length, 0)
  }
  assert.deepEqual(scene(), start)
})

test('转向取短弧，支持正反越过零度、180°掉头和面向目标的动态角度', () => {
  const a = changeActor(scene(), 1, { heading: 350 })
  const b = changeActor(a, 1, { heading: 10 })
  assert.equal(compareBlocking(a, b).changed[0].turn, 20)
  assert.equal(compareBlocking(b, a).changed[0].turn, -20)
  assert.equal(
    compareBlocking(b, changeActor(b, 1, { heading: 190 })).changed[0].label,
    '转身 180°',
  )
  const initial = initialBlocking()
  const next = changeActor(initial, 1, { x: 0.72 })
  const follower = compareBlocking(initial, next).actors[1]
  assert.equal(follower.moved, false)
  assert.equal(follower.heading, 180)
  assert.equal(follower.turn, -51)
  assert.match(motionDescription(initial, next), /左转 51°/)
})

test('以编号匹配角色，区分换序、出入场、更名和阻挡物变化', () => {
  const a = scene()
  const b = { ...a, actors: [...a.actors].reverse() }
  assert.deepEqual(compareBlocking(a, b).changed, [])
  const c = removeActor(b, 2)
  assert.equal(compareBlocking(a, c).changed[0].label, '本格离开')
  assert.equal(compareBlocking(c, a).changed[0].label, '本格新增')
  const renamed = changeActor(a, 2, { name: '旅客', x: 0.75 })
  assert.match(compareBlocking(a, renamed).changed[0].label, /原名「迟川」.*向左移动/)
  const empty = { ...a, obstacles: [] }
  assert.equal(compareBlocking(a, empty).propsChanged, true)
  assert.equal(compareBlocking(a, empty).changed.length, 0)
  assert.equal(compareBlocking(a, empty).summary, '阻挡物变化 · 人物未动')
})

test('站位连线支持双向拖拽、防止环路、拒绝无效输入和锁定目标，允许分支', () => {
  const a = plan(scene())
  const b = plan(scene(), { sourceCardId: a.id })
  const c = plan(scene(), { sourceCardId: b.id })
  const d = plan(initialBlocking())
  const plans = new Map([a, b, c, d].map((item) => [item.id, item]))
  assert.equal(wireTarget({ origin: a, other: d, port: 'output', plans })?.target.id, d.id)
  assert.equal(wireTarget({ origin: d, other: a, port: 'input', plans })?.source.id, a.id)
  assert.equal(wireTarget({ origin: a, other: d, port: 'output', plans })?.issue, undefined)
  assert.match(wireTarget({ origin: c, other: a, port: 'output', plans })?.issue ?? '', /循环/)
  assert.match(wireTarget({ origin: b, other: a, port: 'output' })?.issue ?? '', /循环/)
  assert.match(wireTarget({ origin: d, other: c, port: 'output', plans })?.issue ?? '', /断开/)
  assert.match(wireTarget({ origin: a, other: b, port: 'output', plans })?.issue ?? '', /已连接/)
  assert.match(
    wireTarget({ origin: a, other: { ...d, locked: true }, port: 'output', plans })?.issue ?? '',
    /解锁/,
  )
  assert.equal(wireTarget({ origin: a, other: a, port: 'output' }), undefined)
  const image = boardItemSchema.parse({
    ...frame,
    id: randomUUID(),
    kind: 'image',
    assetId: randomUUID(),
  })
  assert.equal(wireTarget({ origin: image, other: d, port: 'output' }), undefined)
  const project = createProject()
  project.board = { items: [a, b, c, d] }
  validateProject(project)
  assert.throws(() => update(project, a.id, { previous: { sourceCardId: c.id } }), /循环/)
  assert.throws(() => update(project, b.id, { previous: { sourceCardId: b.id } }), /循环/)
  assert.throws(() => update(project, b.id, { previous: { sourceCardId: randomUUID() } }), /不存在/)
  const text = boardItemSchema.parse({ ...frame, id: randomUUID(), kind: 'text', text: '' })
  project.board.items.push(text)
  assert.throws(() => update(project, text.id, { previous: { snapshot: scene() } }), /不支持/)
  assert.throws(() => update(project, b.id, { previous: { sourceCardId: text.id } }), /不存在/)
})

test('跨画布移动上一格只改对照，删除来源后留快照，移除对照不改尺寸及本格配方', () => {
  const a = plan(scene())
  const b = plan(changeActor(scene(), 1, { x: 0.4 }), { sourceCardId: a.id })
  const project = createProject()
  const boardId = randomUUID()
  project.boards = [{ id: boardId, name: '另一画布', items: [a] }]
  const shot = boardItemSchema.parse({
    ...frame,
    id: randomUUID(),
    kind: 'gpt-image',
    recipe: { prompt: '站台' },
    blocking: { sourceCardId: b.id },
  })
  project.board = { items: [b, shot] }
  const start = changeActor(scene(), 1, { x: 0.1 })
  const moved = update(project, a.id, { layout: start })
  assert.deepEqual(card(moved, b.id).layout, b.layout)
  assert.deepEqual(resolveBlocking(moved, b.previous), start)
  const removed = run(moved, { type: 'board.remove', boardId })
  const restored = projectSchema.parse(JSON.parse(JSON.stringify(removed)))
  validateProject(restored)
  const right = card(restored, b.id)
  assert.deepEqual(right.previous, { snapshot: start })
  assert.deepEqual(resolveBlocking(restored, { sourceCardId: b.id }), b.layout)
  assert.deepEqual(
    blockingSequences({ project: restored, card: right, draft: right.layout })[0].steps[0].layout,
    start,
  )
  const free = update(restored, b.id, { previous: null })
  assert.deepEqual(card(free, b.id).layout, b.layout)
  assert.equal(card(free, b.id).width, 360)
  assert.equal(card(free, b.id).height, 360)
  assert.equal(card(free, b.id).previous, undefined)
  assert.equal(
    blockingSequences({ project: free, card: card(free, b.id), draft: b.layout }).length,
    0,
  )
})

test('连接分支只回看选定路径，预览草稿不写入原图或其他分支', () => {
  const a = plan(scene())
  const b = plan(scene(), { sourceCardId: a.id })
  const c = plan({ ...scene(), camera: 'top' }, { sourceCardId: b.id })
  const d = plan({ ...scene(), camera: 'left' }, { sourceCardId: b.id })
  const project = createProject()
  project.board = { items: [c, b, d, a] }
  const draft = changeActor(scene(), 1, { x: 0.62 })
  const path = blockingSequences({ project, card: b, draft })[0]
  assert.equal(path.steps.length, 2)
  assert.equal(path.steps[1].layout, draft)
  assert.deepEqual(b.layout, scene())
  assert.deepEqual(
    blockingSequences({ project, card: d, draft: d.layout })[0].steps.map((s) => s.layout?.camera),
    ['bottom', 'bottom', 'left'],
  )
  assert.equal(blockingSequences({ project, card: c, draft: c.layout })[0].index, 2)
})

test('同页按自定读序回看跨画布的 V5、GPT 和固定站位，不跳过缺格、不猜测多份配方', () => {
  const project = createProject()
  const page = project.pages[0]
  const panels = [1, 2, 3, 4].map((order) =>
    makeLayer('panel', { name: '格' + order, readingOrder: order, x: 100, y: 1200 - 260 * order }),
  )
  page.layers = [...panels].reverse()
  const a = plan(scene())
  const b = plan(changeActor(scene(), 1, { x: 0.4 }), { sourceCardId: a.id })
  project.board = { items: [a, b] }
  const shot = (i: number, blocking: BlockingLink) =>
    boardItemSchema.parse({
      ...frame,
      id: randomUUID(),
      kind: i % 2 === 0 ? 'nai-v5' : 'gpt-image',
      recipe: { prompt: '站台' },
      targetPanel: { pageId: page.id, panelId: panels[i].id },
      blocking,
    })
  const shots = [
    shot(3, { snapshot: { ...scene(), camera: 'top' } }),
    shot(0, { sourceCardId: a.id }),
    shot(1, { sourceCardId: b.id }),
  ]
  project.boards = [{ id: randomUUID(), name: '分镜', items: shots }]
  const read = () =>
    blockingSequences({ project, card: b, draft: b.layout }).find((s) => s.id === page.id)!
  const pageSteps = read()
  assert.equal(pageSteps.index, 1)
  assert.deepEqual(
    pageSteps.steps.map((s) => s.title),
    ['格1', '格2', '格3', '格4'],
  )
  assert.equal(pageSteps.steps[1].layout, b.layout)
  assert.equal(pageSteps.steps[3].layout?.camera, 'top')
  assert.equal(pageSteps.steps[2].layout, undefined)
  assert.match(pageSteps.steps[2].unavailable ?? '', /尚未关联/)
  shots.push(shot(2, { snapshot: scene() }))
  assert.equal(read().steps[2].layout?.camera, 'bottom')
  shots.push(shot(2, { snapshot: { ...scene(), camera: 'right' } }))
  assert.match(read().steps[2].unavailable ?? '', /多份站位/)
  panels[2].visible = false
  assert.deepEqual(
    read().steps.map((s) => s.title),
    ['格1', '格2', '格4'],
  )
})
