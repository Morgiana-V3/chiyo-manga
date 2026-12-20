import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import sharp from 'sharp'

import { startMcp } from '@/main/module/mcp'
import { createProject, makeLayer } from '@/shared/model'
import { ProjectStore } from '@/main/module/project'
import { findCanvasBoard, isGenerationCard, cameraScene } from '@/shared/board/element'
import { renderStudio } from '@/shared/camera/camera-render'
import { analyzeCamera } from '@/shared/camera/camera-analysis'
import { cameraSetup, initialLens, shoulderShot } from '@/shared/camera/camera-stage'
import { packStage, placeStage } from '@/shared/stage/stage-model'

const actors = [
  { slot: 1, name: '夏', x: 0.3, y: 0.5, face: 2 },
  { slot: 2, name: '秋', x: 0.7, y: 0.5, face: 1 },
]
const table = { id: 1, kind: 'table', x: 0.4, y: 0.46, width: 0.2, height: 0.12 }

const host = async (t: TestContext, renderPage?: (id?: string) => Promise<string>) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-scene-rpc-'))
  const runtime = { root, dataDirectory: root, mode: 'test' as const, mcpConfig: '' }
  const store = new ProjectStore(root, runtime)
  const forbidden = () => {
    throw new Error('不应调用工作区截图、关闭或页面导出')
  }
  let shown = 0
  const close = await startMcp({
    store,
    screenshot: forbidden,
    show: () => {
      shown++
    },
    renderPage: renderPage ?? forbidden,
    setView: forbidden,
    closeWindow: forbidden,
    dragCanvas: forbidden,
    referenceDirectory: root,
  })
  t.after(async () => {
    close()
    await rm(root, { recursive: true, force: true })
  })
  const { port, token } = JSON.parse(await readFile(join(root, 'bridge.json'), 'utf8'))
  const rpc = async (name?: string, params?: unknown) => {
    const response = await fetch('http://127.0.0.1:' + port + '/rpc', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: name ? 'tools/call' : 'tools/list',
        params: { name: 'chiyo_' + name, arguments: params },
      }),
    })
    const data = await response.json()
    assert.ok(!data.error, data.error?.message)
    return data.result
  }
  const call = async (name: string, params: unknown) => {
    const result = await rpc(name, params)
    assert.ok(!result.isError, result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  const meta = () => ({ expected_revision: store.project.revision, operation_id: randomUUID() })
  const write = (name: string, params: object = {}) => call(name, { ...meta(), ...params })
  const execute = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  return { store, call, meta, write, execute, rpc, shown: () => shown, root, runtime }
}

test('MCP 验收单支持按书稿逐版取图、幂等写入、保护人工意见和保存重开', async (t) => {
  const colors = new Map<string, string>()
  const seen: string[] = []
  let duringRender: (() => void) | undefined
  const { store, rpc, call, execute, meta, root } = await host(t, async (pageId) => {
    assert.ok(pageId)
    seen.push(pageId)
    duringRender?.()
    const png = await sharp({
      create: { width: 700, height: 1050, channels: 3, background: colors.get(pageId) ?? 'white' },
    })
      .png()
      .toBuffer()
    return 'data:image/png;base64,' + png.toString('base64')
  })
  const { tools } = await rpc()
  for (const name of ['list', 'inspect', 'create', 'update']) {
    const tool = tools.find((entry: { name: string }) => entry.name === 'chiyo_review_' + name)
    assert.equal(tool.annotations.readOnlyHint, ['list', 'inspect'].includes(name))
  }
  const previous = store.project.activePageId
  const current = createProject().pages[0]
  const next = createProject().pages[0]
  const draft = {
    ...createProject().pages[0],
    name: '未采用的镜头',
    layers: [makeLayer('panel'), makeLayer('text', { text: '等等！' })],
  }
  const sourceCardId = randomUUID()
  const board_id = randomUUID()
  execute({ type: 'board.add', id: board_id, name: '第二页' })
  execute({ type: 'page.add', page: current })
  execute({ type: 'page.add', page: next })
  execute({
    type: 'page.add',
    page: draft,
    draftOf: current.id,
    boardPlacement: { boardId: board_id, id: sourceCardId, x: 0, y: 0, width: 200, height: 300 },
  })
  const start = await call('review_list', {})
  assert.deepEqual(
    start.pages.map((p: { pageId: string }) => p.pageId),
    [previous, current.id, draft.id, next.id],
  )
  assert.equal(start.pages[2].number, 2)
  assert.equal(start.pages[2].cards[0].reviews.length, 0)
  assert.equal((await call('review_list', { board_id: null })).pages.length, 0)
  assert.ok((await rpc('review_create', { sourceCardId, ...meta() })).isError)
  const creation = { sourceCardId, board_id, ...meta() }
  const { id, progress } = await call('review_create', creation)
  assert.equal(progress.pending, 5)
  assert.equal((await call('review_create', creation)).id, id)
  const scoped = await call('review_list', { board_id })
  assert.equal(scoped.pages.length, 1)
  assert.equal(scoped.pages[0].cards[0].reviews[0].id, id)
  colors.set(draft.id, '#ff0000')
  const revision = store.project.revision
  const { content } = await rpc('review_inspect', { id, board_id })
  const report = JSON.parse(content[0].text)
  assert.equal(report.revision, revision)
  assert.deepEqual(seen, [previous, draft.id, next.id])
  assert.equal(report.pages[1].role, 'current')
  assert.equal(report.pages[1].panels[0].index, 1)
  assert.equal(report.pages[1].lettering[0].text, '等等！')
  assert.equal(report.pages[0].height, 960)
  assert.equal(report.pages[1].height, 1050)
  assert.equal(content.length, 4)
  assert.equal(content[2].mimeType, 'image/png')
  const sample = await sharp(Buffer.from(content[2].data, 'base64')).raw().toBuffer()
  assert.deepEqual([...sample.subarray(0, 3)], [255, 0, 0])
  assert.equal(store.project.revision, revision)
  const result = {
    id,
    board_id,
    ...meta(),
    checks: [
      { key: 'action', status: 'reject', reason: '第三格缺过渡' },
      { key: 'story', status: 'pass' },
    ],
  }
  const receipt = await call('review_update', result)
  assert.equal(receipt.node.review.checks.action.by, 'ai')
  assert.equal((await call('review_update', result)).replayed, true)
  assert.ok((await rpc('review_update', { ...result, operation_id: randomUUID() })).isError)
  execute({
    type: 'board.item.update',
    id,
    boardId: board_id,
    patch: { review: { checks: [{ key: 'action', status: 'reject', reason: '改成右手接票' }] } },
  })
  assert.match((await rpc('review_update', { ...result, ...meta() })).content[0].text, /人工结论/)
  const file = join(root, '[验收] 本页.chiyo')
  store.save(file)
  store.open(file)
  const restored = await call('review_inspect', { board_id, id: sourceCardId })
  assert.equal(
    restored.reviews[0].checks.find((c: { key: string }) => c.key === 'action').reason,
    '改成右手接票',
  )
  assert.equal(restored.reviews[0].progress.pass, 1)
  store.updateCurrent({
    mutate: (draftProject) => {
      const changed = draftProject.pages.find((p) => p.id === draft.id)!
      changed.layers.push(makeLayer('panel'))
      return true
    },
    isHistoryEnabled: true,
  })
  const changed = await call('review_inspect', { board_id, id })
  assert.equal(changed.reviews[0].progress.pass, 0)
  assert.equal(changed.reviews[0].progress.reject, 1)
  duringRender = () => {
    duringRender = undefined
    execute({ type: 'project.rename', name: '已改稿' })
  }
  assert.match((await rpc('review_inspect', { id, board_id })).content[0].text, /工程已变化/)
})

test('MCP 发现七个独立工具，读操作不要求写入凭据，生成图与节点使用相同像素', async (t) => {
  const { rpc, store, write, shown } = await host(t)
  const { tools } = await rpc()
  for (const key of [
    'blocking_create',
    'blocking_update',
    'blocking_continue',
    'camera_create',
    'camera_adjust',
    'camera_preview',
    'camera_analyze',
  ]) {
    const info = tools.find((tool: { name: string }) => tool.name === 'chiyo_' + key)
    assert.ok(info?.description)
    const isRead = key === 'camera_preview' || key === 'camera_analyze'
    assert.equal(info.annotations.readOnlyHint, isRead)
    assert.equal(info.inputSchema.required.includes('expected_revision'), !isRead)
    assert.equal(info.inputSchema.required.includes('operation_id'), !isRead)
    assert.equal(info.inputSchema.additionalProperties, false)
  }
  const plan = await write('blocking_create', { actors, obstacles: [table] })
  const shot = await write('camera_create', {
    sourceCardId: plan.id,
    lens: { ratio: '3:4', focalMm: 45 },
  })
  const camera = store.project.board?.items[1]
  assert.ok(camera?.kind === 'camera')
  const frame = renderStudio(cameraScene(store.project, camera), 400)
  const reply = await rpc('camera_preview', { id: shot.id, edge: 400, labels: false })
  assert.equal(reply.content[1].mimeType, 'image/png')
  const png = Buffer.from(reply.content[1].data, 'base64')
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [300, 400])
  assert.ok(data.equals(Buffer.from(frame.pixels.buffer)))
  const before = structuredClone(store.project)
  const trial = await rpc('camera_preview', {
    id: shot.id,
    preset: 'opposite',
    lens: { ratio: '16:9' },
  })
  const report = JSON.parse(trial.content[0].text)
  assert.deepEqual([report.width, report.height], [640, 360])
  assert.equal(report.axis.crossed, true)
  assert.equal(report.axis.screenReversed, true)
  assert.equal(report.trial, true)
  assert.deepEqual(store.project, before)
  assert.equal(store.past.length, 2)
  assert.equal(store.operations.size, 2)
  assert.equal(shown(), 2)
})

