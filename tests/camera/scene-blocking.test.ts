import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { GptImageQueue, NaiV5Queue, naiV5Service } from '@/main/module/generation'
import { ProjectStore } from '@/main/module/project'
import { wireTarget } from '@/renderer/src/service/board'
import { aiSettingsSchema } from '@/shared/review/annotations'
import {
  boardAssetIds,
  boardItemSchema,
  findGptImageCard,
  findNaiV5Card,
  naiV5RecipeSchema,
  resolveBlocking,
} from '@/shared/board/element'
import {
  actorHeading,
  bearing,
  blockingDescription,
  blockingLayoutSchema,
  blockingLinkSchema,
  blockingPositions,
  blockingSubjects,
  changeActor,
  initialBlocking,
  maxActors,
  newActor,
  normalizedPosition,
  removeActor,
  type BlockingLayout,
} from '@/shared/blocking/scene-blocking'
import { standingProjection } from '@/shared/asset/standing-guide'

const frame = { x: 100, y: -40, width: 360, height: 360 }
const pair = () => {
  const first = changeActor(initialBlocking(), 1, {
    name: '阿岚',
    appearance: 'red scarf',
    x: 0.23,
    y: 0.86,
  })
  return changeActor(first, 2, { name: '小青', x: 0.77, y: 0.14 })
}

test('换机位只改变观众看到的左右、前后和朝向，地面坐标不动', () => {
  const layout = changeActor(pair(), 1, { heading: 0, face: undefined })
  const before = structuredClone(layout)
  const shots = [
    ['bottom', 0.23, 0.86, 0, '背对镜头'],
    ['left', 0.86, 0.77, 270, '面向画面左侧'],
    ['top', 0.77, 0.14, 180, '正对镜头'],
    ['right', 0.14, 0.23, 90, '面向画面右侧'],
  ] as const
  for (const [camera, x, depth, direction, orientation] of shots) {
    const [a, b] = blockingPositions({ ...layout, camera })
    assert.deepEqual(
      [a.screenX, a.depth, a.direction, a.orientation],
      [x, depth, direction, orientation],
    )
    assert.equal(a.center[0], x)
    assert.notEqual(a.center[1], depth)
    assert.equal(a.figure.height > b.figure.height, a.depth > b.depth)
    assert.equal(a.center[1] > b.center[1], a.depth > b.depth)
  }
  assert.deepEqual(layout, before)
  assert.deepEqual(
    [bearing(0, -1), bearing(1, 0), bearing(0, 1), bearing(-1, 0)],
    [0, 90, 180, 270],
  )
  assert.deepEqual([-0.1, 0.153, 1.2].map(normalizedPosition), [0, 0.15, 1])
})

test('角色追随目标转身，撤去目标后保留朝向，角色编号不重排', () => {
  const layout = changeActor(pair(), 1, { x: 0.77 })
  assert.equal(actorHeading(layout.actors[1], layout.actors), 180)
  const moved = changeActor(layout, 1, { x: 0.3, y: 0.14 })
  assert.equal(actorHeading(moved.actors[1], moved.actors), 270)
  const removed = removeActor(moved, 1)
  assert.equal(removed.actors[0].slot, 2)
  assert.equal(removed.actors[0].heading, 270)
  assert.equal(removed.actors[0].face, undefined)
  assert.deepEqual(removeActor(removed, 2), removed)
  const next = newActor(removed.actors)
  assert.equal(next?.slot, 1)
  const many = pair()
  while (many.actors.length < maxActors) {
    const extra = newActor(many.actors)
    assert.ok(extra)
    many.actors.push(extra)
  }
  assert.equal(newActor(many.actors), undefined)
  assert.ok(blockingLayoutSchema.safeParse(many).success)
  assert.equal(new Set(many.actors.map((a) => [a.x, a.y].join(','))).size, maxActors)
})

test('俯视图拒绝无效编号、重号、无效面向目标和越界落点', () => {
  const layout = pair()
  for (const patch of [
    { name: ' ' },
    { name: 'x'.repeat(41) },
    { appearance: 'a'.repeat(301) },
    { x: -0.1 },
    { y: 1.01 },
    { heading: -1 },
    { heading: 360 },
    { face: 1 },
    { face: 3 },
  ]) {
    assert.equal(blockingLayoutSchema.safeParse(changeActor(layout, 1, patch)).success, false)
  }
  for (const slot of [0, 2, 23, 1.1]) {
    const actors = [{ ...layout.actors[0], slot }, layout.actors[1]]
    assert.equal(blockingLayoutSchema.safeParse({ ...layout, actors }).success, false)
  }
  assert.equal(blockingLayoutSchema.safeParse({ ...layout, actors: [] }).success, false)
  assert.equal(
    blockingLinkSchema.safeParse({ snapshot: layout, sourceCardId: randomUUID() }).success,
    false,
  )
})

