import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import sharp from 'sharp'

import { localPoint, layerPaperPoint } from '@/shared/panel/panel-geometry'
import { startMcp, connectionConfig } from '@/main/module/mcp'
import { ProjectStore } from '@/main/module/project'
import { WorkspaceAgent } from '@/main/module/workspace'
import { aiSettingsSchema } from '@/shared/review/annotations'
import { actionSchema, makeLayer } from '@/shared/model'
import { initialLens } from '@/shared/camera/camera-stage'
import { proposalSteps } from '@/shared/action-description'
import { operation } from '@/main/module/canvas'
import type { CanvasFocus } from '@/shared/agent/workspace-agent'

const fixture = async (t: TestContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'chiyo-mcp-test-'))
  const store = new ProjectStore(directory, {
    root: directory,
    dataDirectory: directory,
    mode: 'test',
    ...connectionConfig(directory, process.cwd()),
  })
  const run = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  const boardId = randomUUID()
  const itemId = randomUUID()
  const cameraId = randomUUID()
  const pageId = randomUUID()
  const panel = makeLayer('panel', {
    name: '雨中',
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    strokeWidth: 0,
  })
  const frame = { x: 0, y: 0, width: 420, height: 630, z: 1 }
  run({ type: 'board.add', id: boardId, name: '分镜台' })
  run({
    type: 'board.item.add',
    boardId,
    item: {
      ...frame,
      id: cameraId,
      kind: 'camera',
      title: '街口',
      setup: 'parallel',
      lens: initialLens(),
    },
  })
  panel.storyboardShot = { cameraId, subjectsOnly: true }
  run({
    type: 'page.add',
    draftOf: 'standalone',
    page: {
      ...store.project.pages[0],
      id: pageId,
      name: '第一幕',
      storyboard: true,
      layers: [panel],
    },
    boardPlacement: { ...frame, id: itemId, boardId },
    activate: false,
  })
  run({ type: 'page.select', id: pageId, layerId: panel.id })
  const focus: CanvasFocus = {
    projectId: store.project.id,
    revision: store.project.revision,
    documentSession: store.projectSession,
    kind: 'board',
    boardId,
    selectedId: itemId,
    selectedIds: [itemId],
    editingItemId: itemId,
  }
  const png = await sharp({ create: { width: 24, height: 36, channels: 3, background: '#eff9f1' } })
    .png()
    .toBuffer()
  const render = async () => 'data:image/png;base64,' + png.toString('base64')
  let front = 0
  const stop = await startMcp({
    store,
    screenshot: async () => png,
    show: () => {
      front++
    },
    renderPage: render,
    setView: async () => ({}),
    closeWindow: () => {},
    dragCanvas: async () => ({}),
    referenceDirectory: directory,
    readFocus: async () => focus,
  })
  t.after(async () => {
    stop()
    await rm(directory, { recursive: true, force: true })
  })
  const { token, port } = JSON.parse(await readFile(join(directory, 'bridge.json'), 'utf8'))
  const rpc = async (name?: string, args: unknown = {}) => {
    const response = await fetch('http://127.0.0.1:' + port + '/rpc', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: name ? 'tools/call' : 'tools/list',
        params: name ? { name, arguments: args } : {},
      }),
    })
    const data = await response.json()
    assert.equal(data.error, undefined)
    if (data.result.isError) {
      throw new Error(data.result.content[0].text)
    }
    return data.result
  }
  const call = async (name: string, args: unknown = {}) =>
    JSON.parse((await rpc(name, args)).content[0].text)
  const plan = {
    board_id: boardId,
    expected_project_id: focus.projectId,
    expected_session: focus.documentSession,
    expected_revision: focus.revision,
  }
  const split = {
    type: 'storyboard.split',
    id: itemId,
    panelRefOrId: panel.id,
    from: [100, 290],
    to: [900, 290],
    gap: 20,
    newRef: 'cut',
  }
  const bind = {
    type: 'storyboard.bind',
    id: itemId,
    panelRefOrId: 'cut',
    cameraId,
    subjectsOnly: false,
  }
  return {
    rpc,
    call,
    store,
    focus,
    run,
    render,
    boardId,
    itemId,
    pageId,
    cameraId,
    panel,
    plan,
    split,
    bind,
    front: () => front,
  }
}