test('场景模型只向 MCP 暴露索引，镜头能沿用灰模、锁定机位和解除锁定', async (t) => {
  const { call, execute, write, rpc } = await host(t)
  const model = packStage('入口.glb', [-2, 0, -2, 2, 0, -2, 0, 3, -2], [0, 1, 2])
  execute({ type: 'board.scene.add', model })
  const context = await call('get_context', {})
  assert.deepEqual(context.project.stageModels, [{ id: model.id, name: model.name }])
  const stage = placeStage(model)
  const plan = await write('blocking_create', { stage })
  const next = await write('blocking_continue', { sourceCardId: plan.id })
  const camera = await write('camera_create', { sourceCardId: next.id, lens: { focalMm: 22 } })
  const shot = await call('camera_analyze', { id: camera.id })
  assert.deepEqual(shot.stage, stage)
  assert.ok(shot.lens.fixed)
  assert.equal(shot.lens.focalMm, 22)
  const preview = await rpc('camera_preview', { id: camera.id, labels: false })
  assert.equal(preview.content[1].mimeType, 'image/png')
  await write('camera_adjust', { id: camera.id, lens: { fixed: null } })
  await write('blocking_update', { id: next.id, stage: null })
  const unlinked = await call('camera_analyze', { id: camera.id })
  assert.equal(unlinked.stage, undefined)
  assert.equal(unlinked.lens.fixed, undefined)
})