test('文字提示明确观众视角、双人相对方向和多人同排，重叠时不捏造朝向', () => {
  const layout = pair()
  const front = blockingDescription(layout)
  assert.match(front, /阿岚（red scarf）在画面左侧的前景（横向 23%，纵深 86%）/)
  assert.match(front, /阿岚在小青左边，阿岚更靠近镜头，两人相向/)
  assert.match(blockingDescription({ ...layout, camera: 'top' }), /小青在阿岚左边，小青更靠近镜头/)
  const overlap = changeActor(layout, 2, { name: '阿岚', x: 0.23, y: 0.86 })
  assert.ok(!blockingPositions(overlap)[0].target)
  assert.doesNotMatch(blockingDescription(overlap), /两人相向/)
  assert.match(blockingDescription(overlap), /阿岚（2号）/)
  layout.actors.push({ slot: 4, name: '雨生', x: 0.48, y: 0.14, heading: 90 })
  assert.match(
    blockingDescription(layout),
    /从左到右依次为阿岚、雨生、小青。\n从近到远依次为阿岚、小青与雨生。/,
  )
})

test('两人同在一侧和同一景别时，站位提示仍区分左右和前后', () => {
  const close = changeActor(pair(), 2, { x: 0.26, y: 0.73 })
  const [a, b] = blockingPositions(close)
  assert.match(
    a.instruction,
    /left of the other person, closer to the viewer, facing the other person/,
  )
  assert.match(b.instruction, /right of the other person, farther from the viewer/)
  const [reverse] = blockingPositions({ ...close, camera: 'top' })
  assert.match(reverse.instruction, /right of the other person, farther from the viewer/)
})

test('V5 按固定编号匹配，保留原描述、负向词、对白尾段和未匹配的位置', async () => {
  const recipe = naiV5RecipeSchema.parse({
    prompt: 'station',
    subjects: [
      { prompt: 'girl, Text: hello', negative: 'hat', center: [0.9, 0.2] },
      { prompt: 'boy', negative: 'cape', center: [0.1, 0.6] },
      { prompt: 'dog', negative: '', center: [0.45, 0.4] },
    ],
  })
  const original = structuredClone(recipe)
  const layout = pair()
  const result = await naiV5Service.preparePayload({
    recipe,
    sources: { references: [] },
    blocking: layout,
  })
  const { v4_prompt: positive, v4_negative_prompt: negative } = result.parameters
  const chars = positive.caption.char_captions
  assert.equal(positive.use_coords, true)
  assert.match(
    chars[0].char_caption,
    /^girl, on the left of the frame, foreground, .*screen right.*Text: hello$/,
  )
  assert.equal(chars[0].centers[0].x, 0.23)
  assert.equal(chars[1].centers[0].x, 0.77)
  assert.ok(chars[0].centers[0].y > chars[1].centers[0].y)
  assert.deepEqual(chars[2], { char_caption: 'dog', centers: [{ x: 0.45, y: 0.4 }] })
  const unwanted = negative.caption.char_captions
  assert.deepEqual(
    unwanted.map((c) => c.char_caption),
    ['hat', 'cape', ''],
  )
  assert.deepEqual(
    unwanted.map((c) => c.centers),
    chars.map((c) => c.centers),
  )
  assert.deepEqual(recipe, original)
  const manual = await naiV5Service.preparePayload({ recipe, sources: { references: [] } })
  assert.deepEqual(manual.parameters.v4_prompt.caption.char_captions[0], {
    char_caption: 'girl, Text: hello',
    centers: [{ x: 0.9, y: 0.2 }],
  })
  const sparse = removeActor(layout, 1)
  assert.deepEqual(
    blockingSubjects(recipe, sparse).map((s) => s.center?.[0]),
    [0.9, 0.77, 0.45],
  )
  assert.deepEqual(
    blockingSubjects({ subjects: [] }, sparse).map((s) => [s.slot, s.prompt]),
    [[2, '小青']],
  )
  assert.equal(blockingSubjects({ subjects: [] }, layout)[0].prompt, 'red scarf')
})