test('同一分镜在画布 AI 和 MCP 中共享节点、选区、无框轮廓、镜头与实图', async (t) => {
  const { store, focus, render, rpc, itemId, pageId, panel, cameraId } = await fixture(t)
  const result = await rpc('chiyo_get_canvas', { include_preview: true })
  const external = JSON.parse(result.content[0].text)
  assert.equal(external.canvas.editing.pageId, pageId)
  assert.equal(external.canvas.editing.panelId, panel.id)
  const detail = external.details[0]
  assert.equal(detail.item.id, itemId)
  assert.equal(detail.item.panels[0].borderless, true)
  assert.deepEqual(detail.layers[0].paperVertices, [
    [100, 100],
    [900, 100],
    [900, 700],
    [100, 700],
  ])
  assert.deepEqual(detail.layers[0].storyboardShot, { cameraId, subjectsOnly: true })
  assert.equal(result.content[1].mimeType, 'image/jpeg')
  assert.doesNotMatch(result.content[0].text, /apiKey|mcpConfig|recovery\.json|外部不可见/)
  let isChecked = false
  const agent = new WorkspaceAgent(store, {
    settings: () => aiSettingsSchema.parse({ apiKey: 'fixture-key' }),
    renderPage: render,
    fetchImpl: async (_url, options) => {
      const { messages } = JSON.parse(String(options?.body))
      assert.ok(messages[0].content.includes(external.vocabulary))
      assert.deepEqual(
        JSON.parse(messages[1].content.replace(/^当前画布清单：/, '')),
        external.canvas,
      )
      const { previewIndex, ...expected } = detail
      assert.equal(previewIndex, 0)
      assert.deepEqual(JSON.parse(messages[2].content[1].text), expected)
      assert.equal(
        messages[2].content[2].image_url.url,
        'data:image/jpeg;base64,' + result.content[1].data,
      )
      isChecked = true
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ reply: '已读取' }) } }],
      })
    },
  })
  const { projectId, revision, boardId, selectedId, selectedIds, editingItemId } = focus
  await agent.send({
    requestId: randomUUID(),
    projectId,
    revision,
    boardId,
    selectedId,
    selectedIds,
    editingItemId,
    model: 'test',
    mode: 'ask',
    messages: [{ role: 'user', text: '外部不可见' }],
  })
  assert.ok(isChecked)
})

test('工具清单保持轻量，动作参数按需可读，未降低服务端校验', async (t) => {
  const { rpc, call, store } = await fixture(t)
  const list = await rpc()
  assert.ok(JSON.stringify(list).length < 90000)
  for (const [family, types] of [
    ['action', actionSchema.options],
    ['canvas', operation.options],
  ] as const) {
    const catalog = await call('chiyo_describe_action', { family })
    assert.deepEqual(
      catalog.types,
      types.map((o) => o.shape.type.value),
    )
    for (const type of catalog.types) {
      const { inputSchema } = await call('chiyo_describe_action', { family, type })
      assert.equal(inputSchema.properties.type.const, type)
      assert.ok(JSON.stringify(inputSchema).length < 75000)
    }
  }
  const revision = store.project.revision
  await assert.rejects(
    call('chiyo_frontend_action', {
      expected_revision: revision,
      operation_id: randomUUID(),
      action: { type: 'panel.split' },
    }),
  )
  await assert.rejects(
    call('chiyo_describe_action', { family: 'canvas', type: 'history.undo' }),
    /未知操作/,
  )
  await assert.rejects(call('constructor'), /未知工具/)
  assert.equal(store.project.revision, revision)
})

