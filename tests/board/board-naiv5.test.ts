import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { zipSync, unzipSync, strFromU8 } from 'fflate'
import sharp from 'sharp'

import {
  createProject,
  makeLayer,
  validateProject,
  projectSchema,
  maxProjectAssets,
} from '@/shared/model'
import {
  boardAssetIds,
  boardRemovalPlan,
  groupBoardElements,
  outputAsset,
  boardImageFillPatch,
  boardItemSchema,
  boardSchema,
  estimateNaiV5Anlas,
  findBoard,
  findNaiV5Card,
  naiV5RecipeSchema,
} from '@/shared/board/element'
import { aiSettingsSchema, pageAnnotationSchema } from '@/shared/review/annotations'
import { aiSettingsService } from '@/main/module/settings'
import { ProjectStore } from '@/main/module/project'
import { imageLayer } from '@/shared/board/card-layer'
import { makeAdoptAction } from '@/shared/board/result-adoption'
import { NaiV5Queue, naiV5Service } from '@/main/module/generation'

const workspace = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-board-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return new ProjectStore(dir, { root: dir, dataDirectory: dir, mode: 'test', mcpConfig: '' })
}
const frame = { x: 20, y: -10, width: 180, height: 220 }
const settings = () => aiSettingsSchema.parse({ naiToken: ' Bearer test-token ' })
const command = (store: ProjectStore, input: unknown) => {
  return store.execute({
    input,
    expectedRevision: store.project.revision,
    operationId: randomUUID(),
  })
}
const add = (store: ProjectStore, item: Record<string, unknown>) => {
  const id = randomUUID()
  command(store, { type: 'board.item.add', item: { ...frame, id, ...item } })
  return id
}
const addCard = (store: ProjectStore) => {
  return add(store, { kind: 'nai-v5', recipe: {}, status: 'running' })
}
const card = (store: ProjectStore, id: string) => {
  const value = findNaiV5Card(store.project, id)
  assert.ok(value)
  return value
}
const until = async (ready: () => boolean) => {
  const deadline = Date.now() + 5000
  while (!ready()) {
    assert.ok(Date.now() < deadline, '等待队列状态超时')
    await pause(5)
  }
}
const png = () => {
  return sharp({ create: { width: 32, height: 16, channels: 3, background: '#e00000' } })
    .png()
    .toBuffer()
}

test('画布批量编辑只提交一次，越出当前画布时完整回滚', async (t) => {
  const store = await workspace(t)
  const first = add(store, { kind: 'text', text: '原文字' })
  const outsideBoard = randomUUID()
  const outside = randomUUID()
  command(store, { type: 'board.add', id: outsideBoard, name: '其他画布' })
  command(store, {
    type: 'board.item.add',
    boardId: outsideBoard,
    item: { ...frame, id: outside, kind: 'text', text: '另一张画布' },
  })
  const before = structuredClone(store.project)
  const edit = { type: 'board.item.update', id: first, patch: { text: '修改后的文字' } }
  assert.throws(
    () =>
      command(store, {
        type: 'board.edit',
        actions: [edit, { type: 'board.item.remove', id: outside }],
      }),
    /当前画布/,
  )
  assert.deepEqual(store.project, before)
  assert.throws(
    () =>
      command(store, {
        type: 'board.edit',
        actions: [
          {
            type: 'layer.add',
            pageId: store.project.activePageId,
            layer: makeLayer('text'),
          },
        ],
      }),
    /当前画布/,
  )
  command(store, {
    type: 'board.edit',
    actions: [edit, { type: 'board.item.update', id: first, patch: { x: 63 } }],
  })
  assert.equal(store.project.revision, before.revision + 1)
  assert.deepEqual(store.project.board?.items[0], {
    ...before.board?.items[0],
    text: '修改后的文字',
    x: 63,
  })
  assert.deepEqual(store.project.boards, before.boards)
  command(store, { type: 'history.undo' })
  assert.deepEqual(store.project.board, before.board)
})

const deferredFetch = () => {
  const calls: { url: string; init?: RequestInit; finish: (r: Response) => void }[] = []
  const fetchImpl: typeof fetch = (input, init) =>
    new Promise((finish) => {
      calls.push({ url: String(input), init, finish })
    })
  return { calls, fetchImpl }
}

