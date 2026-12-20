import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

import { ProjectStore } from '@/main/module/project'
import { WorkspaceAgent } from '@/main/module/workspace'
import { aiSettingsSchema } from '@/shared/review/annotations'
import { findCanvasBoard, findBoard, isGenerationCard } from '@/shared/board/element'
import { stylePreset, styleTemplate } from '@/shared/library/technique-reference'
import { techniqueArt } from '@/shared/library/technique-art'
import { guideById, guideReference } from '@/shared/library/comic-guides'
import { techniqueById } from '@/shared/library/storyboard-techniques'
import { makeLayer, actionSchema, createProject } from '@/shared/model'
import { imagePoint } from '@/shared/artwork/regions'
import { referenceSource } from '@/renderer/src/service/agent'
import { blockingPositions, initialBlocking } from '@/shared/blocking/scene-blocking'
import type { WorkspaceAgentRequest } from '@/shared/agent/workspace-agent'

const bounds = { x: 0, y: 0, width: 200, height: 200 }
const settings = () => aiSettingsSchema.parse({ apiKey: 'fixture-key' })

const execute = (store: ProjectStore, action: unknown) => {
  return store.execute({
    input: action,
    expectedRevision: store.project.revision,
    operationId: randomUUID(),
  })
}

const workspace = async (t: TestContext) => {
  const directory = await mkdtemp(join(tmpdir(), 'chiyo-workspace-agent-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return new ProjectStore(directory, {
    root: directory,
    dataDirectory: directory,
    mode: 'test',
    mcpConfig: '',
  })
}

const message = (
  store: ProjectStore,
  partial: Partial<WorkspaceAgentRequest> = {},
): WorkspaceAgentRequest => {
  return {
    requestId: randomUUID(),
    projectId: store.project.id,
    revision: store.project.revision,
    model: 'fixture-model',
    mode: 'ask',
    messages: [{ role: 'user', text: '看看当前画布' }],
    ...partial,
  }
}

const completion = (answer: unknown) => {
  return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] })
}

const sseDelta = (content: string) => {
  return 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\r\n\r\n'
}

test('验收单让画布 AI 看到前后正稿与所选备选，按项回填并支持撤销。未读图、只读与人工结论均受保护', async (t) => {
  const store = await workspace(t)
  const current = createProject().pages[0]
  const next = createProject().pages[0]
  const draft = createProject().pages[0]
  const previous = store.project.activePageId
  const sourceCardId = randomUUID()
  const id = randomUUID()
  execute(store, { type: 'page.add', page: current })
  execute(store, { type: 'page.add', page: next })
  execute(store, { type: 'page.add', page: draft, draftOf: current.id })
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id: sourceCardId, kind: 'page', pageId: draft.id },
  })
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id, kind: 'review', review: { pageId: draft.id } },
  })
  const review = () => {
    const item = store.project.board?.items.find((i) => i.id === id)
    assert.ok(item?.kind === 'review')
    return item.review.checks
  }
  const reason = '第 1 格右手的票在第 2 格变到左手。统一右手持票，复核换镜。'
  const changes = [
    { key: 'action', status: 'reject', reason },
    { key: 'story', status: 'pass' },
  ]
  const png = await sharp({ create: { width: 160, height: 240, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  const read: string[] = []
  let isUnavailable = false
  const agent = new WorkspaceAgent(store, {
    settings,
    renderPage: async (pageId) => {
      if (isUnavailable) {
        throw new Error('模拟渲染失败')
      }
      read.push(pageId)
      return 'data:image/png;base64,' + png.toString('base64')
    },
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(String(options?.body))
      assert.match(body.messages[0].content, /分镜与阅读/)
      const data = body.messages[2].content
      assert.equal(
        data.filter((part: { type: string }) => part.type === 'image_url').length,
        isUnavailable ? 0 : 3,
      )
      if (!isUnavailable) {
        assert.match(JSON.stringify(data), /current/)
      }
      return completion({
        reply: '审稿',
        operations: [{ type: 'review.update', id, checks: changes }],
      })
    },
  })
  const send = (mode: 'ask' | 'edit' = 'edit') =>
    agent.send(
      message(store, {
        contextIds: [id],
        mode,
        messages: [{ role: 'user', text: '请验收这一页' }],
      }),
    )
  assert.equal((await send('ask')).applied, 0)
  assert.deepEqual(read, [previous, draft.id, next.id])
  assert.equal(review(), undefined)
  isUnavailable = true
  await assert.rejects(send(), /尚未看到/)
  assert.equal(review(), undefined)
  isUnavailable = false
  assert.equal((await send()).applied, 1)
  assert.equal(review()?.action?.reason, reason)
  assert.equal(review()?.story?.by, 'ai')
  execute(store, { type: 'history.undo' })
  assert.equal(review(), undefined)
  execute(store, { type: 'history.redo' })
  assert.equal(review()?.action?.reason, reason)
  execute(store, {
    type: 'board.item.update',
    id,
    patch: { review: { checks: [{ key: 'action', status: 'pass' }] } },
  })
  await assert.rejects(send(), /人工结论/)
  assert.equal(review()?.action?.by, 'human')
  assert.equal(review()?.action?.status, 'pass')
})

test('画布 AI 可读站位图的投影与朝向，在同一批创建连线，不把俯视图当图片发送', async (t) => {
  const store = await workspace(t)
  const layout = initialBlocking()
  const sourceCardId = randomUUID()
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id: sourceCardId, kind: 'blocking', layout },
  })
  let targetRefOrId = 'shot'
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, init) => {
      const messages = JSON.parse(String(init?.body)).messages
      assert.doesNotMatch(JSON.stringify(messages), /data:image/)
      const context = JSON.parse(messages[1].content.slice('当前画布清单：'.length))
      const source = context.items[0]
      assert.equal(source.kind, 'blocking')
      assert.equal(context.context[0], sourceCardId)
      assert.deepEqual(source.subjects[0].center, blockingPositions(layout)[0].center)
      assert.match(source.subjects[0].direction, /screen right/)
      const operations = []
      if (targetRefOrId === 'shot') {
        operations.push({
          type: 'workflow.create',
          kind: 'nai-v5',
          recipe: { prompt: 'two actors' },
          ref: 'shot',
        })
      }
      operations.push({ type: 'reference.bind', sourceCardId, targetRefOrId, mode: 'blocking' })
      return completion({ reply: '已连接站位图', operations })
    },
  })
  const send = () =>
    agent.send(
      message(store, {
        mode: 'edit',
        contextIds: [sourceCardId],
        messages: [{ role: 'user', text: '让生图节点跟随站位图' }],
      }),
    )
  assert.equal((await send()).applied, 2)
  const card = store.project.board?.items[1]
  assert.ok(card?.kind === 'nai-v5')
  assert.deepEqual(card.blocking, { sourceCardId })
  assert.deepEqual(card.recipe.references, [])
  targetRefOrId = card.id
  await assert.rejects(send(), /已设置站位图/)
  execute(store, { type: 'history.undo' })
  assert.equal(store.project.board?.items.length, 1)
})