test('有透视标定的 V5 保留地平线、人物身高及朝向提示', async () => {
  const plane = { horizon: 0.3, eyeCm: 150 }
  const recipe = naiV5RecipeSchema.parse({
    plane,
    subjects: [{ prompt: 'artist', center: [0.3, 0.3], footing: { heightCm: 172, footY: 0.5 } }],
  })
  const [placed] = blockingSubjects(recipe, pair())
  assert.ok(placed.footing && placed.center)
  assert.equal(placed.footing.heightCm, 172)
  assert.ok(placed.footing.footY > 0.8)
  assert.equal(placed.center[1], standingProjection(plane, placed.footing).center)
  const payload = await naiV5Service.preparePayload({
    recipe,
    sources: { references: [] },
    blocking: pair(),
  })
  assert.match(
    payload.parameters.v4_prompt.caption.char_captions[0].char_caption,
    /foreground.*standing on level ground, 172 cm/,
  )
})

test('站位连线支持双向拖拽，无需照片，不占图片参考位，拦截重复、固定和锁定', () => {
  const create = (kind: string, props: object) =>
    boardItemSchema.parse({ ...frame, kind, id: randomUUID(), ...props })
  const source = create('blocking', { layout: pair() })
  const v5 = create('nai-v5', {
    recipe: {
      references: Array.from({ length: 6 }, () => ({ assetId: randomUUID(), role: 'style' })),
      img2img: { assetId: randomUUID() },
    },
  })
  const gpt = create('gpt-image', {
    recipe: { references: Array.from({ length: 16 }, () => ({ assetId: randomUUID() })) },
  })
  for (const card of [v5, gpt]) {
    assert.ok('recipe' in card)
    for (const result of [
      wireTarget({ origin: source, other: card, port: 'output' }),
      wireTarget({ origin: card, other: source, port: 'input' }),
    ]) {
      assert.ok(result)
      assert.equal(result.issue, undefined)
      assert.equal(result.source.id, source.id)
    }
    assert.match(
      wireTarget({
        origin: source,
        other: { ...card, blocking: { sourceCardId: source.id } },
        port: 'output',
      })!.issue!,
      /已连接/,
    )
    assert.match(
      wireTarget({
        origin: source,
        other: { ...card, blocking: { snapshot: pair() } },
        port: 'output',
      })!.issue!,
      /固定站位/,
    )
    assert.match(
      wireTarget({ origin: source, other: { ...card, status: 'running' }, port: 'output' })!.issue!,
      /正在生图/,
    )
    assert.match(
      wireTarget({ origin: source, other: { ...card, locked: true }, port: 'output' })!.issue!,
      /解锁/,
    )
  }
  assert.equal(wireTarget({ origin: source, other: source, port: 'output' }), undefined)
})

const workspace = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-blocking-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const command = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  const add = (item: object, boardId?: string) => {
    const id = randomUUID()
    command({ type: 'board.item.add', boardId, item: { ...frame, id, ...item } })
    return id
  }
  const update = (id: string, patch: object) => command({ type: 'board.item.update', id, patch })
  const gpt = (id: string) => findGptImageCard(store.project, id)!
  const v5 = (id: string) => findNaiV5Card(store.project, id)!
  return { store, command, add, update, gpt, v5 }
}

test('站位图可保存、恢复、锁定和断开，删除后保留最后布局，撤销恢复跟随', async (t) => {
  const { store, command, add, update, gpt, v5 } = await workspace(t)
  const id = add({ kind: 'blocking', layout: initialBlocking() })
  const link = { sourceCardId: id }
  const first = add({ kind: 'nai-v5', recipe: {}, blocking: link })
  const second = add({ kind: 'gpt-image', recipe: { prompt: 'scene' }, blocking: link })
  update(id, { layout: pair(), locked: true })
  assert.throws(() => update(id, { layout: initialBlocking() }), /解锁/)
  update(id, { locked: false })
  assert.throws(() => update(id, { blocking: link }), /不支持/)
  assert.throws(() => update(first, { layout: pair() }), /不支持/)
  assert.throws(() => update(first, { blocking: { sourceCardId: second } }), /站位图不存在/)
  update(first, { blocking: { snapshot: initialBlocking() } })
  const path = join(store.directory, 'stage.chiyo')
  store.save(path)
  store.open(path)
  assert.deepEqual(resolveBlocking(store.project, v5(first).blocking), initialBlocking())
  assert.deepEqual(resolveBlocking(store.project, gpt(second).blocking), pair())
  assert.equal([...boardAssetIds(store.project)].length, 0)
  command({ type: 'board.item.remove', id })
  assert.deepEqual(gpt(second).blocking, { snapshot: pair() })
  assert.deepEqual(v5(first).blocking, { snapshot: initialBlocking() })
  command({ type: 'history.undo' })
  assert.deepEqual(gpt(second).blocking, link)
  command({ type: 'history.redo' })
  assert.deepEqual(gpt(second).blocking, { snapshot: pair() })
  update(second, { blocking: null })
  assert.equal(gpt(second).blocking, undefined)
})