test('切格可调换镜头归属。预检不写入，方案可逐项查看、采纳、整组撤销', async (t) => {
  const { call, store, run, focus, plan, split, bind, front, pageId, itemId } = await fixture(t)
  const preview = await call('chiyo_plan_canvas', { ...plan, operations: [split] })
  assert.equal(preview.changed[0].id, itemId)
  assert.deepEqual(
    preview.changed[0].panels.map((p: { storyboardShot: unknown }) => !!p.storyboardShot),
    [false, true],
  )
  const operations = [{ ...split, swapShot: true }, bind]
  const second = await call('chiyo_plan_canvas', { ...plan, operations })
  assert.deepEqual(
    second.changed[0].panels.map(
      (p: { storyboardShot: { subjectsOnly: boolean } }) => p.storyboardShot.subjectsOnly,
    ),
    [true, false],
  )
  assert.equal(front(), 0)
  assert.equal(store.proposals.length, 0)
  const proposal = await call('chiyo_plan_canvas', {
    ...plan,
    operations,
    mode: 'propose',
    title: '两格',
    reason: '两个取景范围',
  })
  assert.equal(store.project.revision, focus.revision)
  assert.equal(front(), 1)
  assert.equal(proposal.status, 'pending')
  const steps = proposalSteps(store.proposals[0], store.project)
  assert.equal(steps.length, 2)
  assert.match(steps[0], /雨中.*切分/)
  assert.match(steps[1], /绑定镜头.*街口/)
  const layers = () => store.project.pages.find((page) => page.id === pageId)?.layers
  assert.equal(layers()?.length, 1)
  await call('chiyo_adopt_proposal', { proposal_id: proposal.proposalId, step_delay_ms: 100 })
  assert.equal(layers()?.length, 2)
  await assert.rejects(call('chiyo_plan_canvas', { ...plan, operations }), /版本/)
  run({ type: 'history.undo' })
  assert.equal(layers()?.length, 1)
  assert.equal(layers()?.[0].storyboardShot?.subjectsOnly, true)
})

test('总览不猜画布，明确切换画布不沿用选区，旧会话和错误镜头不会留下半次编辑', async (t) => {
  const { store, focus, call, plan, split, bind, itemId, front } = await fixture(t)
  focus.kind = 'boards-overview'
  const overview = await call('chiyo_get_canvas')
  assert.equal(overview.canvas, null)
  assert.equal(overview.boards.length, 2)
  assert.equal((await call('chiyo_get_canvas', { board_id: null })).canvas.selection, undefined)
  await assert.rejects(call('chiyo_get_canvas', { board_id: null, item_ids: [itemId] }), /节点不在/)
  focus.kind = 'board'
  const args = {
    ...plan,
    mode: 'propose',
    title: '拒绝过期',
    reason: '测试',
    operations: [split, bind],
  }
  await assert.rejects(call('chiyo_plan_canvas', { ...args, expected_session: 999 }), /会话/)
  await assert.rejects(
    call('chiyo_plan_canvas', { ...args, expected_project_id: randomUUID() }),
    /工程/,
  )
  await assert.rejects(
    call('chiyo_plan_canvas', { ...args, operations: [split, { ...bind, cameraId: itemId }] }),
    /镜头/,
  )
  await assert.rejects(call('chiyo_plan_canvas', { ...args, board_id: null }), /当前画布/)
  assert.equal(front(), 0)
  assert.equal(store.proposals.length, 0)
  assert.equal(store.project.revision, focus.revision)
  focus.revision++
  await assert.rejects(call('chiyo_get_canvas'), /正在切换/)
})