test('画布 AI 一批完成站位、续格、镜头与生图连线，能看试拍图再分析越轴并整组撤销', async (t) => {
  const store = await workspace(t)
  let turn = 0
  let id = ''
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, init) => {
      const { messages } = JSON.parse(String(init?.body))
      assert.match(messages[0].content, /blocking.continue/)
      assert.match(messages[0].content, /camera.preview/)
      if (++turn === 1)
        return completion({
          reply: '已布置',
          operations: [
            {
              type: 'blocking.create',
              ref: 'a',
              obstacles: [{ id: 1, kind: 'crate', x: 0.35, y: 0.2, width: 0.3, height: 0.1 }],
            },
            { type: 'blocking.update', id: 'a', actors: [{ slot: 1, name: '千夏' }] },
            {
              type: 'blocking.continue',
              sourceCardId: 'a',
              ref: 'b',
              actors: [{ slot: 1, x: 0.1 }],
            },
            { type: 'camera.create', sourceCardId: 'b', ref: 'cam', preset: 'high' },
            { type: 'camera.adjust', id: 'cam', lens: { focalMm: 55 } },
            { type: 'workflow.create', kind: 'nai-v5', ref: 'out', recipe: { prompt: '站台' } },
            { type: 'reference.bind', sourceCardId: 'cam', targetRefOrId: 'out', mode: 'blocking' },
          ],
        })
      if (turn === 2) {
        const context = JSON.parse(messages[1].content.slice('当前画布清单：'.length))
        const [first, next, shot] = context.items
        assert.equal(first.layout.obstacles[0].id, 1)
        assert.equal(next.layout.actors[0].x, 0.1)
        assert.equal(next.previous, first.id)
        assert.equal(shot.blockingSource, next.id)
        assert.match(messages[2].content[2].image_url.url, /^data:image\/png;base64,/)
        return completion({
          reply: '',
          inspect: [
            { type: 'camera.preview', id, preset: 'low' },
            { type: 'camera.analyze', id, preset: 'opposite', pair: [1, 2] },
          ],
        })
      }
      const parts = messages.at(-2).content
      assert.equal(JSON.parse(parts[1].text).report.angle, '仰拍')
      assert.match(parts[2].image_url.url, /^data:image\/png;base64,/)
      assert.equal(JSON.parse(parts[3].text).report.axis.crossed, true)
      assert.equal(parts.length, 4)
      return completion({
        reply: '有越轴风险',
        operations: [{ type: 'camera.adjust', id, preset: 'opposite' }],
      })
    },
  })
  const reply = await agent.send(
    message(store, {
      mode: 'edit',
      messages: [{ role: 'user', text: '创建站位，续一格，再接俯拍镜头和 V5' }],
    }),
  )
  assert.equal(reply.applied, 7)
  const [first, next, shot, out] = store.project.board!.items
  assert.ok(
    first.kind === 'blocking' &&
      next.kind === 'blocking' &&
      shot.kind === 'camera' &&
      out.kind === 'nai-v5',
  )
  assert.equal(first.layout.actors[0].name, '千夏')
  assert.notEqual(first.layout.actors[0].x, next.layout.actors[0].x)
  assert.deepEqual(shot.blocking, { sourceCardId: next.id })
  assert.equal(shot.lens.pitch, 35)
  assert.equal(shot.lens.focalMm, 55)
  assert.deepEqual(out.blocking, { sourceCardId: shot.id })
  assert.equal(out.status, 'idle')
  id = shot.id
  const before = structuredClone(store.project)
  const check = await agent.send(
    message(store, {
      mode: 'ask',
      contextIds: [id],
      messages: [{ role: 'user', text: '仰拍是什么效果，换到对面会越轴吗？' }],
    }),
  )
  assert.equal(check.text, '有越轴风险')
  assert.equal(check.applied, 0)
  assert.equal(turn, 3)
  assert.deepEqual(store.project, before)
  execute(store, { type: 'history.undo' })
  assert.equal(store.project.board?.items.length ?? 0, 0)
})

test('画布 AI 取景检查禁止跨画布、混合写入，末项无效也不能留下新站位图', async (t) => {
  const store = await workspace(t)
  const id = randomUUID()
  const boardId = randomUUID()
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id, kind: 'blocking', layout: initialBlocking() },
  })
  execute(store, { type: 'board.add', id: boardId, name: '第二页' })
  const before = structuredClone(store.project)
  const send = (answer: object) =>
    new WorkspaceAgent(store, {
      settings,
      fetchImpl: async () => completion({ reply: '', ...answer }),
    }).send(message(store, { mode: 'edit', boardId }))
  await assert.rejects(send({ inspect: [{ type: 'camera.analyze', id }] }), /不在当前画布/)
  await assert.rejects(
    send({ inspect: [{ type: 'camera.preview', id }], operations: [{ type: 'blocking.create' }] }),
    /同时/,
  )
  await assert.rejects(
    send({
      operations: [
        { type: 'blocking.create', ref: 'new' },
        { type: 'camera.create', sourceCardId: 'new', lens: { focus: 10 } },
      ],
    }),
    /对焦/,
  )
  assert.deepEqual(store.project, before)
})

test('流式正文按分片解码，画布修改只在完整回复验证后执行', async (t) => {
  const store = await workspace(t)
  const revision = store.project.revision
  const changes: string[] = []
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, init) => {
      assert.equal(JSON.parse(String(init?.body)).stream, true)
      return new Response(
        new ReadableStream({
          start(controller) {
            stream = controller
            const frames =
              ': ping\r\n\r\n' +
              sseDelta('~~~json\n{"operations":[{"type":"text","text":"内部内容"}],"reply":"开')
            for (const byte of Buffer.from(frames)) {
              controller.enqueue(Uint8Array.of(byte))
            }
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
      )
    },
  })
  const answer = await agent.send(message(store, { mode: 'edit' }), (text) => {
    assert.equal(store.project.revision, revision)
    changes.push(text!)
    if (text === '开') {
      const rest = [
        sseDelta('场\\'),
        sseDelta('n\\u26'),
        sseDelta('05\\"对白\\""}\n~~~'),
        'data: [DONE]\r\n\r\n',
      ]
      stream.enqueue(Buffer.from(rest.join('')))
      stream.close()
    }
  })
  assert.equal(answer.text, '开场\n★"对白"')
  assert.equal(changes.join(''), answer.text)
  assert.equal(answer.applied, 1)
  assert.equal(store.project.revision, revision + 1)
})

