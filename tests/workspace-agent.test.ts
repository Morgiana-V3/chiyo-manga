import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { ProjectStore } from '../src/main/project-store'
import { WorkspaceAgent } from '../src/main/workspace-agent'
import { aiSettingsSchema } from '../src/shared/annotations'
import { findBoard } from '../src/shared/board'
import type { WorkspaceAgentRequest } from '../src/shared/workspace-agent'

const bounds = { x: 0, y: 0, width: 200, height: 200 }
const settings = () => aiSettingsSchema.parse({ apiKey: 'fixture-key' })

function execute(store: ProjectStore, action: unknown) {
  return store.execute(action, store.project.revision, randomUUID())
}

async function workspace(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'chiyo-workspace-agent-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return new ProjectStore(directory, {
    root: directory,
    dataDirectory: directory,
    mode: 'test',
    mcpConfig: '',
  })
}

function message(
  store: ProjectStore,
  partial: Partial<WorkspaceAgentRequest> = {},
): WorkspaceAgentRequest {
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

function completion(answer: unknown) {
  return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] })
}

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
  await store.importBoardImages([filename], 50, 50, store.projectSession, boardId)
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
  await store.importBoardImages([filename, filename], 40, 50, store.projectSession, boardId)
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

test('思考强度按模型协议发送，自动模式保留服务端默认', async (t) => {
  const store = await workspace(t)
  for (const model of ['gpt-4.1', 'deepseek-reasoner', 'relay-model']) {
    for (const effort of ['auto', 'none', 'low', 'medium', 'high'] as const) {
      const deepSeek = model.includes('deepseek') || model === 'relay-model'
      const agent = new WorkspaceAgent(store, {
        settings: () => ({
          ...settings(),
          reasoningEffort: effort,
          baseUrl: model === 'relay-model' ? 'https://api.deepseek.example/v1' : settings().baseUrl,
        }),
        fetchImpl: async (_url, init) => {
          const body = JSON.parse(String(init?.body))
          const sendEffort = effort !== 'auto' && !(deepSeek && effort === 'none')
          assert.equal(body.reasoning_effort, sendEffort ? effort : undefined)
          assert.deepEqual(
            body.thinking,
            deepSeek && effort !== 'auto'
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