test('画布 AI 与 MCP 从空白建立分镜、排格、接镜头和对白，原稿与活动页不变', async (t) => {
  const { store, boardId, call, plan, focus, pageId } = await fixture(t)
  const operations = [
    { type: 'storyboard.create', title: '追问', ref: 'p' },
    { type: 'layout.apply', id: 'p', templateId: 'four-grid', slotRefs: ['first'] },
    { type: 'camera.create', ref: 'cam', title: '月台的两个人', setup: 'dialogue' },
    {
      type: 'storyboard.bind',
      id: 'p',
      panelRefOrId: 'first',
      cameraId: 'cam',
      subjectsOnly: true,
    },
    {
      type: 'lettering.place',
      id: 'p',
      panelRefOrId: 'first',
      kind: 'balloon',
      text: '等等我！',
      vertical: true,
    },
  ]
  const dry = await call('chiyo_plan_canvas', { ...plan, operations })
  assert.equal(dry.steps.length, 5)
  assert.equal(dry.changed.length, 2)
  const agent = new WorkspaceAgent(store, {
    settings: () => aiSettingsSchema.parse({ apiKey: 'fixture-key' }),
    fetchImpl: async () =>
      Response.json({
        choices: [{ message: { content: JSON.stringify({ reply: '五项修改', operations }) } }],
      }),
  })
  const before = store.project.pages.length
  await agent.send({
    projectId: focus.projectId,
    revision: focus.revision,
    boardId,
    requestId: randomUUID(),
    mode: 'edit',
    model: 'fixture',
    messages: [{ role: 'user', text: '搭建追问分镜' }],
  })
  assert.equal(store.project.revision, focus.revision + 1)
  assert.equal(store.project.pages.length, before + 1)
  assert.equal(store.project.activePageId, pageId)
  focus.revision = store.project.revision
  const page = store.project.pages.find((p) => p.name === '追问')!
  assert.ok(page.storyboard)
  assert.equal(page.adopted, false)
  const linked = page.layers.find((l) => l.storyboardShot)!
  const balloon = page.layers.find((l) => l.kind === 'balloon')!
  const card = store.project.boards
    ?.find((b) => b.id === boardId)
    ?.items.find((i) => i.kind === 'page' && i.pageId === page.id)
  assert.ok(card)
  const report = await call('chiyo_get_canvas', { item_ids: [card.id] })
  const subjects = report.details[0].layers.find(
    (l: { id: string }) => l.id === linked.id,
  ).shotSubjects
  assert.equal(subjects.length, 2)
  assert.equal(balloon.parentId, linked.id)
  for (const { paperBounds: box } of subjects) {
    assert.ok(
      balloon.x + balloon.width < box.left ||
        balloon.x > box.right ||
        balloon.y + balloon.height < box.top ||
        balloon.y > box.bottom,
      '对白避开镜头人物',
    )
  }
  const snapshot = structuredClone(page)
  const copy = await call('chiyo_plan_canvas', {
    ...plan,
    expected_revision: focus.revision,
    mode: 'propose',
    title: '用同样格框',
    reason: '仅复制格框',
    operations: [
      {
        type: 'storyboard.create',
        sourceCardId: card.id,
        title: '格框',
        ref: 'new',
        slotRefs: ['first'],
      },
    ],
  })
  await call('chiyo_adopt_proposal', { proposal_id: copy.proposalId, step_delay_ms: 100 })
  const next = store.project.pages.find((p) => p.name === '格框')!
  assert.equal(next.layers.length, 4)
  assert.ok(
    next.layers.every(
      (l) => l.kind === 'panel' && !l.storyboardShot && !snapshot.layers.some((o) => o.id === l.id),
    ),
  )
  assert.deepEqual(
    store.project.pages.find((p) => p.id === page.id),
    snapshot,
  )
})