test('续格独立保留道具、人物编号及对照关系，局部走位和增删只影响新格', async (t) => {
  const { store, write, call } = await host(t)
  const first = await write('blocking_create', { actors, obstacles: [table], x: 10, y: 20 })
  assert.equal(first.node.layout.obstacles[0].heightCm, 75)
  const next = await write('blocking_continue', {
    sourceCardId: first.id,
    actors: [
      { slot: 1, x: 0.18 },
      { slot: 2, heading: 180 },
    ],
    camera: 'left',
  })
  assert.deepEqual(next.node.previous, { sourceCardId: first.id })
  assert.match(next.movement, /向左移动/)
  assert.equal(next.node.layout.actors[0].face, 2)
  assert.equal(next.node.layout.actors[1].face, undefined)
  assert.equal(next.node.layout.obstacles[0].width, 0.2)
  const shot = await write('camera_create', { sourceCardId: next.id })
  const changed = await write('blocking_update', {
    id: next.id,
    actors: [{ slot: 3, x: 0.9, y: 0.1 }],
    removeActors: [2],
    obstacles: [{ id: 1, kind: 'wall' }],
  })
  const layout = changed.node.layout
  assert.equal(layout.actors[0].face, undefined)
  assert.equal(layout.actors[0].heading, 90)
  assert.equal(layout.obstacles[0].heightCm, 230)
  assert.deepEqual(
    (await call('camera_analyze', { id: shot.id })).subjects.map((p: { slot: number }) => p.slot),
    [1, 3],
  )
  const removed = await write('blocking_update', { id: next.id, removeObstacles: [1] })
  assert.equal(removed.node.layout.obstacles, undefined)
  assert.deepEqual(JSON.parse(JSON.stringify(store.project.board?.items[0])), first.node)
})

