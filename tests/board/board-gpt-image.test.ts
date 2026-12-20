import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import test, { type TestContext } from 'node:test'
import sharp from 'sharp'

import { GptImageQueue } from '@/main/module/generation'
import { ProjectStore } from '@/main/module/project'
import { aiSettingsSchema } from '@/shared/review/annotations'
import { cameraSetup, initialLens } from '@/shared/camera/camera-stage'
import { packStage, placeStage } from '@/shared/stage/stage-model'
import {
  boardAssetIds,
  findCanvasBoard,
  findBoard,
  findGptImageCard,
  gptImageRecipeSchema,
  type GptImageReference,
} from '@/shared/board/element'

const setup = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-gpt-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const settings = () =>
    aiSettingsSchema.parse({
      gptImageApiKey: 'test-image-key',
      gptImageBaseUrl: 'https://relay.example/v1',
    })
  const command = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  const boardId = randomUUID()
  command({ type: 'board.add', id: boardId, name: '试稿' })
  const add = (references: GptImageReference[] = []) => {
    const id = randomUUID()
    command({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'gpt-image',
        x: 0,
        y: 0,
        width: 320,
        height: 380,
        status: 'running',
        recipe: { prompt: 'test', references },
      },
    })
    return id
  }
  const card = (id: string) => findGptImageCard(store.project, id)!
  const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: '#abc' } })
    .png()
    .toBuffer()
  return { store, settings, command, add, boardId, card, png }
}
const until = async (condition: () => boolean) => {
  const end = Date.now() + 5000
  while (!condition()) {
    assert.ok(Date.now() < end, '任务超时')
    await pause(5)
  }
}
test('无图走 generations；单图及多图走 edits，保留裁切、画幅和 PNG 版本', async (t) => {
  const { store, settings, add, command, boardId, card, png } = await setup(t)
  const first = await store.importImage(png, 'artwork', { libraryRole: 'work' })
  const second = await store.importImage(png, 'artwork', { libraryRole: 'work' })
  assert.ok(first && second)
  const viewId = randomUUID()
  command({
    type: 'asset.view.set',
    id: first.id,
    view: { id: viewId, name: '裁切', left: 2, top: 4, width: 32, height: 16 },
  })
  for (const count of [0, 1, 2]) {
    const refs = [{ assetId: first.id, viewId }, { assetId: second.id }].slice(0, count)
    const id = add(refs)
    assert.equal(findCanvasBoard(store.project, boardId)?.items.at(-1)?.id, id)
    assert.ok(!findBoard(store.project, boardId)?.items.some((item) => item.id === id))
    assert.equal(card(id).status, 'idle')
    if (count) {
      command({
        type: 'board.edit',
        boardId,
        actions: [{ type: 'board.item.update', id, patch: { gptRecipe: { size: '1536x1024' } } }],
      })
    }
    assert.deepEqual(card(id).recipe.references, refs)
    const fetchImpl: typeof fetch = async (url, init) => {
      if (String(url) === 'https://cdn.example/result') {
        assert.equal(new Headers(init?.headers).has('authorization'), false)
        return new Response(new Uint8Array(await sharp(png).webp().toBuffer()))
      }
      assert.equal(url, 'https://relay.example/v1/images/' + (count ? 'edits' : 'generations'))
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-image-key')
      if (count) {
        assert.ok(Buffer.isBuffer(init?.body))
        assert.equal(init.redirect, 'follow')
        const form = await new Response(init.body, { headers: init.headers }).formData()
        assert.equal(form.get('model'), 'image2.6')
        assert.equal(form.get('size'), '1536x1024')
        assert.equal(form.get('prompt'), 'test')
        const images = form.getAll(count === 1 ? 'image' : 'image[]')
        assert.equal(images.length, count)
        const firstImage = images[0]
        assert.ok(firstImage instanceof Blob)
        const meta = await sharp(Buffer.from(await firstImage.arrayBuffer())).metadata()
        assert.deepEqual([meta.format, meta.width, meta.height], ['png', 32, 16])
        return Response.json({ data: [{ url: 'https://cdn.example/result' }] })
      }
      assert.deepEqual(JSON.parse(String(init?.body)), { model: 'image2.6', prompt: 'test' })
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    }
    const queue = new GptImageQueue(store, { settings, fetchImpl })
    queue.runCard(id)
    assert.throws(() => queue.runCard(id), /已有/)
    await until(() => card(id).status === 'idle' || card(id).status === 'failed')
    assert.equal(card(id).status, 'idle', card(id).errorMessage ?? '')
    assert.deepEqual([card(id).width, card(id).height], [320, 480])
    const output = card(id).displayedAssetId!
    assert.deepEqual(card(id).runAssetIds, [output])
    assert.equal(store.project.assets.find((a) => a.id === output)?.originBoardId, boardId)
    assert.ok(boardAssetIds(store.project, boardId).has(output))
    assert.equal((await sharp(await readFile(store.assetPath(output))).metadata()).format, 'png')
  }
  assert.equal(store.pruneUnusedWorkAssets().removed, 0)
  command({ type: 'board.remove', boardId })
  assert.equal(store.pruneUnusedWorkAssets().removed, 0)
  command({ type: 'history.undo' })
  assert.ok(boardAssetIds(store.project, boardId).has(first.id))
  assert.throws(() =>
    gptImageRecipeSchema.parse({ references: Array(17).fill({ assetId: first.id }) }),
  )
})