test('旧工程、配方默认值、创建上限和稀疏卡片更新', async (t) => {
  const store = await workspace(t)
  assert.equal(projectSchema.parse(createProject()).board, undefined)
  const defaults = naiV5RecipeSchema.parse({})
  assert.deepEqual(defaults, {
    model: 'nai-diffusion-5-full',
    prompt: 'monochrome, greyscale, manga, clean lineart, screentone, ',
    negative: '',
    width: 832,
    height: 1216,
    steps: 28,
    scale: 5,
    references: [],
    subjects: [],
  })
  const ref = { assetId: randomUUID(), role: 'character' }
  for (const invalid of [
    { references: Array(7).fill(ref) },
    { references: [{ ...ref, strength: 0 }] },
    { width: 65 },
    { height: 2112 },
    { steps: 51 },
    { scale: -1 },
    { seed: 2 ** 32 },
    { subjects: [{ prompt: '  ' }] },
    { subjects: Array(23).fill({ prompt: 'girl' }) },
    { subjects: [{ prompt: 'girl', center: [1.1, 0] }] },
  ]) {
    assert.equal(naiV5RecipeSchema.safeParse(invalid).success, false)
  }
  const id = addCard(store)
  assert.equal(card(store, id).status, 'idle')
  const update = (patch: unknown) => command(store, { type: 'board.item.update', id, patch })
  update({ z: 7, title: 'A' })
  update({ x: -12 })
  assert.deepEqual([card(store, id).x, card(store, id).z, card(store, id).title], [-12, 7, 'A'])
  for (const patch of [
    { status: 'running' },
    { runAssetIds: [] },
    { viewId: randomUUID() },
    { y: -50001 },
  ]) {
    assert.throws(() => update(patch))
  }
  const item = card(store, id)
  assert.throws(() => command(store, { type: 'board.item.add', item }), /重复/)
  assert.equal(boardSchema.safeParse({ items: Array(301).fill(item) }).success, false)
  assert.equal(
    boardItemSchema.safeParse({ ...item, runAssetIds: Array(51).fill(randomUUID()) }).success,
    false,
  )
  command(store, { type: 'board.item.remove', id })
  command(store, { type: 'history.undo' })
  assert.equal(card(store, id).x, -12)
  command(store, { type: 'history.undo' })
  assert.equal(card(store, id).x, 20)
  command(store, { type: 'history.undo' })
  command(store, { type: 'history.undo' })
  assert.equal(store.project.board, undefined)
  for (let i = 0; i < 4; i++) {
    command(store, { type: 'history.redo' })
  }
  assert.deepEqual(store.state().project.board?.items, [])
})

test('工作板并列保存同一页位的两个方案，采用与移除可撤销', async (t) => {
  const store = await workspace(t)
  const pageId = store.project.activePageId
  const variant = randomUUID()
  command(store, { type: 'page.duplicate-variant', sourcePageId: pageId, newPageId: variant })
  add(store, { kind: 'page', pageId })
  add(store, { kind: 'page', pageId: variant })
  command(store, { type: 'page.adopt-variant', pageId: variant })
  assert.equal(store.project.pages.find((page) => page.id === variant)?.adopted, true)
  assert.equal(store.project.board?.items.length, 2)
  command(store, { type: 'page.remove-variant', pageId })
  assert.deepEqual(
    store.project.board?.items.map((i) => i.kind === 'page' && i.pageId),
    [variant],
  )
  validateProject(store.project)
  command(store, { type: 'history.undo' })
  assert.equal(store.project.board?.items.length, 2)
  assert.throws(() => add(store, { kind: 'page', pageId: randomUUID() }))
})

test('多张画布独立保存素材、名称与布局，原工程画布的入口继续可用', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  const legacyId = add(store, { kind: 'page', pageId: store.project.activePageId })
  command(store, { type: 'board.add', id: boardId, name: '角色设定' })
  command(store, { type: 'board.rename', name: '工作画布' })
  command(store, { type: 'board.rename', boardId, name: '试稿' })
  const path = join(store.directory, 'reference.png')
  await writeFile(path, await png())
  await store.importBoardImages({
    paths: [path],
    x: 200,
    y: -100,
    session: store.projectSession,
    boardId,
  })
  const image = findBoard(store.project, boardId)?.items[0]
  assert.ok(image?.kind === 'image')
  assert.equal(findBoard(store.project)?.items[0].id, legacyId)
  assert.equal(findBoard(store.project)?.name, '工作画布')
  assert.equal(findBoard(store.project, boardId)?.name, '试稿')
  assert.equal(
    store.project.assets.find((asset) => asset.id === image.assetId)?.originBoardId,
    boardId,
  )
  command(store, { type: 'board.rename', boardId, name: '试稿', group: ' 第一话 ' })
  assert.equal(findBoard(store.project, boardId)?.group, '第一话')
  command(store, { type: 'history.undo' })
  assert.equal(findBoard(store.project, boardId)?.group, undefined)
  command(store, { type: 'history.redo' })
  assert.throws(
    () =>
      command(store, {
        type: 'board.item.update',
        boardId: randomUUID(),
        id: image.id,
        patch: { x: 248 },
      }),
    /不存在/,
  )
  command(store, { type: 'board.item.update', id: image.id, patch: { x: 248 } })
  assert.equal(findBoard(store.project, boardId)?.items[0].x, 248)
  const archived = join(store.directory, 'boards.chiyo')
  store.save(archived)
  store.open(archived)
  assert.equal(findBoard(store.project)?.items[0].id, legacyId)
  assert.equal(findBoard(store.project, boardId)?.items[0].id, image.id)
  assert.equal(store.pruneUnusedWorkAssets().removed, 0)
})

test('在指定画布创建构图一步撤销，错误画布不产生孤立页面', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  command(store, { type: 'board.add', id: boardId, name: '构图' })
  const page = { ...store.project.pages[0], id: randomUUID(), name: '插画' }
  const placement = { ...frame, id: randomUUID(), boardId }
  const initialPageCount = store.project.pages.length
  assert.throws(
    () =>
      command(store, {
        type: 'page.add',
        page,
        boardPlacement: { ...placement, boardId: randomUUID() },
      }),
    /画布不存在/,
  )
  assert.equal(store.project.pages.length, initialPageCount)
  command(store, { type: 'page.add', page, boardPlacement: placement })
  assert.equal(store.project.pages.length, initialPageCount + 1)
  const item = findBoard(store.project, boardId)?.items[0]
  assert.equal(item?.kind === 'page' && item.pageId, page.id)
  command(store, { type: 'history.undo' })
  assert.equal(store.project.pages.length, initialPageCount)
  assert.deepEqual(findBoard(store.project, boardId)?.items, [])
})