test('续格自动对照唯一的上格镜头，试拍优先对比原机位，多候选时等待指定', async (t) => {
  const { write, call, execute } = await host(t)
  const first = await write('blocking_create', { actors })
  const next = await write('blocking_continue', { sourceCardId: first.id, camera: 'top' })
  const previous = await write('camera_create', { sourceCardId: first.id })
  const { id } = await write('camera_create', { sourceCardId: next.id })
  const baseline = await call('camera_analyze', { id })
  assert.equal(baseline.comparisonSource, 'previous_camera')
  assert.equal(baseline.compareTo, previous.id)
  assert.equal(baseline.axis.crossed, true)
  const trial = await call('camera_analyze', { id, preset: 'high' })
  assert.equal(trial.compareTo, id)
  assert.equal(trial.axis.crossed, false)
  const other = await write('camera_create', { sourceCardId: first.id, preset: 'opposite' })
  const ambiguous = await call('camera_analyze', { id })
  assert.deepEqual(ambiguous.candidates, [previous.id, other.id])
  assert.equal(ambiguous.axis.crossed, null)
  assert.equal((await call('camera_analyze', { id, compareTo: other.id })).axis.crossed, false)
  assert.equal((await call('camera_analyze', { id: next.id })).comparisonSource, 'previous_plan')
  execute({ type: 'board.item.remove', id: first.id })
  const frozen = await call('camera_analyze', { id: next.id })
  assert.equal(frozen.comparisonSource, 'previous_snapshot')
  assert.equal(frozen.axis.crossed, true)
})