test('取消或缺少结束事件的回复流不提交画布修改', async (t) => {
  const store = await workspace(t)
  const revision = store.project.revision
  for (const isCancel of [false, true]) {
    const request = message(store, { mode: 'edit' })
    const agent = new WorkspaceAgent(store, {
      settings,
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                Buffer.from(
                  sseDelta('{"reply":"草稿","operations":[{"type":"text","text":"不应写入"}]}'),
                ),
              )
              if (!isCancel) {
                controller.close()
              }
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
    })
    await assert.rejects(
      agent.send(request, () => {
        if (isCancel) {
          agent.cancel(request.requestId)
        }
      }),
      isCancel ? /已停止/ : /回复/,
    )
    assert.equal(store.project.revision, revision)
  }
})

test('对话把选用的技能加入系统提示，同时保留显式修改规则', async (t) => {
  const store = await workspace(t)
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(String(options?.body)) as {
        messages: { role: string; content: string }[]
      }
      const system = body.messages.find(({ role }) => role === 'system')?.content ?? ''
      assert.match(system, /技能「分镜建议」\n先检查视线方向/)
      assert.match(system, /技能「对白」\n保留角色语气/)
      assert.match(system, /请求分析、评价或建议时，只在 reply 中回答，不得返回 operations/)
      return completion({ reply: '建议先调整阅读动线。' })
    },
  })
  const reply = await agent.send(
    message(store, {
      mode: 'edit',
      skills: [
        { name: '分镜建议', prompt: '先检查视线方向' },
        { name: '对白', prompt: '保留角色语气' },
      ],
    }),
  )
  assert.deepEqual(reply, { text: '建议先调整阅读动线。', applied: 0, focusId: undefined })
})

test('画布对话仅传当前元素与缩略图，只读模式不会写入操作', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  const selectedId = randomUUID()
  execute(store, { type: 'board.add', id: boardId, name: '当前画布' })
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id: randomUUID(), kind: 'text', text: '其他画布资料' },
  })
  const filename = join(store.directory, 'local.png')
  await sharp({ create: { width: 12, height: 16, channels: 3, background: 'teal' } })
    .png()
    .toFile(filename)
  await store.importBoardImages({
    paths: [filename],
    x: 50,
    y: 50,
    session: store.projectSession,
    boardId,
  })
  execute(store, {
    type: 'board.item.add',
    boardId,
    item: { ...bounds, id: selectedId, kind: 'text', text: '写给角色的便签' },
  })
  const original = structuredClone(store.project)
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (url, options) => {
      assert.equal(String(url), 'https://api.openai.com/v1/chat/completions')
      const body = String(options?.body)
      assert.match(body, /写给角色的便签/)
      assert.match(body, /data:image\/jpeg;base64/)
      assert.doesNotMatch(body, /其他画布资料|fixture-key/)
      return completion({
        reply: '我看到一张图片与一张便签。',
        focusId: selectedId,
        operations: [{ type: 'remove', id: selectedId }],
      })
    },
  })
  assert.deepEqual(await agent.send(message(store, { boardId, selectedId })), {
    text: '我看到一张图片与一张便签。',
    applied: 0,
    focusId: selectedId,
  })
  assert.deepEqual(store.project, original)
})

test('画布助手能描述选中的空图片容器，无需读取图片', async (t) => {
  const store = await workspace(t)
  const id = randomUUID()
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id, kind: 'image', title: '待补分镜' },
  })
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      const body = String(options?.body)
      assert.match(body, /空图片容器/)
      assert.match(body, /待补分镜/)
      assert.doesNotMatch(body, /data:image/)
      return completion({ reply: '当前分镜尚未上传图片。' })
    },
  })
  const response = await agent.send(message(store, { selectedId: id }))
  assert.equal(response.applied, 0)
})

test('协助编辑可以改便签与构图图层，一次撤销整批操作', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  const textId = randomUUID()
  const compositionId = randomUUID()
  const pageId = randomUUID()
  execute(store, { type: 'board.add', id: boardId, name: '工作画布' })
  execute(store, {
    type: 'board.item.add',
    boardId,
    item: { ...bounds, id: textId, kind: 'text', text: '修改前' },
  })
  execute(store, {
    type: 'page.add',
    page: { ...store.project.pages[0], id: pageId, name: '构图' },
    boardPlacement: { ...bounds, id: compositionId, boardId, x: 400 },
  })
  const original = structuredClone(store.project)
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async () =>
      completion({
        reply: '我修改了便签，并添加气泡。',
        operations: [
          { type: 'update', id: textId, patch: { text: '修改后' } },
          {
            type: 'layer-add',
            id: compositionId,
            kind: 'balloon',
            values: { text: '这里是对白' },
          },
        ],
      }),
  })
  assert.equal((await agent.send(message(store, { boardId, mode: 'edit' }))).applied, 2)
  assert.equal(store.project.revision, original.revision + 1)
  const note = findBoard(store.project, boardId)?.items.find((item) => item.id === textId)
  assert.ok(note?.kind === 'text')
  assert.equal(note.text, '修改后')
  assert.equal(store.project.pages.find((page) => page.id === pageId)?.layers[0].text, '这里是对白')
  execute(store, { type: 'history.undo' })
  assert.deepEqual(store.project.boards, original.boards)
  assert.deepEqual(store.project.pages, original.pages)
})

test('显式上下文只包含当前画布内指定缩略图', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  const elsewhere = randomUUID()
  execute(store, { type: 'board.add', id: boardId, name: '附图位置' })
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id: elsewhere, kind: 'text', text: '另一个画布' },
  })
  const filename = join(store.directory, 'local.png')
  await sharp({ create: { width: 12, height: 16, channels: 3, background: 'teal' } })
    .png()
    .toFile(filename)
  await store.importBoardImages({
    paths: [filename, filename],
    x: 40,
    y: 50,
    session: store.projectSession,
    boardId,
  })
  const [first, second] = findBoard(store.project, boardId)!.items
  let callCount = 0
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      callCount++
      const body = String(options?.body)
      const request = JSON.parse(body) as { messages: { content: unknown }[] }
      const inventory = request.messages.find(
        ({ content }) => typeof content === 'string' && content.startsWith('当前画布清单：'),
      )?.content
      assert.ok(typeof inventory === 'string')
      const { context } = JSON.parse(inventory.slice('当前画布清单：'.length)) as {
        context: string[]
      }
      assert.deepEqual(context, [second.id])
      assert.ok(body.includes(first.id))
      assert.doesNotMatch(body, /另一个画布/)
      assert.equal(body.match(/data:image\/jpeg;base64/g)?.length, 1)
      return completion({ reply: '已检查所选图片。' })
    },
  })
  await agent.send(message(store, { boardId, selectedId: first.id, contextIds: [second.id] }))
  await assert.rejects(
    agent.send(message(store, { boardId, contextIds: [elsewhere] })),
    /不在当前画布/,
  )
  assert.equal(callCount, 1)
})