test('三种参考、裁切像素、强度、服装偏好与 22 个角色坐标', async (t) => {
  const store = await workspace(t)
  const blue = Buffer.from([0, 0, 255])
  const source = await sharp(await png())
    .composite([{ input: blue, raw: { width: 1, height: 1, channels: 3 }, left: 20, top: 5 }])
    .png()
    .toBuffer()
  const asset = await store.importImage(source, 'character')
  const view = { id: randomUUID(), name: '蓝色细节', left: 20, top: 5, width: 1, height: 1 }
  command(store, { type: 'asset.view.set', id: asset.id, view })
  const recipe = naiV5RecipeSchema.parse({
    model: 'nai-diffusion-5-curated',
    seed: 0,
    prompt: 'scene',
    negative: 'blur',
    references: [
      {
        assetId: asset.id,
        viewId: view.id,
        role: 'character',
        preferSameOutfit: true,
        strength: 4.75,
      },
      { assetId: asset.id, role: 'outfit', strength: 0.01 },
      { assetId: asset.id, role: 'style' },
    ],
    subjects: Array.from({ length: 22 }, (_, i) => ({
      prompt: '  person ' + i + '  ',
      negative: 'hat ' + i,
      center: [i / 21, 0.7],
    })),
  })
  const payload = await naiV5Service.buildNaiV5Payload(store.project, recipe, (id) =>
    store.assetPath(id),
  )
  assert.equal(payload.model, recipe.model)
  assert.equal(payload.action, 'generate')
  const p = payload.parameters
  assert.deepEqual(
    [p.params_version, p.seed, p.sampler, p.noise_schedule],
    [3, 0, 'k_euler_ancestral', 'karras'],
  )
  assert.deepEqual(
    p.director_reference_descriptions?.map((d) => d.caption.base_caption),
    ['character_mainoutfit', 'costume', 'style'],
  )
  assert.deepEqual(p.director_reference_strength_values, [4.75, 0.01, 1])
  assert.deepEqual(p.director_reference_secondary_strength_values, [0, 0, 0])
  assert.deepEqual(p.director_reference_information_extracted, [1, 1, 1])
  assert.equal(p.v4_prompt.use_coords, true)
  assert.equal(p.v4_prompt.caption.base_caption, 'scene')
  assert.equal(p.v4_negative_prompt.caption.base_caption, 'blur')
  for (let i = 0; i < 22; i++) {
    const centers = [{ x: i / 21, y: 0.7 }]
    assert.deepEqual(p.v4_prompt.caption.char_captions[i], { char_caption: 'person ' + i, centers })
    assert.deepEqual(p.v4_negative_prompt.caption.char_captions[i], {
      char_caption: 'hat ' + i,
      centers,
    })
  }
  const images = p.director_reference_images!
  assert.equal(images.length, 3)
  assert.equal(images[1], images[2])
  const stats = await sharp(Buffer.from(images[0], 'base64')).stats()
  assert.equal(stats.channels[0].max, 0)
  assert.equal(stats.channels[2].min, 255)
  const bucket = await sharp(Buffer.from(images[1], 'base64')).metadata()
  assert.deepEqual([bucket.width, bucket.height], [1408, 704])
  const base = await naiV5Service.buildNaiV5Payload(
    store.project,
    { ...recipe, img2img: { assetId: asset.id, viewId: view.id, strength: 0.33, noise: 0.12 } },
    (id) => store.assetPath(id),
  )
  assert.equal(base.action, 'img2img')
  assert.equal(base.model, recipe.model)
  assert.deepEqual(
    [base.parameters.strength, base.parameters.noise, base.parameters.extra_noise_seed],
    [0.33, 0.12, 0xffffffff],
  )
  assert.deepEqual(base.parameters.director_reference_images, images)
  const prepared = sharp(Buffer.from(base.parameters.image!, 'base64'))
  const meta = await prepared.metadata()
  assert.deepEqual([meta.width, meta.height, meta.hasAlpha], [recipe.width, recipe.height, false])
  assert.equal((await prepared.stats()).channels[2].min, 255)
  assert.deepEqual(estimateNaiV5Anlas(recipe), { referenceCount: 3, referenceCost: 15 })
  const bare = await naiV5Service.buildNaiV5Payload(
    store.project,
    naiV5RecipeSchema.parse({}),
    () => {
      throw Error()
    },
  )
  assert.equal('director_reference_images' in bare.parameters, false)
  const missing = randomUUID()
  for (const item of [
    { kind: 'nai-v5', recipe: { img2img: { assetId: missing } } },
    { kind: 'nai-v5', recipe: { img2img: { assetId: asset.id, viewId: missing } } },
    { kind: 'image', assetId: missing },
    { kind: 'image', assetId: asset.id, viewId: missing },
    { kind: 'nai-v5', recipe: { references: [{ assetId: missing, role: 'style' }] } },
    {
      kind: 'nai-v5',
      recipe: { references: [{ assetId: asset.id, viewId: missing, role: 'style' }] },
    },
    { kind: 'nai-v5', recipe: {}, runAssetIds: [missing] },
    { kind: 'nai-v5', recipe: {}, displayedAssetId: missing },
  ]) {
    assert.throws(() => add(store, item), /素材或局部取景不存在/)
  }
})