test('单人试拍、接入站位图、反打、阻挡和解除来源，画外人物不返回假中心点', async (t) => {
  const { write, call } = await host(t)
  const scene = await write('blocking_create', {
    actors,
    obstacles: [
      { ...table, kind: 'wall' },
      {
        id: 2,
        name: '前墙',
        kind: 'wall',
        x: 0.16,
        y: 0.65,
        width: 0.26,
        height: 0.03,
        heightCm: 350,
      },
    ],
  })
  const camera = await write('camera_create', { setup: 'single', preset: 'low' })
  assert.equal((await call('camera_analyze', { id: camera.id })).subjects.length, 1)
  const shot = await write('camera_adjust', {
    id: camera.id,
    sourceCardId: scene.id,
    preset: 'level',
    lens: { focalMm: 55 },
  })
  const view = await call('camera_analyze', { id: shot.id })
  assert.equal(view.lens.focalMm, 55)
  assert.equal(view.subjects[0].sightBlockedBy, 1)
  assert.equal(view.subjects[0].visible, false)
  assert.equal(view.subjects[0].blocker, '前墙')
  assert.deepEqual(view.subjects[0].occludedBy, { obstacleId: 2 })
  assert.equal(view.subjects[0].center, undefined)
  assert.equal(view.axis.crossed, null)
  const first = await write('camera_adjust', { id: shot.id, preset: 'shoulder' })
  const second = await write('camera_create', { sourceCardId: scene.id, preset: 'reverse' })
  const reverse = await call('camera_analyze', { id: second.id, compareTo: first.id })
  assert.equal(reverse.axis.crossed, false)
  assert.equal(reverse.lens.focus, 1)
  const detached = await write('camera_adjust', {
    id: camera.id,
    sourceCardId: null,
    setup: 'depth',
    lens: { focus: null },
  })
  assert.equal(detached.node.blocking, undefined)
  assert.equal(detached.node.setup, 'depth')
  assert.equal(detached.node.lens.focus, undefined)
})

test('按原始请求去重，重启恢复、后续移动和撤销后均不重复切换或建卡', async (t) => {
  const { store, call, meta, write, execute, rpc, root, runtime, shown } = await host(t)
  const request = { ...meta(), actors }
  const first = await call('blocking_create', request)
  const move = { ...meta(), id: first.id, actors: [{ slot: 1, x: 0.41 }] }
  await call('blocking_update', move)
  await write('blocking_update', { id: first.id, actors: [{ slot: 1, x: 0.21 }] })
  const once = await call('blocking_create', request)
  assert.equal(once.id, first.id)
  assert.equal(once.replayed, true)
  assert.equal(once.applied_revision, first.revision)
  assert.equal((await call('blocking_update', move)).node.layout.actors[0].x, 0.21)
  assert.equal(shown(), 3)
  assert.equal(store.project.board?.items.length, 1)
  assert.equal((await rpc('blocking_create', { ...request, title: '另一条请求' })).isError, true)
  const receipt = await call('get_operation', { operation_id: request.operation_id })
  assert.equal(receipt.tool.cardId, first.id)
  const recovered = new ProjectStore(root, runtime)
  assert.deepEqual(recovered.operations.get(request.operation_id), receipt)
  const create = { ...meta(), sourceCardId: first.id }
  await call('blocking_continue', create)
  execute({ type: 'history.undo' })
  const replay = await call('blocking_continue', create)
  assert.equal(replay.node, null)
  assert.equal(store.project.board?.items.length, 1)
})

test('命名画布的站位或镜头可原子连至生图卡，跨画布和覆盖已有连线被拒绝', async (t) => {
  const { store, execute, write, rpc, meta } = await host(t)
  const main = await write('blocking_create')
  const board_id = randomUUID()
  execute({ type: 'board.add', id: board_id, name: '第二页' })
  const targetCardId = randomUUID()
  execute({
    type: 'board.item.add',
    boardId: board_id,
    item: {
      kind: 'gpt-image',
      title: '等待确认',
      id: targetCardId,
      x: 40,
      y: 90,
      width: 320,
      height: 380,
      recipe: {},
      status: 'idle',
      runAssetIds: [],
    },
  })
  const board = () => findCanvasBoard(store.project, board_id)?.items ?? []
  const shot = await write('camera_create', { board_id, targetCardId, preset: 'overhead' })
  const card = board()[0]
  assert.ok(card && isGenerationCard(card))
  assert.deepEqual(card.blocking, { sourceCardId: shot.id })
  assert.equal(card.status, 'idle')
  assert.equal(store.project.generations.length, 0)
  const before = structuredClone(store.project)
  for (const [name, params] of [
    ['blocking_create', { targetCardId }],
    ['camera_create', { sourceCardId: main.id }],
    ['camera_preview', { id: main.id }],
    ['camera_analyze', { id: shot.id, compareTo: main.id }],
  ] as const) {
    const data = await rpc(name, {
      board_id,
      ...(name.endsWith('create') ? meta() : {}),
      ...params,
    })
    assert.ok(data.isError)
    assert.deepEqual(store.project, before)
  }
  execute({ type: 'history.undo' })
  assert.equal(board().length, 1)
  const restored = board()[0]
  assert.ok(restored && isGenerationCard(restored))
  assert.equal(restored.blocking, undefined)
})