test('跨画布修改和后台请求期间的过期结果均不会写入', async (t) => {
  const store = await workspace(t)
  const outsideId = randomUUID()
  execute(store, {
    type: 'board.item.add',
    item: { ...bounds, id: outsideId, kind: 'text', text: '保护文字' },
  })
  const boardId = randomUUID()
  execute(store, { type: 'board.add', id: boardId, name: '当前画布' })
  const outsideAgent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async () =>
      completion({ reply: '移出元素', operations: [{ type: 'remove', id: outsideId }] }),
  })
  await assert.rejects(outsideAgent.send(message(store, { boardId, mode: 'edit' })), /当前画布/)
  const staleAgent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async () => {
      execute(store, { type: 'board.rename', boardId, name: '作者刚重命名' })
      return completion({
        reply: '添加便签',
        operations: [{ type: 'text', text: '过期内容' }],
      })
    },
  })
  await assert.rejects(staleAgent.send(message(store, { boardId, mode: 'edit' })), /已变化/)
  assert.equal(store.project.board?.items[0].id, outsideId)
  assert.deepEqual(findBoard(store.project, boardId)?.items, [])
})

test('协助模式下，旧版本请求和等待期间的编辑均不打断纯文字回复', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  execute(store, { type: 'board.add', id: boardId, name: '草图' })
  const request = message(store, { boardId, mode: 'edit' })
  execute(store, { type: 'board.rename', boardId, name: '新草图' })
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, init) => {
      assert.match(String(init?.body), /新草图/)
      execute(store, { type: 'board.rename', boardId, name: '作者定稿' })
      return completion({ reply: '可以把第二格留给反应镜头。' })
    },
  })
  const reply = await agent.send(request)
  assert.equal(reply.text, '可以把第二格留给反应镜头。')
  assert.equal(reply.applied, 0)
  assert.equal(findCanvasBoard(store.project, boardId)?.name, '作者定稿')
})

test('发送前后选择页面和图层，AI 仍可提交操作并保留作者所选图层', async (t) => {
  const store = await workspace(t)
  const pageId = store.project.activePageId
  const layer = makeLayer('text', { text: '原稿' })
  execute(store, { type: 'layer.add', pageId, layer })
  const request = message(store, { mode: 'edit' })
  execute(store, { type: 'page.select', id: pageId })
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async () => {
      execute(store, { type: 'selection.set', id: layer.id })
      return completion({ reply: '已添加。', operations: [{ type: 'text', text: '镜头笔记' }] })
    },
  })
  assert.equal((await agent.send(request)).applied, 1)
  assert.equal(store.project.selectedId, layer.id)
  assert.equal(store.project.board?.items[0].kind, 'text')
  assert.equal(store.project.revision, request.revision + 3)
  // 后续视图变化不能掩盖这次请求产生的内容修改。
  execute(store, { type: 'page.select', id: pageId })
  await assert.rejects(agent.send({ ...request, requestId: randomUUID() }), /本次 AI 修改未应用/)
  assert.equal(store.project.board?.items.length, 1)
})

test('等待回复时重新打开同一工程，旧会话结果失效', async (t) => {
  const store = await workspace(t)
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async () => {
      store.replace({ project: structuredClone(store.project) })
      return completion({ reply: '上一会话的回复' })
    },
  })
  await assert.rejects(agent.send(message(store)), /工程已切换/)
})

test('思考强度按模型协议发送，自动模式保留服务端默认', async (t) => {
  const store = await workspace(t)
  for (const model of ['gpt-4.1', 'deepseek-reasoner', 'relay-model']) {
    for (const effort of ['auto', 'none', 'low', 'medium', 'high'] as const) {
      const isDeepSeek = model.includes('deepseek') || model === 'relay-model'
      const agent = new WorkspaceAgent(store, {
        settings: () => ({
          ...settings(),
          reasoningEffort: effort,
          baseUrl: model === 'relay-model' ? 'https://api.deepseek.example/v1' : settings().baseUrl,
        }),
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body))
          const isSendEffort = effort !== 'auto' && !(isDeepSeek && effort === 'none')
          assert.equal(body.reasoning_effort, isSendEffort ? effort : undefined)
          assert.deepEqual(
            body.thinking,
            isDeepSeek && effort !== 'auto'
              ? { type: effort === 'none' ? 'disabled' : 'enabled' }
              : undefined,
          )
          assert.equal(body.temperature, undefined)
          return completion({ reply: '完成' })
        },
      })
      await agent.send(message(store, { model }))
    }
  }
})

test('对话按当前配置和模型发送思考参数，切换时不沿用上个模型的设置', async (t) => {
  const store = await workspace(t)
  const id = randomUUID()
  const profiles = aiSettingsSchema.parse({
    apiKey: 'openai-test',
    agentKeys: { [id]: 'deepseek-test' },
    agentProfiles: [
      {
        id: 'primary',
        name: 'GPT',
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        models: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-4.1'],
        efforts: { 'gpt-6.3-astra': 'max', 'gpt-6.2-sol': 'xhigh' },
      },
      {
        id,
        name: 'DeepSeek',
        provider: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        models: ['deepseek-v4-pro'],
        efforts: { 'deepseek-v4-pro': 'none' },
      },
    ],
  })
  const requests: unknown[] = []
  const agent = new WorkspaceAgent(store, {
    settings: () => profiles,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(String(init?.body))
      requests.push([
        new URL(String(url)).hostname,
        new Headers(init?.headers).get('authorization'),
        body.model,
        body.reasoning_effort,
        body.thinking,
      ])
      return completion({ reply: '完成' })
    },
  })
  for (const profile of profiles.agentProfiles!) {
    for (const model of profile.models) {
      await agent.send(message(store, { model, profileId: profile.id }))
    }
  }
  assert.deepEqual(requests, [
    ['api.openai.com', 'Bearer openai-test', 'gpt-6.3-astra', 'max', undefined],
    ['api.openai.com', 'Bearer openai-test', 'gpt-6.2-sol', 'xhigh', undefined],
    ['api.openai.com', 'Bearer openai-test', 'gpt-4.1', undefined, undefined],
    [
      'api.deepseek.com',
      'Bearer deepseek-test',
      'deepseek-v4-pro',
      undefined,
      { type: 'disabled' },
    ],
  ])
})