test('双并发队列在排版和撤销期间入库，单卡去重、排队取消和迟到回包隔离', async (t) => {
  const store = await workspace(t)
  const http = deferredFetch()
  const queue = new NaiV5Queue(store, { settings, fetchImpl: http.fetchImpl })
  const [a, b, c, d] = Array.from({ length: 4 }, () => addCard(store))
  for (const id of [a, b, c, d]) {
    assert.equal(findNaiV5Card(queue.runCard(id).project, id)?.status, 'queued')
  }
  assert.throws(() => queue.runCard(a), /已有/)
  await until(() => http.calls.length === 2)
  assert.equal(store.isBusy, false)
  assert.equal(card(store, c).status, 'queued')
  command(store, { type: 'board.item.update', id: a, patch: { x: 321 } })
  const zip = zipSync({ 'image.png': await png() })
  const first = http.calls[0]
  assert.equal(first.url, 'https://image.novelai.net/ai/generate-image')
  assert.equal(new Headers(first.init?.headers).get('Accept'), 'application/zip')
  assert.equal(new Headers(first.init?.headers).get('Authorization'), 'Bearer test-token')
  queue.cancel(d)
  first.finish(new Response(Buffer.from(zip)))
  await until(() => card(store, a).status === 'idle' && http.calls.length === 3)
  assert.deepEqual([card(store, a).width, card(store, a).height], [180, 90])
  const result = card(store, a).displayedAssetId!
  assert.deepEqual(card(store, a).runAssetIds, [result])
  assert.equal(store.project.assets.find((a) => a.id === result)?.originBoardId, 'default')
  assert.equal(store.project.assets.find((a) => a.id === result)?.libraryRole, 'work')
  command(store, { type: 'history.undo' })
  assert.equal(card(store, a).x, 20)
  assert.equal(card(store, a).displayedAssetId, result)
  command(store, { type: 'history.redo' })
  assert.deepEqual(card(store, a).runAssetIds, [result])
  queue.cancel(b)
  assert.equal(http.calls[1].init?.signal?.aborted, true)
  assert.equal(card(store, b).status, 'idle')
  http.calls[1].finish(new Response(Buffer.from(zip)))
  http.calls[2].finish(new Response(new Uint8Array(await png())))
  await until(() => card(store, c).runAssetIds.length === 1)
  assert.equal(store.project.assets.length, 2)
  assert.deepEqual(card(store, b).runAssetIds, [])
  assert.equal(http.calls.length, 3)
  command(store, { type: 'board.item.remove', id: a })
  command(store, { type: 'history.undo' })
  assert.deepEqual(card(store, a).runAssetIds, [result])
  validateProject(store.project)
  while (store.past.length) {
    command(store, { type: 'history.undo' })
  }
  assert.ok(!store.project.board)
  assert.ok(store.project.assets.some((asset) => asset.id === result))
  while (store.future.length) {
    command(store, { type: 'history.redo' })
  }
  assert.equal(findNaiV5Card(store.project, a), undefined)
  assert.ok(store.project.assets.some((asset) => asset.id === result))
  command(store, { type: 'history.undo' })
  assert.deepEqual(card(store, a).runAssetIds, [result])
})

test('恢复文件中的付费任务不重发；全部取消后同卡可重新运行', async (t) => {
  const original = await workspace(t)
  const ids = Array.from({ length: 3 }, () => addCard(original))
  card(original, ids[0]).status = 'running'
  card(original, ids[1]).status = 'queued'
  original.persist()
  const store = new ProjectStore(original.directory, original.runtime)
  const http = deferredFetch()
  const queue = new NaiV5Queue(store, { settings, fetchImpl: http.fetchImpl })
  queue.recover()
  assert.deepEqual(
    ids.map((id) => card(store, id).status),
    ['failed', 'idle', 'idle'],
  )
  assert.equal(http.calls.length, 0)
  for (const id of ids) {
    queue.runCard(id)
  }
  await until(() => http.calls.length === 2)
  queue.cancel()
  assert.deepEqual(
    ids.map((id) => card(store, id).status),
    ['idle', 'idle', 'idle'],
  )
  assert.ok(http.calls.every((call) => call.init?.signal?.aborted))
  queue.runCard(ids[0])
  const image = new Uint8Array(await png())
  for (const call of http.calls) {
    call.finish(new Response(image))
  }
  await until(() => http.calls.length === 3)
  http.calls[2].finish(new Response(image))
  await until(() => card(store, ids[0]).status === 'idle')
  assert.equal(store.project.assets.length, 1)
  assert.deepEqual(card(store, ids[0]).runAssetIds, [store.project.assets[0].id])
})