test('拒绝越界、新增数据不全、无效朝向或对焦、锁定、旧版本和并发写入', async (t) => {
  const { store, meta, write, rpc, execute } = await host(t)
  const { id } = await write('blocking_create', { actors })
  const before = structuredClone(store.project)
  for (const args of [
    { actors: [{ slot: 3, x: 0.4 }] },
    { actors: [{ slot: 1, y: -1 }] },
    { actors: [{ slot: 2, face: 2 }] },
    { actors: [{ slot: 1, face: 3 }] },
    {
      actors: [
        { slot: 1, x: 0.3 },
        { slot: 1, y: 0.1 },
      ],
    },
    { obstacles: [{ ...table, x: 0.9 }] },
    {
      obstacles: [
        { ...table, id: 1 },
        { ...table, id: 1 },
      ],
    },
    { removeActors: [1, 2] },
    { removeActors: [3] },
    { removeActors: [1], actors: [{ slot: 1, x: 0.3 }] },
    { camera: 'top', expected_revision: 0 },
    { badField: 1 },
    {},
  ]) {
    const output = await rpc('blocking_update', { ...meta(), id, ...args })
    assert.ok(output.isError, JSON.stringify(args))
  }
  for (const params of [
    { sourceCardId: id, setup: 'single' },
    { lens: { focus: 3 } },
    { setup: 'single', preset: 'reverse' },
    { lens: { pitch: 98 } },
  ]) {
    assert.ok((await rpc('camera_create', { ...meta(), ...params })).isError)
  }
  for (const flag of ['isBusy', 'isEditing'] as const) {
    store[flag] = true
    assert.ok((await rpc('blocking_create', meta())).isError)
    assert.ok(!(await rpc('camera_analyze', { id })).isError)
    store[flag] = false
  }
  assert.deepEqual(store.project, before)
  execute({ type: 'board.item.update', id, patch: { locked: true } })
  assert.ok((await rpc('blocking_update', { ...meta(), id, camera: 'top' })).isError)
})

test('越轴与人物换位分别判断，顶拍、压线和缺少对照不强行判定', () => {
  const scene = { ...cameraSetup('parallel'), lens: initialLens() }
  const trial = (yaw: number, pitch = 0) =>
    analyzeCamera({ ...scene, lens: { ...scene.lens, yaw, pitch } }, scene).axis
  assert.equal(trial(180).crossed, true)
  assert.equal(trial(-20).crossed, false)
  assert.equal(trial(90).status, 'on_axis')
  assert.equal(trial(170, 90).crossed, null)
  const swap = analyzeCamera(
    { ...scene, actors: scene.actors.map((a) => ({ ...a, x: 1 - a.x })) },
    scene,
  )
  assert.equal(swap.axis.screenReversed, true)
  assert.equal(swap.axis.status, 'axis_changed')
  assert.equal(swap.axis.crossed, null)
  assert.equal(analyzeCamera(scene).axis.status, 'no_reference')
  assert.throws(() => analyzeCamera(scene, scene, [1, 1]), /不同人物/)
  const first = shoulderShot({ scene, isReversed: false })!
  const second = shoulderShot({ scene, isReversed: true })!
  assert.equal(
    analyzeCamera({ ...scene, lens: second }, { ...scene, lens: first }).axis.crossed,
    false,
  )
})