test('同格改文字或格名时预检可见变更。指定位置不被自动避让覆盖，旋转斜格内含尾尖', async (t) => {
  const { run, call, plan, panel, itemId, pageId, store } = await fixture(t)
  const patch = {
    type: 'shot.set',
    id: itemId,
    panelRefOrId: panel.id,
    name: '收信',
    prompt: '人物在右侧',
  }
  const result = await call('chiyo_plan_canvas', { ...plan, operations: [patch] })
  assert.equal(result.changed[0].id, itemId)
  assert.equal(result.layerChanges[0].modified[0].name, '收信')
  const vertices = [
    [0.2, 0],
    [1, 0],
    [0.8, 1],
    [0, 1],
  ]
  run({
    type: 'layer.update',
    pageId,
    id: panel.id,
    patch: { shape: 'polygon', vertices, rotation: 18 },
  })
  const place = {
    type: 'lettering.place',
    id: itemId,
    panelRefOrId: panel.id,
    kind: 'balloon',
    text: '好。',
    vertical: true,
  }
  const proposal = await call('chiyo_plan_canvas', {
    ...plan,
    expected_revision: store.project.revision,
    mode: 'propose',
    title: '位置',
    reason: '检查位置',
    operations: [place, { ...place, x: 315, y: 212, width: 103, height: 149, text: '指定' }],
  })
  await call('chiyo_adopt_proposal', { proposal_id: proposal.proposalId, step_delay_ms: 100 })
  const layers = store.project.pages.find((p) => p.id === pageId)!.layers
  const pinned = layers.find((l) => l.text === '指定')!
  assert.deepEqual([pinned.x, pinned.y, pinned.width, pinned.height], [315, 212, 103, 149])
  const auto = layers.find((l) => l.text === '好。')!
  const target = layers.find((l) => l.id === panel.id)!
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1], ...(auto.tails ?? []).map((t) => t.tip)]) {
    const [x, y] = localPoint(target, layerPaperPoint(auto, [auto.width * u, auto.height * v]))
    assert.ok(y >= 0 && y <= target.height)
    const left = 0.2 * (1 - y / target.height)
    assert.ok(x / target.width >= left && x / target.width <= left + 0.8)
  }
})

test('复制的 stdio 入口可握手、查询工具与画布，并拒绝切换实例后继续写入', async (t) => {
  const { store, focus } = await fixture(t)
  const config = JSON.parse(store.runtime.mcpConfig).mcpServers.chiyo
  const child = spawn(process.execPath, config.args, { windowsHide: true, stdio: 'pipe' })
  t.after(() => {
    child.stdin.end()
    child.kill()
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const rpc = async (method: string, id: number, params: object = {}) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    const line = await lines.next()
    assert.ok(!line.done)
    return JSON.parse(line.value)
  }
  const init = await rpc('initialize', 1, { protocolVersion: '2025-11-25' })
  assert.equal(init.result.serverInfo.name, 'chiyo-manga')
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  assert.deepEqual((await rpc('ping', 2)).result, {})
  assert.ok(
    (await rpc('tools/list', 3)).result.tools.some(
      (i: { name: string }) => i.name === 'chiyo_get_canvas',
    ),
  )
  const canvas = await rpc('tools/call', 4, { name: 'chiyo_get_canvas' })
  assert.equal(JSON.parse(canvas.result.content[0].text).canvas.selection, focus.selectedId)
  const path = config.args[1]
  const old = JSON.parse(await readFile(path, 'utf8'))
  await writeFile(path, JSON.stringify({ ...old, pid: old.pid + 1 }))
  const attempt = await rpc('tools/call', 5, {
    name: 'chiyo_frontend_action',
    arguments: {
      expected_revision: focus.revision,
      operation_id: randomUUID(),
      action: { type: 'project.rename', name: '未授权的跨实例写入' },
    },
  })
  assert.match(attempt.error.message, /重新连接/)
  assert.equal(store.project.revision, focus.revision)
  child.stdin.end()
})

test('便携版更换解包目录后可复用配置保持不变，桥接脚本随版本更新', async (t) => {
  const d = await mkdtemp(join(tmpdir(), 'chiyo-portable-'))
  t.after(() => rm(d, { recursive: true, force: true }))
  const profile = join(d, 'profile')
  const configs = []
  for (const v of ['one', 'two']) {
    const dir = await mkdtemp(join(d, v))
    await writeFile(join(dir, 'mcp-bridge.mjs'), v)
    const config = connectionConfig(profile, dir, dir)
    configs.push(config)
    const { args } = JSON.parse(config.mcpConfig).mcpServers.chiyo
    assert.equal(args[1], join(profile, 'bridge.json'))
    assert.equal(await readFile(args[0], 'utf8'), v)
  }
  assert.equal(configs[0].mcpConfig, configs[1].mcpConfig)
  assert.notEqual(configs[0].mcpInstanceConfig, configs[1].mcpInstanceConfig)
})