test('删除运行卡、切换工程、故障和重启恢复均不会追加旧回包或重发请求', async (t) => {
  const store = await workspace(t)
  const http = deferredFetch()
  const queue = new NaiV5Queue(store, { settings, fetchImpl: http.fetchImpl })
  const id = addCard(store)
  queue.runCard(id)
  await until(() => http.calls.length === 1)
  command(store, { type: 'board.item.remove', id })
  http.calls[0].finish(new Response(new Uint8Array(await png())))
  await pause(10)
  command(store, { type: 'history.undo' })
  assert.equal(card(store, id).status, 'idle')
  assert.equal(store.project.assets.length, 0)
  queue.runCard(id)
  await until(() => http.calls.length === 2)
  http.calls[1].finish(
    Response.json({ error: { message: 'rate limit for test-token' } }, { status: 429 }),
  )
  await until(() => card(store, id).status === 'failed')
  assert.match(card(store, id).errorMessage!, /429.*请求过于频繁.*rate limit/)
  assert.ok(!card(store, id).errorMessage?.includes('test-token'))
  queue.runCard(id)
  await until(() => http.calls.length === 3)
  const saved = structuredClone(store.project)
  saved.board!.items.push(
    boardItemSchema.parse({
      ...frame,
      id: randomUUID(),
      kind: 'nai-v5',
      recipe: {},
      status: 'queued',
    }),
  )
  store.replace({ project: saved })
  http.calls[2].finish(new Response(new Uint8Array(await png())))
  await pause(10)
  assert.equal(http.calls[2].init?.signal?.aborted, true)
  assert.equal(store.project.assets.length, 0)
  assert.equal(card(store, id).status, 'failed')
  assert.equal(card(store, saved.board!.items[1].id).status, 'idle')
  queue.recover()
  assert.equal(http.calls.length, 3)
  const missingToken = new NaiV5Queue(store, { settings: () => aiSettingsSchema.parse({}) })
  assert.throws(() => missingToken.runCard(id), /Token/)
  assert.throws(() => queue.runCard(randomUUID()), /不存在/)
  const asset = await store.importImage(await png(), 'artwork')
  store.project.assets = Array.from({ length: maxProjectAssets - 5 }, () => ({
    ...asset,
    id: randomUUID(),
  }))
  assert.throws(() => queue.runCard(id), /清理未引用工作图/)
})

test('清理跨页、工作板、批注、正式库及双向历史引用，只回收孤立工作稿', async (t) => {
  const store = await workspace(t)
  const source = await png()
  const work = async () => {
    return (await store.importImage(source, 'artwork', { libraryRole: 'work' })).id
  }
  const ids: string[] = []
  for (let i = 0; i < 19; i++) {
    ids.push(await work())
  }
  const [
    layer,
    version,
    ref,
    region,
    speaker,
    camera,
    photo,
    draft,
    style,
    proof,
    annotationRef,
    candidate,
    adopted,
    boardImage,
    recipe,
    run,
    display,
    pastOnly,
    futureOnly,
  ] = ids
  const official = await store.importImage(source, 'artwork', { libraryRole: 'reference' })
  const legacy = await store.importImage(source, 'character')
  const garbage = await work()
  const file = store.assetPath(garbage)
  const page = store.project.pages[0]
  page.layers = [
    makeLayer('image', {
      assetId: layer,
      imageVersions: [version],
      referenceIds: [ref],
      regions: [
        {
          id: randomUUID(),
          name: 'R',
          kind: 'other',
          points: [
            [0, 0],
            [1, 0],
            [0, 1],
          ],
          state: '',
          notes: '',
          referenceIds: [region],
        },
      ],
      screenPhoto: {
        assetId: photo,
        corners: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        focus: [0.5, 0.5],
        zoom: 1,
        follow: false,
      },
    }),
    makeLayer('balloon', { speakerDesignId: speaker }),
    makeLayer('panel', { sceneCamera: { assetId: camera, focus: [0.5, 0.5], zoom: 1 } }),
  ]
  page.approvedDraft = {
    assetId: draft,
    styleId: style,
    sha256: official.sha256,
    confirmedAt: new Date().toISOString(),
  }
  page.proofs = [
    {
      id: randomUUID(),
      referenceId: proof,
      referenceHash: official.sha256,
      pageHash: official.sha256,
      pageFocus: [0, 0],
      referenceFocus: [0, 0],
      pageSpan: 64,
      referenceSpan: 64,
      verdict: 'match',
      note: 'ok',
    },
  ]
  page.annotations = [
    pageAnnotationSchema.parse({
      id: randomUUID(),
      index: 1,
      panelId: null,
      mode: 'local',
      region: { shape: 'circle', center: [0.5, 0.5], radius: 0.2 },
      references: [{ assetId: annotationRef, role: 'style' }],
      candidateAssetIds: [candidate],
      adoptedAssetId: adopted,
      createdAt: '',
      updatedAt: '',
    }),
  ]
  add(store, { kind: 'image', assetId: boardImage })
  add(store, {
    kind: 'nai-v5',
    recipe: { references: [{ assetId: recipe, role: 'outfit' }] },
    runAssetIds: [run],
    displayedAssetId: display,
  })
  const pastCard = add(store, { kind: 'image', assetId: pastOnly })
  command(store, { type: 'board.item.remove', id: pastCard })
  add(store, { kind: 'image', assetId: futureOnly })
  command(store, { type: 'history.undo' })
  const clean = store.pruneUnusedWorkAssets()
  assert.equal(clean.removed, 1)
  assert.deepEqual(
    new Set(clean.state.project.assets.map((a) => a.id)),
    new Set([...ids, official.id, legacy.id]),
  )
  assert.deepEqual(await readFile(file), source)
  for (const snapshot of [store.project, ...store.past, ...store.future]) {
    assert.ok(!snapshot.assets.some((a) => a.id === garbage))
    validateProject(snapshot)
  }
  command(store, { type: 'history.redo' })
  assert.equal(store.pruneUnusedWorkAssets().removed, 0)
})