test('删除整张画布时，其他画布的生图节点也保留站位', async (t) => {
  const { store, command, add, v5 } = await workspace(t)
  const boardId = randomUUID()
  command({ type: 'board.add', id: boardId, name: '排练' })
  const sourceCardId = add({ kind: 'blocking', layout: pair() }, boardId)
  const id = add({ kind: 'nai-v5', recipe: {}, blocking: { sourceCardId } })
  command({ type: 'board.remove', boardId })
  assert.deepEqual(v5(id).blocking, { snapshot: pair() })
  assert.ok(resolveBlocking(store.project, v5(id).blocking))
})

test('GPT 和 V5 在入队时读取站位，排队后挪动人物或移除柜台不改本次请求或原始配方', async (t) => {
  const { store, update, add, gpt, v5 } = await workspace(t)
  const layout: BlockingLayout = pair()
  layout.obstacles = [
    {
      id: 1,
      name: '售票台',
      kind: 'counter',
      heightCm: 105,
      x: 0.6,
      y: 0.28,
      width: 0.3,
      height: 0.14,
    },
  ]
  const id = add({ kind: 'blocking', layout })
  const blocking = { sourceCardId: id }
  const first = add({ kind: 'gpt-image', recipe: { prompt: '雨夜车站' }, blocking })
  const second = add({ kind: 'nai-v5', recipe: { prompt: 'station' }, blocking })
  const empty = add({ kind: 'gpt-image', recipe: {}, blocking })
  const requests: string[] = []
  const settings = () =>
    aiSettingsSchema.parse({
      naiToken: 'test-token',
      gptImageApiKey: 'test-key',
      gptImageBaseUrl: 'https://relay.example/v1',
    })
  const fetchImpl: typeof fetch = async (_url, init) => {
    requests.push(String(init?.body))
    throw new Error('本地验证请求结束')
  }
  const gptQueue = new GptImageQueue(store, { settings, fetchImpl })
  const v5Queue = new NaiV5Queue(store, { settings, fetchImpl })
  assert.throws(() => gptQueue.runCard(empty), /提示词/)
  gptQueue.runCard(first)
  v5Queue.runCard(second)
  assert.throws(() => update(first, { blocking: null }), /正在生图/)
  update(id, { layout: initialBlocking() })
  const end = Date.now() + 5000
  while (gpt(first).status !== 'failed' || v5(second).status !== 'failed') {
    assert.ok(Date.now() < end, '本地请求检查超时')
    await pause(5)
  }
  assert.equal(requests.length, 2)
  const bodies = requests.map((body) => JSON.parse(body))
  assert.equal(
    bodies.find((body) => body.prompt)?.prompt,
    '雨夜车站\n\n' + blockingDescription(layout),
  )
  const payload = bodies.find((body) => body.parameters)
  assert.match(bodies.find((body) => body.prompt)?.prompt, /售票台.*挡住小青的下半身/)
  assert.match(payload.input, /counter.*105 cm tall/)
  assert.match(
    payload.parameters.v4_prompt.caption.char_captions[1].char_caption,
    /lower body obscured by the counter/,
  )
  assert.equal(payload.parameters.v4_prompt.caption.char_captions[0].centers[0].x, 0.23)
  assert.equal(gpt(first).recipe.prompt, '雨夜车站')
  assert.deepEqual(v5(second).recipe.subjects, [])
  assert.deepEqual(resolveBlocking(store.project, gpt(first).blocking), initialBlocking())
})