test('Claude 配置使用 Messages API，流式提取正文并忽略思考片段', async (t) => {
  const store = await workspace(t)
  const model = 'claude-sonnet-4-6'
  const agent = new WorkspaceAgent(store, {
    settings: () =>
      aiSettingsSchema.parse({
        apiKey: 'claude-test',
        agentProfiles: [
          {
            id: 'primary',
            name: 'Claude',
            provider: 'anthropic',
            baseUrl: 'https://api.anthropic.com/v1',
            models: [model],
            efforts: { [model]: 'high' },
          },
        ],
      }),
    fetchImpl: async (url, init) => {
      assert.equal(String(url), 'https://api.anthropic.com/v1/messages')
      assert.equal(new Headers(init?.headers).get('x-api-key'), 'claude-test')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.output_config.effort, 'high')
      assert.ok(body.system)
      assert.equal(body.messages[0].role, 'user')
      const events = [
        { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'internal' } },
        {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: JSON.stringify({ reply: '已完成' }) },
        },
        { type: 'message_stop' },
      ]
      return new Response(events.map((data) => 'data: ' + JSON.stringify(data) + '\n\n').join(''), {
        headers: { 'content-type': 'text/event-stream' },
      })
    },
  })
  const reply = await agent.send(message(store, { model, profileId: 'primary' }))
  assert.equal(reply.text, '已完成')
})

const directorFixture = async (t: TestContext) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  const compositionId = randomUUID()
  const pageId = store.project.pages[0].id
  execute(store, { type: 'board.add', id: boardId, name: '分镜工作室' })
  execute(store, {
    type: 'board.item.add',
    boardId,
    item: { ...bounds, id: compositionId, kind: 'page', pageId },
  })
  const path = join(store.directory, 'fixture.png')
  await sharp({ create: { width: 128, height: 32, channels: 3, background: 'teal' } })
    .png()
    .toFile(path)
  await store.importBoardImages({
    paths: [path],
    x: 500,
    y: 0,
    session: store.projectSession,
    boardId,
  })
  const image = findCanvasBoard(store.project, boardId)!.items.find((i) => i.kind === 'image')!
  assert.ok(image.assetId)
  const send = (operations: unknown[], mode: 'ask' | 'edit' = 'edit') =>
    new WorkspaceAgent(store, {
      settings,
      fetchImpl: async (url) => {
        assert.equal(String(url), 'https://api.openai.com/v1/chat/completions')
        return completion({ reply: '完成', operations })
      },
    }).send(message(store, { mode, boardId, contextIds: [compositionId] }))
  return {
    store,
    boardId,
    compositionId,
    pageId,
    sourceCardId: image.id,
    assetId: image.assetId,
    send,
  }
}

test('整页导演一次提交，模板格位、配方和精确连线可跨工程归档，单次撤销整页', async (t) => {
  const {
    store,
    boardId,
    compositionId: id,
    pageId,
    sourceCardId,
    assetId,
    send,
  } = await directorFixture(t)
  const original = structuredClone(store.project)
  const dialogue = '先别走……！\n等我。'
  const subjects = [{ prompt: 'girl, holds the letter.', negative: 'glasses', center: [0.25, 0.6] }]
  const operations = [
    {
      type: 'layout.apply',
      id,
      templateId: 'four-grid',
      gutterH: 22,
      gutterV: 40,
      slotRefs: ['p1', 'p2', 'p3', 'p4'],
    },
    {
      type: 'shot.set',
      id,
      panelRefOrId: 'p1',
      name: '递信',
      prompt: '手指碰到信角。',
      notes: '右侧近景',
      strokeWidth: 4,
    },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'p1',
      kind: 'balloon',
      speaker: '千代',
      balloonStyle: 'whisper',
      vertical: true,
      text: dialogue,
      ref: 'b1',
    },
    { type: 'layer-update', id, layerId: 'b1', values: { fontSize: 32 } },
    {
      type: 'workflow.create',
      kind: 'nai-v5',
      title: '递信候选',
      targetCompositionId: id,
      targetPanelRefOrId: 'p1',
      recipe: { prompt: 'ink', subjects, width: 832, height: 1216, steps: 20, scale: 4 },
      ref: 'wf1',
    },
    {
      type: 'workflow.create',
      kind: 'gpt-image',
      targetCompositionId: id,
      targetPanelRefOrId: 'p2',
      recipe: { prompt: '近景，预留白泡。', model: 'fixture', size: '1024x1536' },
      ref: 'wf2',
    },
    {
      type: 'reference.bind',
      sourceCardId,
      targetRefOrId: 'wf1',
      role: 'character',
      strength: 0.8,
      keepOutfit: true,
    },
    {
      type: 'reference.bind',
      sourceCardId,
      targetRefOrId: 'wf1',
      mode: 'img2img',
      img2imgStrength: 0.55,
      noise: 0.12,
    },
    { type: 'reference.bind', sourceCardId, targetRefOrId: 'wf2' },
  ]
  assert.equal((await send(operations)).applied, operations.length)
  assert.equal(store.project.revision, original.revision + 1)
  const page = store.project.pages[0]
  const [p1, p2, p3] = page.layers.filter((l) => l.kind === 'panel')
  assert.equal(page.layers.filter((l) => l.kind === 'panel').length, 4)
  assert.equal(p1.x - (p2.x + p2.width), 22)
  assert.equal(p3.y - (p1.y + p1.height), 40)
  assert.equal(p1.readingOrder, 1)
  assert.equal(p1.name, '递信')
  assert.equal(p1.notes, '右侧近景')
  assert.equal(p1.prompt, '手指碰到信角。')
  assert.equal(p1.strokeWidth, 4)
  const balloon = page.layers.find((l) => l.kind === 'balloon')!
  assert.equal(balloon.parentId, p1.id)
  assert.equal(balloon.text, dialogue)
  assert.equal(balloon.fontSize, 32)
  assert.equal(balloon.speaker, '千代')
  assert.equal(balloon.vertical, true)
  assert.equal(balloon.tails?.length, 1)
  const path = join(store.directory, '导演.chiyo')
  store.save(path)
  const reopened = await workspace(t)
  reopened.open(path)
  assert.equal(reopened.project.schema, 1)
  const items = findCanvasBoard(reopened.project, boardId)!.items
  const [v5, gpt] = items.filter(isGenerationCard)
  assert.ok(v5.kind === 'nai-v5' && gpt.kind === 'gpt-image')
  assert.equal(v5.status, 'idle')
  assert.deepEqual(v5.runAssetIds, [])
  assert.deepEqual(v5.recipe.subjects, subjects)
  assert.deepEqual(v5.recipe.references, [
    { assetId, sourceCardId, role: 'character', strength: 0.8, preferSameOutfit: true },
  ])
  assert.deepEqual(v5.recipe.img2img, { assetId, sourceCardId, strength: 0.55, noise: 0.12 })
  assert.equal(
    referenceSource({ items, target: v5, reference: v5.recipe.references[0] })?.id,
    sourceCardId,
  )
  assert.deepEqual(gpt.recipe.references, [{ assetId, sourceCardId }])
  assert.deepEqual(v5.targetPanel, { pageId, panelId: p1.id })
  assert.deepEqual(gpt.targetPanel, { pageId, panelId: p2.id })
  assert.ok(v5.x >= bounds.width && gpt.x === v5.x && gpt.y >= v5.y + v5.height)
  execute(store, { type: 'history.undo' })
  assert.deepEqual(store.project.pages, original.pages)
  assert.deepEqual(store.project.boards, original.boards)
  assert.equal(store.project.selectedId, original.selectedId)
})