test('空图片允许独立保存，取景需要素材，填入素材可单步撤销', async (t) => {
  const store = await workspace(t)
  const asset = await store.importImage(await png(), 'artwork')
  const id = add(store, { kind: 'image', title: '分镜 A' })
  const empty = store.project.board!.items[0]
  assert.ok(empty.kind === 'image' && !empty.assetId)
  validateProject(store.project)
  assert.equal(boardAssetIds(store.project).size, 0)
  assert.throws(
    () => command(store, { type: 'board.item.update', id, patch: { viewId: randomUUID() } }),
    /取景/,
  )
  assert.throws(
    () => command(store, { type: 'board.item.update', id, patch: { assetId: randomUUID() } }),
    /素材/,
  )
  const textId = add(store, { kind: 'text', text: '' })
  assert.throws(
    () => command(store, { type: 'board.item.update', id: textId, patch: { assetId: asset.id } }),
    /不支持/,
  )
  command(store, { type: 'board.item.update', id, patch: boardImageFillPatch(empty, asset) })
  assert.deepEqual(store.project.board!.items[0], { ...empty, assetId: asset.id, height: 90 })
  assert.deepEqual([...boardAssetIds(store.project)], [asset.id])
  command(store, { type: 'history.undo' })
  assert.deepEqual(store.project.board!.items[0], empty)
})

test('本地文件填入指定画布容器，单次撤销恢复尺寸标题与素材记录', async (t) => {
  const store = await workspace(t)
  const boardId = randomUUID()
  const id = randomUUID()
  const file = join(store.directory, '站台.png')
  await writeFile(file, await png())
  command(store, { type: 'board.add', id: boardId, name: '草图' })
  command(store, {
    type: 'board.item.add',
    boardId,
    item: { ...frame, id, kind: 'image', title: '图片' },
  })
  const before = structuredClone(store.project.boards)
  await assert.rejects(store.fillBoardImageFile({ itemId: id, path: file }), /空图片容器/)
  await store.fillBoardImageFile({ itemId: id, path: file, boardId })
  const [asset] = store.project.assets
  assert.deepEqual([asset.originBoardId, asset.libraryRole], [boardId, 'work'])
  const filled = store.project.boards![0].items[0]
  assert.deepEqual(filled, { ...before![0].items[0], title: '站台', height: 90, assetId: asset.id })
  await assert.rejects(store.fillBoardImageFile({ itemId: id, path: file, boardId }), /空图片容器/)
  command(store, { type: 'history.undo' })
  assert.deepEqual(store.project.boards, before)
  assert.equal(store.project.assets.length, 0)
  store.pruneUnusedWorkAssets()
  command(store, { type: 'history.redo' })
  assert.deepEqual(store.project.boards![0].items[0], filled)
  assert.ok((await readFile(store.assetPath(asset.id))).length)
})

test('多图导入作为一步撤销，失败回滚；令牌仅保存于本机设置', async (t) => {
  const store = await workspace(t)
  const path = join(store.directory, 'image.png')
  await writeFile(path, await png())
  const pages = structuredClone(store.project.pages)
  await assert.rejects(store.importBoardImages({ paths: [path, path + '.missing'], x: 0, y: 0 }))
  assert.deepEqual(await readdir(join(store.directory, 'assets')), [])
  await store.importBoardImages({ paths: [path, path], x: 120, y: -80 })
  const items = store.project.board!.items
  assert.equal(items.length, 2)
  assert.ok(items[1].x > items[0].x)
  assert.deepEqual([items[0].x, items[1].y], [120, -80])
  assert.deepEqual(store.project.pages, pages)
  command(store, { type: 'history.undo' })
  assert.equal(store.project.board, undefined)
  assert.equal(store.project.assets.length, 0)
  command(store, { type: 'history.redo' })
  aiSettingsService.save(store.directory, { naiToken: ' local-nai-secret ' })
  const loaded = aiSettingsService.load(store.directory)
  assert.equal(loaded.naiToken, 'local-nai-secret')
  assert.equal(aiSettingsService.getPublicSettings(loaded).hasNaiToken, true)
  assert.ok(!('naiToken' in aiSettingsService.getPublicSettings(loaded)))
  const archive = join(store.directory, 'test.chiyo')
  store.save(archive)
  const manifest = strFromU8(unzipSync(await readFile(archive))['project.json'])
  assert.ok(!manifest.includes('local-nai-secret'))
  store.open(archive)
  assert.deepEqual(store.state().project.board?.items, items)
})