test('GPT 仅在主动勾选后追加本地灰模取景图，原图顺序和构图快照不变', async (t) => {
  const { store, settings, command, add, card, png } = await setup(t)
  const model = packStage('原始文件名.glb', [-1, 0, -2, 1, 0, -2, 0, 2, -2], [0, 1, 2])
  command({ type: 'board.scene.add', model })
  const snapshot = { ...cameraSetup('single'), stage: placeStage(model), lens: initialLens() }
  const asset = await store.importImage(png, 'artwork', { libraryRole: 'work' })
  assert.ok(asset)
  for (const isGuided of [false, true]) {
    const id = add([{ assetId: asset.id }])
    const blocking = { snapshot, ...(isGuided ? { sceneGuide: { strength: 0.7 } } : {}) }
    command({ type: 'board.item.update', id, patch: { blocking } })
    const fetchImpl: typeof fetch = async (url, init) => {
      assert.equal(url, 'https://relay.example/v1/images/edits')
      assert.ok(Buffer.isBuffer(init?.body))
      const form = await new Response(init.body, { headers: init.headers }).formData()
      const prompt = String(form.get('prompt'))
      assert.equal(prompt.includes('最后一张图是灰模取景图'), isGuided)
      assert.doesNotMatch(prompt, /原始文件名/)
      const images = form.getAll(isGuided ? 'image[]' : 'image')
      assert.equal(images.length, isGuided ? 2 : 1)
      const sizes = await Promise.all(
        images.map(async (image) => {
          assert.ok(image instanceof Blob)
          const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
          return [meta.width, meta.height]
        }),
      )
      assert.deepEqual(
        sizes,
        isGuided
          ? [
              [64, 96],
              [1280, 720],
            ]
          : [[64, 96]],
      )
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    }
    new GptImageQueue(store, { settings, fetchImpl }).runCard(id)
    await until(() => card(id).status === 'idle' || card(id).status === 'failed')
    assert.equal(card(id).status, 'idle', card(id).errorMessage ?? '')
    assert.deepEqual(card(id).blocking, blocking)
  }
})