test('已有生图卡可 inspect 当前预览、局部改词和采用显示版本，保留对白与候选历史', async (t) => {
  const {
    store,
    boardId,
    compositionId: id,
    pageId,
    assetId,
    sourceCardId,
    send,
  } = await directorFixture(t)
  const panel = makeLayer('panel', { x: 0, y: 0, width: 200, height: 200 })
  const balloon = makeLayer('balloon', { parentId: panel.id, text: '请留下。' })
  for (const layer of [panel, balloon]) {
    execute(store, { type: 'layer.add', pageId, layer })
  }
  const otherPath = join(store.directory, 'second.png')
  await sharp({ create: { width: 32, height: 128, channels: 3, background: 'lightgray' } })
    .png()
    .toFile(otherPath)
  await store.importBoardImages({
    paths: [otherPath],
    x: 0,
    y: 240,
    session: store.projectSession,
    boardId,
  })
  const alternateAssetId = store.project.assets.at(-1)!.id
  const source = randomUUID()
  execute(store, {
    type: 'board.item.add',
    boardId,
    item: {
      ...bounds,
      id: source,
      kind: 'gpt-image',
      title: '雨夜',
      status: 'idle',
      runAssetIds: [assetId, alternateAssetId],
      displayedAssetId: assetId,
      targetPanel: { pageId, panelId: panel.id },
      recipe: {
        prompt: '原词',
        model: 'fixture',
        size: '1024x1536',
        references: [{ assetId, sourceCardId }],
      },
    },
  })
  const before = structuredClone(store.project)
  let calls = 0
  const inspector = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      const { messages } = JSON.parse(String(options?.body))
      if (++calls === 1) return completion({ reply: '', inspect: [source] })
      const parts = messages.at(-2).content
      const info = JSON.parse(parts[1].text)
      assert.equal(info.item.kind, 'gpt-image')
      assert.equal(info.item.displayedAssetId, assetId)
      assert.equal(info.item.versionCount, 2)
      assert.equal(info.item.recipe.prompt, '原词')
      assert.equal(info.hasPreview, true)
      assert.match(parts[2].image_url.url, /^data:image\/jpeg;base64,/)
      return completion({ reply: '已评估', operations: [{ type: 'remove', id: source }] })
    },
  })
  assert.equal(
    (await inspector.send(message(store, { mode: 'ask', boardId, contextIds: [id] }))).applied,
    0,
  )
  assert.equal(calls, 2)
  assert.deepEqual(store.project, before)
  await send([{ type: 'update', id: source, patch: { recipe: { prompt: '保留手部接触点' } } }])
  const after = structuredClone(store.project)
  const original = findCanvasBoard(before, boardId)!.items.at(-1)!
  assert.ok(original.kind === 'gpt-image')
  assert.equal(
    findCanvasBoard(after, boardId)!.items.length,
    findCanvasBoard(before, boardId)!.items.length,
  )
  assert.deepEqual(findCanvasBoard(after, boardId)!.items.at(-1), {
    ...original,
    recipe: { ...original.recipe, prompt: '保留手部接触点' },
  })
  assert.deepEqual(after.pages, before.pages)
  await send([
    {
      type: 'result.adopt',
      sourceCardId: source,
      targetCompositionId: id,
      targetPanelRefOrId: panel.id,
    },
  ])
  const layers = store.project.pages[0].layers
  const placed = layers[1]
  assert.equal(placed.kind, 'image')
  assert.equal(placed.assetId, assetId)
  assert.equal(placed.parentId, panel.id)
  assert.deepEqual(layers[2], balloon)
  assert.deepEqual(imagePoint(placed, store.project.assets[0], [0, 0]), [0.375, 0])
  assert.deepEqual(imagePoint(placed, store.project.assets[0], [200, 200]), [0.625, 1])
  assert.deepEqual(store.project.boards, after.boards)
  execute(store, { type: 'history.undo' })
  assert.deepEqual(store.project.pages, after.pages)
  await send([
    {
      type: 'result.adopt',
      sourceCardId: source,
      assetId: alternateAssetId,
      targetCompositionId: id,
      targetPanelRefOrId: panel.id,
    },
  ])
  assert.equal(store.project.pages[0].layers[1].assetId, alternateAssetId)
  assert.deepEqual(
    findCanvasBoard(store.project, boardId)!.items.at(-1),
    findCanvasBoard(after, boardId)!.items.at(-1),
  )
  const adopted = structuredClone(store.project)
  await assert.rejects(
    send([
      {
        type: 'result.adopt',
        sourceCardId: source,
        assetId: randomUUID(),
        targetCompositionId: id,
        targetPanelRefOrId: panel.id,
      },
    ]),
    /候选结果/,
  )
  assert.deepEqual(store.project, adopted)
})