test('关闭标签和取消确认保留非空画布，确认后只删除目标画布', async (t) => {
  const { nextTick } = await import('vue')
  const { editorSession, canUndoNotice } = await import('@/renderer/src/service/editor')
  const { workspaceService, boardDeletion } = await import('@/renderer/src/store/workspace')
  const store = await workspace(t)
  const boardId = randomUUID()
  const emptyId = randomUUID()
  command(store, { type: 'board.add', id: boardId, name: '草稿' })
  command(store, { type: 'board.add', id: emptyId, name: '空画布' })
  command(store, {
    type: 'board.item.add',
    boardId,
    item: { ...frame, id: randomUUID(), kind: 'page', pageId: store.project.activePageId },
  })
  const preferences = new Map<string, string>()
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: preferences.get.bind(preferences),
      setItem: preferences.set.bind(preferences),
    },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      chiyo: {
        execute: async ({
          action,
          expectedRevision,
          operationId,
        }: import('@/shared/model').CommandRequest) =>
          store.execute({ input: action, expectedRevision, operationId }),
      },
    },
  })
  t.after(async () => {
    editorSession.clear()
    await nextTick()
    Reflect.deleteProperty(globalThis, 'window')
    if (previousStorage) {
      Object.defineProperty(globalThis, 'localStorage', previousStorage)
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
  editorSession.receive(store.state())
  await nextTick()
  workspaceService.closeTab('board:' + boardId)
  await workspaceService.deleteBoard(boardId, '草稿')
  assert.equal(boardDeletion.value?.id, boardId)
  workspaceService.cancelBoardDeletion()
  await workspaceService.confirmBoardDeletion()
  assert.equal(store.project.boards?.length, 2)

  await workspaceService.deleteBoard(boardId, '草稿')
  await workspaceService.confirmBoardDeletion()
  assert.deepEqual(
    store.project.boards?.map((board) => board.id),
    [emptyId],
  )
  assert.equal(canUndoNotice.value, true)
  await workspaceService.deleteBoard(emptyId, '空画布')
  assert.equal(boardDeletion.value, undefined)
  assert.equal(store.project.boards?.length, 0)
})

test('删除命名画布后一次撤销完整恢复，主画布和相邻画布不受影响', async (t) => {
  const store = await workspace(t)
  add(store, { kind: 'text', text: '主画布' })
  const boardId = randomUUID()
  command(store, { type: 'board.add', id: boardId, name: '分镜草案' })
  command(store, {
    type: 'board.item.add',
    boardId,
    item: { ...frame, id: randomUUID(), kind: 'text', text: '保留这个镜头' },
  })
  command(store, { type: 'board.add', id: randomUUID(), name: '跨页' })
  const before = structuredClone(store.project)
  command(store, { type: 'board.remove', boardId })
  assert.deepEqual(store.project.boards, before.boards?.slice(1))
  assert.deepEqual(store.project.board, before.board)
  assert.throws(() => command(store, { type: 'board.remove', boardId }), /画布不存在/)
  assert.throws(() => command(store, { type: 'board.remove' }))
  command(store, { type: 'history.undo' })
  assert.deepEqual(store.project.boards, before.boards)
  assert.deepEqual(store.project.board, before.board)
  command(store, { type: 'history.redo' })
  assert.deepEqual(store.project.boards, before.boards?.slice(1))
})

test('图生图及历史底图均保留，工作区清理可撤销', async (t) => {
  const store = await workspace(t)
  const source = await png()
  const base = await store.importImage(source, 'artwork', { libraryRole: 'work' })
  const garbage = await store.importImage(source, 'artwork', { libraryRole: 'work' })
  const id = add(store, { kind: 'nai-v5', recipe: { img2img: { assetId: base.id } } })
  assert.equal(store.pruneUnusedWorkAssets({ isUndoable: true }).removed, 1)
  command(store, { type: 'history.undo' })
  assert.ok(store.project.assets.some((asset) => asset.id === garbage.id))
  command(store, { type: 'board.item.remove', id })
  assert.equal(store.pruneUnusedWorkAssets().removed, 1)
  assert.ok(store.project.assets.some((asset) => asset.id === base.id))
  command(store, { type: 'history.undo' })
  assert.equal(card(store, id).recipe.img2img?.assetId, base.id)
})

test('schema:1 旧卡可移动，锁定仅允许单独解锁，混选删除单步撤销', async (t) => {
  const store = await workspace(t)
  const locked = add(store, { kind: 'text', text: '保留' })
  const free = add(store, { kind: 'image' })
  const other = add(store, { kind: 'text', text: '删除' })
  const items = () => store.project.board!.items
  assert.equal(store.project.schema, 1)
  assert.equal(items()[0].locked ?? false, false)
  const update = (patch: Record<string, unknown>) =>
    command(store, { type: 'board.item.update', id: locked, patch })
  update({ x: 23 })
  update({ locked: true })
  const before = structuredClone(items())
  for (const patch of [
    { x: 5 },
    { height: 100 },
    { width: 100 },
    { locked: false, y: 8 },
    { title: '改名' },
  ]) {
    assert.throws(() => update(patch), /解锁/)
  }
  assert.throws(() => command(store, { type: 'board.item.remove', id: locked }), /解锁/)
  assert.deepEqual(items(), before)
  const plan = boardRemovalPlan(items(), [free, locked, other])
  assert.equal(plan.skipped, 1)
  command(store, {
    type: 'board.edit',
    actions: plan.removable.map(({ id }) => ({ type: 'board.item.remove', id })),
  })
  assert.deepEqual(items(), [before[0]])
  command(store, { type: 'history.undo' })
  assert.deepEqual(items(), before)
  update({ locked: false })
  command(store, { type: 'board.item.remove', id: locked })
  assert.ok(!items().some((i) => i.id === locked))
  command(store, { type: 'history.undo' })
  assert.equal(items()[0].locked, false)
})

test('元素分组使用书稿页序并保留各卡片的画布层级', () => {
  const cards = [
    { kind: 'text', z: 7 },
    { kind: 'page', z: 8, pageIndex: 2 },
    { kind: 'gpt-image', z: 5 },
    { kind: 'image', z: 4 },
    { kind: 'nai-v5', z: 3 },
    { kind: 'page', z: 1, pageIndex: 0 },
    { kind: 'portal', z: 4 },
    { kind: 'blocking', z: 9 },
    { kind: 'camera', z: 10 },
    { kind: 'review', z: 11 },
  ] as const
  const items = [...cards]
  const before = structuredClone(items)
  const groups = groupBoardElements(items)
  assert.deepEqual(
    groups.map((g) => g.kind),
    ['page', 'image', 'nai-v5', 'gpt-image', 'text', 'portal', 'blocking', 'camera', 'review'],
  )
  assert.deepEqual(groups.find((group) => group.kind === 'portal')?.rows, [cards[6]])
  assert.deepEqual(groups.find((group) => group.kind === 'blocking')?.rows, [cards[7]])
  assert.equal(groups.at(-2)?.label, '3D 镜头')
  assert.deepEqual(groups.at(-2)?.rows, [cards[8]])
  assert.equal(groups.at(-1)?.label, '验收单')
  assert.deepEqual(groups.at(-1)?.rows, [cards.at(-1)])
  assert.deepEqual(
    groups[0].rows.map((r) => r.z),
    [1, 8],
  )
  assert.deepEqual(items, before)
})

test('卡片入层精确裁切、插入层序与文件夹，保留来源版本且可单步撤销', async (t) => {
  const store = await workspace(t)
  const asset = await store.importImage(await png(), 'artwork')
  const pageId = store.project.activePageId
  const pageItemId = add(store, { kind: 'page', pageId })
  const sourceId = add(store, { kind: 'image', assetId: asset.id })
  const panel = makeLayer('panel', { rotation: 15 })
  assert.equal(imageLayer({ asset, destination: panel }).grayscale, true)
  assert.equal(
    imageLayer({ asset, destination: panel, view: undefined, isGrayscale: false }).grayscale,
    false,
  )
  assert.equal(imageLayer({ asset }).grayscale, undefined)
  const folder = makeLayer('group')
  const text = makeLayer('text', { folderId: folder.id })
  for (const layer of [panel, folder, text]) {
    command(store, { type: 'layer.add', pageId, layer })
  }
  const page = () => store.project.pages[0]
  const before = structuredClone(page())
  const insert = (targetId: string, placement: string, source = sourceId) =>
    command(store, {
      type: 'layer.insert-card',
      pageId,
      pageItemId,
      sourceId: source,
      assetId: asset.id,
      targetId,
      placement,
    })
  for (const [target, placement] of [
    [panel, 'inside'],
    [folder, 'inside'],
    [text, 'above'],
    [text, 'below'],
  ] as const) {
    const cards = structuredClone(store.project.board!.items)
    insert(target.id, placement)
    const layer = page().layers.find((l) => l.id === store.project.selectedId)!
    assert.equal(layer.assetId, asset.id)
    assert.equal(layer.parentId, target === panel ? panel.id : null)
    assert.equal(layer.grayscale, target === panel ? true : undefined)
    if (target === panel) {
      for (const key of ['x', 'y', 'width', 'height', 'rotation'] as const) {
        assert.equal(layer[key], panel[key])
      }
    } else {
      assert.equal(layer.folderId, folder.id)
    }
    if (target === text) {
      assert.equal(
        page().layers.indexOf(layer) - page().layers.findIndex((l) => l.id === text.id),
        placement === 'above' ? 1 : -1,
      )
    }
    assert.deepEqual(store.project.board!.items, cards)
    command(store, { type: 'history.undo' })
    assert.deepEqual(page(), before)
    assert.equal(store.project.selectedId, text.id)
  }
  const next = await store.importImage(await png(), 'artwork')
  for (const kind of ['nai-v5', 'gpt-image']) {
    const id = add(store, {
      kind,
      recipe: {},
      runAssetIds: [asset.id, next.id],
      displayedAssetId: asset.id,
    })
    assert.equal(outputAsset(store.project.board!.items.find((i) => i.id === id)!), asset.id)
    const source = store.project.board!.items.find((i) => i.id === id)!
    assert(source.kind === 'nai-v5' || source.kind === 'gpt-image')
    const adopt = makeAdoptAction({ project: store.project, source, page: page(), panel })
    assert.equal(adopt.layer.grayscale, true)
    command(store, { type: 'board.item.update', id, patch: { displayedAssetId: next.id } })
    insert(panel.id, 'inside', id)
    assert.equal(page().layers.find((l) => l.id === store.project.selectedId)?.assetId, asset.id)
    command(store, { type: 'history.undo' })
    assert.deepEqual(page(), before)
  }
  for (const layer of [panel, folder]) {
    command(store, { type: 'layer.update', id: layer.id, patch: { locked: true } })
    assert.throws(() => insert(layer.id, 'inside'), /锁定/)
    if (layer === folder) {
      assert.throws(() => insert(text.id, 'above'), /锁定/)
    }
  }
  command(store, { type: 'board.item.update', id: pageItemId, patch: { locked: true } })
  assert.throws(() => insert(panel.id, 'inside'), /漫画页/)
})