test('双并发、撤销、删除中止和恢复均隔离迟到的结果', async (t) => {
  const { store, settings, add, command, boardId, card, png } = await setup(t)
  const calls: { signal: AbortSignal; finish: (value: Response) => void }[] = []
  const queue = new GptImageQueue(store, {
    settings,
    fetchImpl: (_url, init) =>
      new Promise((resolve) => calls.push({ signal: init!.signal!, finish: resolve })),
  })
  const ids = [add(), add(), add()]
  ids.forEach((id) => queue.runCard(id))
  await until(() => calls.length === 2)
  assert.equal(card(ids[2]).status, 'queued')
  queue.cancel(ids[0])
  assert.ok(calls[0].signal.aborted)
  calls[0].finish(Response.json({ data: [{ b64_json: png.toString('base64') }] }))
  await until(() => calls.length === 3)
  command({ type: 'board.remove', boardId })
  assert.ok(calls.every((call) => call.signal.aborted))
  command({ type: 'history.undo' })
  calls
    .slice(1)
    .forEach((call) => call.finish(Response.json({ data: [{ b64_json: png.toString('base64') }] })))
  await pause(30)
  assert.ok(ids.every((id) => card(id).status === 'idle' && !card(id).runAssetIds.length))
  card(ids[0]).status = 'running'
  card(ids[1]).status = 'queued'
  store.persist()
  const restored = new ProjectStore(store.directory, store.runtime)
  new GptImageQueue(restored, { settings }).recover()
  assert.equal(findGptImageCard(restored.project, ids[0])?.status, 'failed')
  assert.equal(findGptImageCard(restored.project, ids[1])?.status, 'idle')
})

test('服务端错误脱敏和下载体积限制', async (t) => {
  const { store, settings, add, card } = await setup(t)
  const id = add()
  for (const isOversized of [false, true]) {
    const queue = new GptImageQueue(store, {
      settings,
      fetchImpl: async (url) => {
        if (!isOversized) {
          return Response.json({ error: { message: 'invalid test-image-key' } }, { status: 401 })
        }
        if (String(url).endsWith('generations')) {
          return Response.json({ data: [{ url: 'https://cdn.example/test' }] })
        }
        return new Response(null, { headers: { 'content-length': String(31 * 1024 * 1024) } })
      },
    })
    queue.runCard(id)
    await until(() => card(id).status === 'failed')
    assert.match(card(id).errorMessage!, isOversized ? /30MB/ : /401/)
    assert.ok(!card(id).errorMessage!.includes('test-image-key'))
    if (!isOversized) {
      assert.match(card(id).errorMessage!, /invalid \[已隐藏\]/)
    }
  }
})

test('多图字段兼容重试与 chat 回退保留全部参考图并解析 Markdown', async (t) => {
  const { store, settings, add, card, png } = await setup(t)
  const asset = await store.importImage(png, 'artwork', { libraryRole: 'work' })
  const second = await store.importImage(png, 'artwork', { libraryRole: 'work' })
  const id = add([{ assetId: asset!.id }, { assetId: second!.id }])
  let attempts = 0
  const queue = new GptImageQueue(store, {
    settings,
    fetchImpl: async (url, init) => {
      attempts++
      if (attempts < 3) {
        assert.match(String(url), /images\/edits$/)
        const form = await new Response(init?.body, { headers: init?.headers }).formData()
        assert.equal(form.getAll(attempts === 1 ? 'image[]' : 'image').length, 2)
        return new Response('unsupported endpoint', { status: attempts === 1 ? 422 : 404 })
      }
      assert.match(String(url), /chat\/completions$/)
      const content = JSON.parse(String(init?.body)).messages[0].content
      assert.deepEqual(
        content.map((part: { type: string }) => part.type),
        ['text', 'image_url', 'image_url'],
      )
      assert.match(content[1].image_url.url, /^data:image\/png;base64,/)
      return Response.json({
        choices: [
          { message: { content: '![图](data:image/png;base64,' + png.toString('base64') + ')' } },
        ],
      })
    },
  })
  queue.runCard(id)
  await until(() => card(id).status === 'idle' || card(id).status === 'failed')
  assert.equal(card(id).status, 'idle', card(id).errorMessage ?? '')
  assert.equal(attempts, 3)
})
test('兼容二进制、data URI、images 和 output 图片响应', async (t) => {
  const { store, settings, add, card, png } = await setup(t)
  const uri = 'data:image/png;base64,' + png.toString('base64')
  for (const response of [
    new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } }),
    ...[
      { data: [{ url: uri }] },
      { data: [{ b64_json: uri }] },
      { images: [uri] },
      { output: [{ result: png.toString('base64') }] },
    ].map((body) => Response.json(body)),
  ]) {
    const id = add()
    new GptImageQueue(store, { settings, fetchImpl: async () => response }).runCard(id)
    await until(() => ['idle', 'failed'].includes(card(id).status))
    assert.equal(card(id).status, 'idle', card(id).errorMessage ?? '')
  }
})