test('失败的导演批次及过期 revision 不留下节点、格框或历史项', async (t) => {
  const { store, boardId, compositionId: id, send } = await directorFixture(t)
  const ops = [
    { type: 'layout.apply', id, templateId: 'inset-focus', slotRefs: ['p1', 'p2'] },
    {
      type: 'workflow.create',
      kind: 'nai-v5',
      targetCompositionId: id,
      targetPanelRefOrId: 'p1',
      recipe: { prompt: 'ink' },
      ref: 'wf1',
    },
  ]
  const original = structuredClone(store.project)
  await assert.rejects(
    send([...ops, { type: 'reference.bind', targetRefOrId: 'wf1', sourceCardId: id }]),
    /来源素材/,
  )
  await assert.rejects(
    send([
      ...ops,
      { type: 'lettering.place', id, kind: 'text', soundPreset: 'ambient', text: '第一行\n第二行' },
    ]),
    /拟声字/,
  )
  assert.deepEqual(store.project, original)
  const stale = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async () => {
      execute(store, { type: 'board.rename', boardId, name: '作者的修改' })
      return completion({ reply: '', operations: ops })
    },
  })
  await assert.rejects(stale.send(message(store, { mode: 'edit', boardId })), /已变化/)
  assert.deepEqual(store.project.pages, original.pages)
  assert.deepEqual(
    findCanvasBoard(store.project, boardId)!.items,
    findCanvasBoard(original, boardId)!.items,
  )
  execute(store, { type: 'history.undo' })
  assert.deepEqual(store.project.boards, original.boards)
})

test('Agent 可提交 60 条操作，board.edit 接受 120 个动作并拒绝越界批次', async (t) => {
  const { store, compositionId: id, pageId, send } = await directorFixture(t)
  const ops = Array.from({ length: 60 }, (_, i) => ({
    type: 'shot.set',
    id,
    panelRefOrId: 'p',
    notes: String(i),
  }))
  ops.shift()
  const batch = [{ type: 'layout.apply', id, templateId: 'four-grid', slotRefs: ['p'] }, ...ops]
  await assert.rejects(send([...batch, batch[1]]))
  assert.equal((await send(batch)).applied, 60)
  const panel = store.project.pages[0].layers[0]
  assert.equal(panel.notes, '59')
  const step = { type: 'layer.update', pageId, id: panel.id, patch: { name: '一格' } }
  assert.ok(actionSchema.safeParse({ type: 'board.edit', actions: Array(120).fill(step) }).success)
  assert.ok(!actionSchema.safeParse({ type: 'board.edit', actions: Array(121).fill(step) }).success)
})

test('格内弧线拟声、效果和跨框对白可编辑，合泡可并入同一画布事务', async (t) => {
  const { store, boardId, pageId, compositionId: id, send } = await directorFixture(t)
  await send([
    { type: 'layout.apply', id, templateId: 'inset-focus', slotRefs: ['scene', 'inset'] },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'inset',
      kind: 'text',
      text: '沙沙',
      soundPreset: 'ambient',
    },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'scene',
      kind: 'effect',
      effect: 'tone',
      toneDensity: 0.4,
    },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'scene',
      kind: 'effect',
      effect: 'focus',
      focusRadius: 0.3,
    },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'scene',
      kind: 'balloon',
      text: '先等一下。',
      crossPanel: true,
    },
  ])
  const layers = store.project.pages[0].layers
  const sound = layers.find((l) => l.soundCurve)!
  assert.equal(sound.text, '沙沙')
  assert.equal(sound.parentId, layers.find((l) => l.readingOrder === 2)?.id)
  assert.ok(sound.soundCurve!.endOpacity < 1)
  assert.ok(layers.some((l) => l.kind === 'effect' && l.toneRadius! > 0))
  assert.ok(layers.some((l) => l.kind === 'effect' && l.focusRadius === 0.3))
  const first = layers.find((l) => l.kind === 'balloon')!
  assert.ok(first.breakout && first.y < layers[0].y)
  const last = makeLayer('balloon', { text: '我还有话。', parentId: first.parentId })
  execute(store, {
    type: 'board.edit',
    boardId,
    actions: [
      { type: 'layer.add', pageId, layer: last },
      { type: 'balloon.merge', pageId, id: first.id, otherId: last.id },
    ],
  })
  assert.equal(
    store.project.pages[0].layers.find((l) => l.id === last.id)?.lobes?.[0].text,
    first.text,
  )
  execute(store, { type: 'history.undo' })
  assert.deepEqual(store.project.pages[0].layers, layers)
})

test('引用资料库条目会随本轮发出画法和案例图，历史保留画法，重复引用仅发一份', async (t) => {
  const store = await workspace(t)
  const id = Object.keys(techniqueArt)[0]
  const entry = techniqueById.get(id)!
  assert.ok(entry, '资料库至少有一个配图条目')
  const agent = new WorkspaceAgent(store, {
    settings,
    referenceDirectory: join(process.cwd(), 'src/renderer/public/reference'),
    fetchImpl: async (_url, options) => {
      const { messages } = JSON.parse(String(options?.body))
      const current = messages.at(-1).content
      const previous = messages.at(-3).content
      assert.equal(current.at(-1).text, '把它用在雨天的站台')
      assert.equal(JSON.parse(current[0].text).beats[0].direction, entry.beats[0].direction)
      assert.equal(current.filter((part: { type: string }) => part.type === 'image_url').length, 1)
      assert.match(current[1].image_url.url, /^data:image\/jpeg;base64,/)
      assert.equal(previous.length, 2)
      assert.equal(JSON.parse(previous[0].text).caution, entry.caution)
      return completion({ reply: '先确定人物所在的位置。' })
    },
  })
  await agent.send(
    message(store, {
      messages: [
        { role: 'user', text: '看看这张', techniqueIds: [id] },
        { role: 'assistant', text: '收到了。' },
        { role: 'user', text: '把它用在雨天的站台', techniqueIds: [id, id] },
      ],
    }),
  )
  await assert.rejects(() =>
    agent.send(
      message(store, {
        messages: [{ role: 'user', text: '测试', techniqueIds: ['missing-technique'] }],
      }),
    ),
  )
})

test('引用 AI 流程或单步时只发送对应的操作与验收条件，示例书名、剧情和图片不随请求发出', async (t) => {
  const store = await workspace(t)
  const id = 'workflow-bw-panels'
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      const parts = JSON.parse(String(options?.body)).messages.at(-1).content
      assert.equal(parts.length, 3)
      const flow = JSON.parse(parts[0].text).reference
      const step = JSON.parse(parts[1].text).reference
      assert.ok(flow.steps.length >= 8)
      assert.ok(flow.models.length >= 4)
      assert.match(step.step.prompt, /称呼/)
      assert.match(step.step.check, /姓名/)
      assert.equal(step.steps, undefined)
      assert.doesNotMatch(
        JSON.stringify(parts),
        /阿穗|数到九|死者请起立|image_url|纸飞机|小扬|第四遍/,
      )
      return completion({ reply: '已有对话可以逐行校对。' })
    },
  })
  await agent.send(
    message(store, {
      messages: [
        { role: 'user', text: '对照流程改对白', techniqueIds: [id, id + '/dialogue', id] },
      ],
    }),
  )
})

test('只引用双模型流程的 V5 步骤也会收到逐页审核和免费额度约定', async (t) => {
  const store = await workspace(t)
  const before = structuredClone(store.project)
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      const parts = JSON.parse(String(options?.body)).messages.at(-1).content
      assert.equal(parts.length, 2)
      const ref = JSON.parse(parts[0].text).reference
      assert.equal(ref.step.id, 'v5')
      assert.match(ref.rules.join(' '), /作者明确通过.*免费额度/)
      assert.equal(ref.steps, undefined)
      assert.equal(ref.step.practice, undefined)
      assert.equal(parts[1].text, '只检查本格的取景')
      return completion({ reply: '等待本格画面。' })
    },
  })
  await agent.send(
    message(store, {
      messages: [
        { role: 'user', text: '只检查本格的取景', techniqueIds: ['workflow-dual-page/v5'] },
      ],
    }),
  )
  assert.deepEqual(store.project, before)
})

test('引用纯文字漫画技巧只附一份 Markdown，不读图也不改漫画', async (t) => {
  const store = await workspace(t)
  const before = structuredClone(store.project)
  const agent = new WorkspaceAgent(store, {
    settings,
    referenceDirectory: join(process.cwd(), 'tests', 'no-images-here'),
    fetchImpl: async (_url, options) => {
      const parts = JSON.parse(String(options?.body)).messages.at(-1).content
      assert.equal(parts.length, 2)
      assert.equal(parts[0].type, 'text')
      const article = JSON.parse(parts[0].text)
      assert.equal(article.category, '分镜连续性')
      assert.equal(article.topic, '连读与补格')
      assert.ok(article.markdown.startsWith('# ' + article.reference))
      assert.match(article.markdown, /## 试读/)
      assert.equal(parts[1].text, '这一格有必要吗')
      return completion({ reply: '可以把接触和反应留在同一格。' })
    },
  })
  const id = 'note-one-moment'
  await agent.send(
    message(store, {
      messages: [{ role: 'user', text: '这一格有必要吗', techniqueIds: [id, id] }],
    }),
  )
  assert.deepEqual(store.project, before)
})

test('引用画风预设会保留正负向原文，并且不修改生图设置', async (t) => {
  const store = await workspace(t)
  const project = structuredClone(store.project)
  const agent = new WorkspaceAgent(store, {
    settings,
    fetchImpl: async (_url, options) => {
      const parts = JSON.parse(String(options?.body)).messages.at(-1).content
      assert.deepEqual(JSON.parse(parts[0].text), {
        reference: stylePreset.name,
        template: styleTemplate,
      })
      assert.equal(
        styleTemplate,
        [
          '[Prompt]',
          stylePreset.prompt,
          '',
          '[Undesired Content]',
          stylePreset.undesiredContent,
        ].join('\n'),
      )
      assert.equal(parts.length, 2)
      return completion({ reply: '可在 V5 卡片中粘贴该模板。' })
    },
  })
  await agent.send(
    message(store, {
      messages: [{ role: 'user', text: '引用这个画风', techniqueIds: [stylePreset.id] }],
    }),
  )
  assert.deepEqual(store.project, project)
})

test('引用制作指南按顺序附前后图，历史只带检查方法，不把图当作当前画稿', async (t) => {
  const store = await workspace(t)
  const id = 'guide-depth'
  const guide = guideById.get(id)!
  const agent = new WorkspaceAgent(store, {
    settings,
    referenceDirectory: join(process.cwd(), 'src/renderer/public/reference'),
    fetchImpl: async (_url, opts) => {
      const messages = JSON.parse(String(opts?.body)).messages
      const prev = messages.at(-3).content
      const now = messages.at(-1).content
      assert.equal(prev.length, 2)
      assert.equal(now.length, 6)
      assert.deepEqual(JSON.parse(now[0].text), guideReference(guide))
      assert.match(now[1].text, /修改前/)
      assert.match(now[3].text, /修改后/)
      for (const i of [2, 4]) {
        assert.match(now[i].image_url.url, /^data:image\/jpeg;base64,/)
      }
      assert.notEqual(now[2].image_url.url, now[4].image_url.url)
      assert.equal(now[5].text, '画面前后关系清楚吗')
      return completion({ reply: '先看立面。' })
    },
  })
  const rev = store.project.revision
  const result = await agent.send(
    message(store, {
      messages: [
        { role: 'user', text: '看看示例', techniqueIds: [id] },
        { role: 'assistant', text: '好' },
        { role: 'user', text: '画面前后关系清楚吗', techniqueIds: [id, id] },
      ],
    }),
  )
  assert.equal(result.text, '先看立面。')
  assert.equal(store.project.revision, rev)
})

test('画布 AI 可同时准备原稿气泡、只排字和带脚点位置的 V5 留白配方', async (t) => {
  const { store, boardId, compositionId: id, send } = await directorFixture(t)
  const plane = { horizon: 0.36, eyeCm: 156 }
  const emptyBalloon = { kind: 'shiver', side: 'right' }
  await send([
    { type: 'layout.apply', id, templateId: 'four-grid', slotRefs: ['a', 'b'] },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'a',
      kind: 'balloon',
      balloonInk: 'flame',
      text: '停一下',
    },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'a',
      kind: 'balloon',
      balloonInk: 'note',
      text: '第二天',
    },
    {
      type: 'lettering.place',
      id,
      panelRefOrId: 'b',
      kind: 'balloon',
      balloonStyle: 'borderless',
      text: '好',
    },
    {
      type: 'workflow.create',
      kind: 'nai-v5',
      targetCompositionId: id,
      targetPanelRefOrId: 'b',
      recipe: {
        prompt: 'scene',
        plane,
        emptyBalloon,
        subjects: [
          { prompt: 'standing', center: [0.3, 0.6], footing: { footY: 0.85, heightCm: 158 } },
        ],
      },
    },
  ])
  const bubbles = store.project.pages[0].layers.filter((l) => l.kind === 'balloon')
  assert.deepEqual(
    bubbles.map((l) => l.balloonStyle),
    ['shout', 'caption', 'borderless'],
  )
  assert.deepEqual(
    bubbles.map((l) => l.tails?.length),
    [1, 0, 0],
  )
  assert.equal(bubbles[2].strokeWidth, 0)
  const card = findCanvasBoard(store.project, boardId)!.items.find((i) => i.kind === 'nai-v5')
  assert(card?.kind === 'nai-v5')
  assert.deepEqual(card.recipe.emptyBalloon, emptyBalloon)
  assert.deepEqual(card.recipe.plane, plane)
  assert.equal(card.recipe.subjects[0].footing?.heightCm, 158)
  execute(store, { type: 'history.undo' })
  assert.equal(store.project.pages[0].layers.length, 0)
})