test('文生图中转按服务端端点诊断回退，下载 Markdown 图片时不携带密钥', async (t) => {
  const { store, settings, add, card, png } = await setup(t)
  const id = add()
  const calls: string[] = []
  const queue = new GptImageQueue(store, {
    settings,
    fetchImpl: async (url, init) => {
      calls.push(String(url))
      assert.equal(init?.redirect, 'follow')
      if (String(url).endsWith('/generations')) {
        return Response.json(
          { detail: 'Please use /chat/completions for this model' },
          { status: 400 },
        )
      }
      if (String(url).endsWith('/chat/completions')) {
        assert.deepEqual(JSON.parse(String(init?.body)).messages[0].content, [
          { type: 'text', text: 'test' },
        ])
        return Response.json({
          choices: [{ message: { content: '![画稿](https://cdn.example/image.png)' } }],
        })
      }
      assert.equal(new Headers(init?.headers).has('authorization'), false)
      return new Response(new Uint8Array(png))
    },
  })
  queue.runCard(id)
  await until(() => ['idle', 'failed'].includes(card(id).status))
  assert.equal(card(id).status, 'idle', card(id).errorMessage ?? '')
  assert.deepEqual(calls, [
    'https://relay.example/v1/images/generations',
    'https://relay.example/v1/chat/completions',
    'https://cdn.example/image.png',
  ])
})

test('生图的异常原文和服务端回显不会出现在卡片、恢复副本或诊断中，结果不明时不重发', async (t) => {
  const { store, settings, add, card, png } = await setup(t)
  const logs: unknown[][] = []
  t.mock.method(console, 'warn', (...args: unknown[]) => logs.push(args))
  const hidden = 'private-script /private/scene.png key-else data:image/png;base64,AAA='
  const first = await store.importImage(png, 'artwork')
  const second = await store.importImage(png, 'artwork')
  const id = add([{ assetId: first.id }, { assetId: second.id }])
  const replies = [
    () => Response.json({ error: { message: hidden } }, { status: 400 }),
    () => Response.json({ detail: 'invalid parameter ' + hidden }, { status: 422 }),
    () => Response.json({ message: 'unsupported endpoint ' + hidden }, { status: 503 }),
    () => Response.json({ choices: [{ message: { content: hidden.replace(/data:.+/, '') } }] }),
    () => {
      throw new Error(hidden)
    },
    () => {
      throw new DOMException(hidden, 'TimeoutError')
    },
  ]
  for (const reply of replies) {
    let calls = 0
    const queue = new GptImageQueue(store, {
      settings,
      fetchImpl: async () => {
        calls++
        return reply()
      },
    })
    queue.runCard(id)
    await until(() => card(id).status === 'failed')
    assert.equal(calls, 1)
    assert.equal(card(id).runAssetIds.length, 0)
    assert.match(card(id).errorMessage!, /请求参数无效|核对|缺少图片/)
    store.persist()
    const recovery = await readFile(join(store.directory, 'recovery.json'), 'utf8')
    for (const output of [JSON.stringify(store.state()), recovery, JSON.stringify(logs)]) {
      assert.doesNotMatch(output, /private-script|scene[.]png|key-else|test-image-key|AAA=/)
    }
  }
  assert.ok(logs.length >= 1)
})
