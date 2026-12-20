import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import sharp from 'sharp'

import { createProject, makeLayer, validateProject } from '@/shared/model'
import { aiSettingsSchema } from '@/shared/review/annotations'
import { aiSettingsService } from '@/main/module/settings'
import { ProjectStore } from '@/main/module/project'
import { bananaResult, InkRepairSession, naiV5Service } from '@/main/module/generation'
import { repairCrop, type InkRepair } from '@/shared/artwork/ink-repair'
import { captureLayer, createPasteAction } from '@/shared/layer/layer-copy'
import { duplicateVariant } from '@/shared/book/page-variants'
import { alignedPatches, linkedOriginal } from '@/shared/layer/layers'
import { regionSchema } from '@/shared/artwork/regions'
import { naiV5RecipeSchema, nextShotRecipe, shotPrompt } from '@/shared/board/element'
import { placedArtwork } from '@/renderer/src/service/artwork'

const config = () =>
  aiSettingsSchema.parse({
    bananaApiKey: 'Bearer banana-key',
    naiToken: 'nai-key',
    gptImageApiKey: 'gpt-key',
    gptImageBaseUrl: 'https://example.test/v1',
    gptImageModel: 'local-test',
  })
const png = (width = 512, height = 512, background = '#1847c8') =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer()
const reply = (data: Buffer, type = 'inline_data.done') =>
  'data: ' +
  JSON.stringify({
    content_items: [{ type, mime_type: 'image/png', data: data.toString('base64') }],
  }) +
  '\r\n\r\n'
const sample = async () => new Response(reply(await png()))
const setup = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-ink-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const act = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  const asset = await store.importImage(await png(800, 512, '#fff'), 'artwork')
  const region = regionSchema.parse({
    id: randomUUID(),
    name: '门缝',
    kind: 'background',
    state: '',
    notes: '',
    referenceIds: [],
    points: [
      [0.75, 0.25],
      [0.875, 0.25],
      [0.875, 0.5],
      [0.75, 0.5],
    ],
    holes: [
      [
        [0.78, 0.3],
        [0.81, 0.3],
        [0.81, 0.35],
        [0.78, 0.35],
      ],
    ],
  })
  const frame = makeLayer('panel', { x: 80, y: 120, width: 500, height: 360 })
  const original = makeLayer('image', {
    parentId: frame.id,
    assetId: asset.id,
    regions: [region],
    grayscale: true,
    x: 80,
    y: 120,
    width: 500,
    height: 360,
  })
  const pageId = store.project.activePageId
  for (const layer of [frame, original]) {
    act({ type: 'layer.add', pageId, layer })
  }
  const req: InkRepair = {
    jobId: randomUUID(),
    session: store.projectSession,
    pageId,
    layerId: original.id,
    assetId: asset.id,
    regionId: region.id,
    provider: 'banana',
    instruction: '擦掉日文，保留门缝',
  }
  const session = (fetchImpl: typeof fetch = sample, settings = config) =>
    new InkRepairSession(store, { settings, fetchImpl })
  const layers = () => store.project.pages[0].layers
  return { store, act, asset, frame, original, req, region, session, layers }
}
test('下一格只沿用固定设定，不带上一格的机位、底图、随机种子和本格描述', async () => {
  const previous = naiV5RecipeSchema.parse({
    seriesPrompt: '黑白漫画，银边水手服，黑色低马尾。',
    prompt: '抬头望向天空。',
    negative: 'noise',
    width: 1216,
    height: 832,
    steps: 24,
    scale: 4.8,
    seed: 24,
    img2img: { assetId: randomUUID() },
    references: [
      {
        assetId: randomUUID(),
        role: 'character',
        viewId: randomUUID(),
        strength: 0.76,
        preferSameOutfit: true,
      },
    ],
    subjects: [{ prompt: '黑猫', negative: '长毛', center: [0.1, 0.3] }],
  })
  const next = nextShotRecipe({ source: previous })
  assert.equal(next.seed, undefined)
  assert.equal(next.img2img, undefined)
  assert.equal(next.prompt, '')
  assert.equal(next.negative, previous.negative)
  assert.deepEqual(next.subjects, [{ prompt: '黑猫', negative: '长毛' }])
  assert.deepEqual(next.references, previous.references)
  assert.equal(next.width, 1216)
  next.references[0].strength = 0.88
  assert.equal(previous.references[0].strength, 0.76)
  next.prompt = '坐在墙头。'
  assert.equal(shotPrompt(next), '黑白漫画，银边水手服，黑色低马尾。\n\n坐在墙头。')
  const payload = await naiV5Service.preparePayload({
    recipe: next,
    sources: { references: [{ path: await png() }] },
  })
  assert.equal(payload.input, shotPrompt(next))
  assert.equal(payload.parameters.v4_prompt.caption.base_caption, payload.input)
  assert.equal(payload.action, 'generate')
  const legacy = naiV5RecipeSchema.parse({ prompt: 'scene, monochrome, ' })
  assert.equal(shotPrompt(legacy), legacy.prompt)
})
test('窄幅、出边选区及保留上下文的修稿取景都含完整圈选', () => {
  const edge = repairCrop(
    { width: 200, height: 1000 },
    {
      points: [
        [0, 0],
        [1, 0],
        [1, 0.725],
        [0, 0.725],
      ],
    },
  )
  assert.deepEqual(edge.rect, { left: 0, top: 0, width: 200, height: 725 })
  assert.equal(edge.side, 725)
  assert.equal(edge.padX, 262)
  assert.deepEqual(edge.subject, { left: 36, right: 64, top: 0, bottom: 100 })
  const corner = repairCrop(
    { width: 1000, height: 1000 },
    {
      points: [
        [0.95, 0.9],
        [1, 0.9],
        [1, 1],
      ],
    },
  )
  assert.deepEqual(corner.rect, { left: 616, top: 616, width: 384, height: 384 })
  assert.equal(corner.subject.right, 100)
  assert.equal(corner.subject.bottom, 100)
})
test('完整入格保留宽高比，旋转格仍按格内方向贴边', () => {
  const panel = makeLayer('panel', { x: 0, y: 0, width: 600, height: 300, rotation: 90 })
  const asset = { width: 400, height: 400 }
  const a = placedArtwork(panel, asset, 'start')!
  const b = placedArtwork(panel, asset, 'end')!
  assert.ok(Math.abs(a.x - 150) < 1e-6 && Math.abs(a.y + 150) < 1e-6)
  assert.ok(Math.abs(b.x - 150) < 1e-6 && Math.abs(b.y - 150) < 1e-6)
  assert.equal(a.rotation, 90)
  assert.deepEqual(placedArtwork(panel, asset, 'cover'), {
    x: 0,
    y: 0,
    width: 600,
    height: 300,
    rotation: 90,
  })
  assert.equal(placedArtwork(panel, { width: 2, height: 2000 }, 'center'), undefined)
})
test('Penguin 只接受完整图片事件，不拼接预览、不跳转，也不展示原始报错', () => {
  const data = Buffer.from('final')
  assert.deepEqual(
    bananaResult(
      ': ping\n\n' +
        reply(Buffer.from('preview'), 'inline_data.delta') +
        reply(data) +
        'data: [DONE]\n\n',
    ),
    data,
  )
  assert.throws(() => bananaResult(reply(data, 'inline_data.delta')), /完整/)
  assert.throws(() => bananaResult('data: {"url":"https://example.test/"}'), /完整/)
  assert.throws(
    () => bananaResult('data: {"error":"secret"}'),
    (e) => e instanceof Error && !e.message.includes('secret'),
  )
  assert.throws(() => bananaResult('data: {"content_items":['), /不完整/)
  assert.throws(() => bananaResult(reply(Buffer.alloc(0))), /无效/)
})
test('Banana 密钥仅在本地主进程使用，其他设置保存时保留，清空后不可用', async (t) => {
  const { store } = await setup(t)
  const dir = store.directory
  aiSettingsService.save(dir, { bananaApiKey: ' Bearer banana-key ' })
  aiSettingsService.save(dir, { gptImageModel: 'next' })
  const saved = aiSettingsService.load(dir)
  assert.equal(saved.bananaApiKey, 'banana-key')
  assert.equal(aiSettingsService.getPublicSettings(saved).hasBananaApiKey, true)
  for (const v of [
    aiSettingsService.getLocalSecrets(dir),
    aiSettingsService.getPublicSettings(saved),
    store.state(),
  ]) {
    assert.doesNotMatch(JSON.stringify(v), /banana-key/)
  }
  aiSettingsService.save(dir, { bananaApiKey: '' })
  assert.equal(
    aiSettingsService.getPublicSettings(aiSettingsService.load(dir)).hasBananaApiKey,
    false,
  )
})
test('修稿预览只发局部和指定参考，确认后留下带孔选区和原稿，可单步撤销重做', async (t) => {
  const { store, req, session, asset, act, region, layers, original } = await setup(t)
  const ref = await store.importImage(await png(170, 310), 'character')
  req.referenceId = ref.id
  const before = structuredClone(store.project)
  let calls = 0
  const edit = session(async (url, init) => {
    calls++
    assert.equal(url, 'https://go.penguin.ooo/api/v1/stream')
    assert.equal(init?.redirect, 'error')
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer banana-key')
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, 'gemini-nano-banana-3')
    assert.deepEqual(body.config.image_config, { aspect_ratio: '1:1', resolution: '1K' })
    const items = body.messages[0].content_items
    assert.equal(items.length, 3)
    assert.match(items[0].text, /擦掉日文/)
    const image = await sharp(Buffer.from(items[1].data, 'base64')).metadata()
    assert.equal(image.width, 1024)
    assert.equal(image.height, 1024)
    assert.equal((await sharp(Buffer.from(items[2].data, 'base64')).metadata()).width, 170)
    return sample()
  })
  const data = await edit.preview(req)
  const pixels = await sharp(Buffer.from(data.split(',')[1], 'base64'))
    .raw()
    .toBuffer()
  assert.equal(pixels[0], pixels[1])
  assert.equal(pixels[1], pixels[2])
  assert.deepEqual(store.project, before)
  await assert.rejects(edit.preview({ ...req, jobId: randomUUID() }), /已有修稿/)
  await assert.rejects(edit.apply(randomUUID()), /没有可贴回/)
  const state = await edit.apply(req.jobId)
  assert.equal(state.project.revision, before.revision + 1)
  assert.equal(calls, 1)
  const patch = layers().find((l) => l.id === state.project.selectedId)!
  assert.equal(patch.patchSourceId, original.id)
  assert.deepEqual(patch.imageMask?.holes, region.holes)
  assert.equal(patch.grayscale, true)
  assert.ok(patch.referenceIds.includes(ref.id))
  assert.equal(patch.parentId, original.parentId)
  assert.equal(layers().find((l) => l.id === original.id)!.assetId, asset.id)
  const merged = await sharp(store.assetPath(patch.assetId!))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.equal(merged.info.width, asset.width)
  assert.equal(merged.info.height, asset.height)
  assert.equal(merged.data[0], 255)
  // 两个像素都在上传的方图内，但均位于实际修正区之外。
  assert.equal(merged.data[(800 * 140 + 535) * 3], 255)
  assert.equal(merged.data[(800 * 165 + 635) * 3], 255)
  assert.ok(merged.data[(800 * 210 + 640) * 3] < 205)
  await assert.rejects(edit.apply(req.jobId), /没有可贴回/)
  const saved = join(store.directory, 'review.chiyo')
  store.save(saved)
  assert.equal((await readFile(saved)).includes('banana-key'), false)
  act({ type: 'history.undo' })
  assert.deepEqual(layers(), before.pages[0].layers)
  assert.deepEqual(store.project.assets, before.assets)
  act({ type: 'history.redo' })
  assert.deepEqual(
    layers().find((l) => l.id === patch.id),
    patch,
  )
  validateProject(store.project)
})
for (const provider of ['nai', 'gpt'] as const) {
  test(provider + ' 修稿沿用生图接口，原图和参考图有独立用途', async (t) => {
    const { store, session, req } = await setup(t)
    const ref = await store.importImage(await png(200, 420), 'character')
    const edit = session(async (url, init) => {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + provider + '-key')
      if (provider === 'nai') {
        assert.equal(url, 'https://image.novelai.net/ai/generate-image')
        const { action, parameters } = JSON.parse(String(init?.body))
        assert.equal(action, 'img2img')
        assert.equal(parameters.strength, 0.36)
        assert.equal(parameters.noise, 0)
        assert.deepEqual(parameters.director_reference_strength_values, [0.76])
        assert.equal(
          parameters.director_reference_descriptions[0].caption.base_caption,
          'character_mainoutfit',
        )
        assert.equal(parameters.director_reference_images.length, 1)
      } else {
        assert.equal(url, 'https://example.test/v1/images/edits')
        const body = Buffer.from(init?.body as Uint8Array).toString('latin1')
        assert.equal(body.match(/name="image\[\]"/g)?.length, 2)
        assert.match(body, /local-test/)
      }
      return new Response(Uint8Array.from(await png()), {
        headers: { 'content-type': 'image/png' },
      })
    })
    await edit.preview({ ...req, provider, referenceId: ref.id })
    edit.cancel(req.jobId)
    await assert.rejects(edit.apply(req.jobId), /没有可贴回/)
  })
}
test('原稿或选区变化后旧预览不能提交，放弃不会占用工程', async (t) => {
  const { req, session, store, act, region } = await setup(t)
  const edit = session()
  await edit.preview(req)
  act({ type: 'region.set', id: req.layerId, region: { ...region, holes: [] } })
  const before = structuredClone(store.project)
  await assert.rejects(edit.apply(req.jobId), /选区已变化/)
  assert.deepEqual(store.project, before)
  edit.cancel()
  await edit.preview({ ...req, jobId: randomUUID() })
  store.replace({ project: createProject() })
  await assert.rejects(edit.apply(req.jobId), /没有可贴回/)
  await assert.rejects(edit.preview(req), /切换/)
  assert.equal(store.project.assets.length, 0)
})
test('没有凭据、反选、锁定、超期选区均不发请求，拒绝非方形候选及带密钥错误消息', async (t) => {
  const { session, req, act, region } = await setup(t)
  let calls = 0
  const edit = session(
    async () => {
      calls++
      return sample()
    },
    () => aiSettingsSchema.parse({}),
  )
  await assert.rejects(edit.preview(req), /密钥/)
  act({ type: 'region.set', id: req.layerId, region: { ...region, inverted: true } })
  await assert.rejects(edit.preview(req), /选区已变化/)
  act({ type: 'history.undo' })
  act({ type: 'layer.update', id: req.layerId, patch: { locked: true } })
  await assert.rejects(edit.preview(req), /选区已变化/)
  act({ type: 'history.undo' })
  await assert.rejects(edit.preview({ ...req, referenceId: randomUUID() }), /参考图/)
  assert.equal(calls, 0)
  await assert.rejects(
    session(async () => new Response(reply(await png(300, 400)))).preview(req),
    /方形/,
  )
  await assert.rejects(
    session(async () => {
      throw Error('banana-key data:image/png;base64,AAA=')
    }).preview(req),
    (e) => e instanceof Error && !/banana-key|base64/.test(e.message),
  )
})
test('取消正在执行的修稿后，迟到的结果不能进入新工程', async (t) => {
  const { session, req, store } = await setup(t)
  let begin!: () => void
  let finish!: (reply: Response) => void
  const started = new Promise<void>((resolve) => {
    begin = resolve
  })
  const response = new Promise<Response>((resolve) => {
    finish = resolve
  })
  const edit = session(async () => {
    begin()
    return response
  })
  const pending = edit.preview(req)
  await started
  store.replace({ project: createProject() })
  finish(await sample())
  await assert.rejects(pending, /取消/)
  assert.equal(store.project.assets.length, 0)
})
test('V5 只重试明确的并发占用，拒付、普通限速和超时均不重放', async () => {
  const payload = await naiV5Service.preparePayload({
    recipe: naiV5RecipeSchema.parse({ prompt: 'test' }),
    sources: {
      references: [],
    },
  })
  for (const [status, message] of [
    [402, 'balance'],
    [429, 'try later'],
    [503, 'timeout'],
  ] as const) {
    let calls = 0
    await assert.rejects(
      naiV5Service.requestNaiV5({
        payload,
        token: 'key',
        fetchImpl: async () => {
          calls++
          return new Response(message, { status })
        },
        signal: new AbortController().signal,
      }),
      /HTTP/,
    )
    assert.equal(calls, 1)
  }
  const controller = new AbortController()
  let calls = 0
  const pending = naiV5Service.requestNaiV5({
    payload,
    token: 'key',
    fetchImpl: async () => {
      calls++
      setImmediate(() => controller.abort())
      return new Response('Concurrent generation is locked', { status: 429 })
    },
    signal: controller.signal,
  })
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(calls, 1)
})
test('同一处二次修稿时新稿在上，撤销只移除新稿', async (t) => {
  const { session, req, layers, act } = await setup(t)
  const edit = session()
  for (let i = 0; i < 2; i++) {
    const next = { ...req, jobId: randomUUID() }
    await edit.preview(next)
    const saved = await edit.apply(next.jobId)
    assert.equal(layers().at(-1)?.id, saved.project.selectedId)
  }
  assert.equal(layers().filter((l) => l.imageMask).length, 2)
  act({ type: 'history.undo' })
  assert.equal(layers().filter((l) => l.imageMask).length, 1)
})
test('改变原稿位置、角度和构图时修稿跟随，移动修稿本身则解除跟随', async (t) => {
  const { session, req, act, layers, frame, store } = await setup(t)
  const edit = session()
  await edit.preview(req)
  await edit.apply(req.jobId)
  const id = req.layerId
  const patchId = store.project.selectedId!
  const original = () => layers().find((l) => l.id === id)!
  const patch = () => layers().find((l) => l.id === patchId)!
  act({ type: 'layer.translate', pageId: req.pageId, id, dx: 20, dy: -10 })
  act({
    type: 'layer.transform',
    pageId: req.pageId,
    id,
    box: { x: 240, y: 200, width: 300, height: 700, rotation: 27 },
  })
  act({ type: 'layer.update', id, patch: { sourceCrop: [0.05, 0.1, 0.97, 0.8] } })
  assert.equal(alignedPatches(layers(), original()).length, 1)
  assert.equal(linkedOriginal(layers(), patch())?.id, id)
  assert.equal(patch().rotation, 27)
  assert.equal(patch().x, 240)
  act({ type: 'layer.update', id: patchId, patch: { locked: true } })
  assert.throws(
    () => act({ type: 'layer.translate', pageId: req.pageId, id, dx: 2, dy: 9 }),
    /解锁/,
  )
  act({ type: 'history.undo' })
  const solo = createPasteAction({ copy: captureLayer({ project: store.project, id }) })
  assert.equal(solo.layers.filter((l) => l.patchSourceId === solo.selectedId).length, 1)
  const paste = createPasteAction({ copy: captureLayer({ project: store.project, id: frame.id }) })
  const copy = paste.layers.find((l) => l.imageMask)!
  assert.equal(
    linkedOriginal(paste.layers, copy)?.id,
    paste.layers.find((l) => l.assetId === req.assetId)?.id,
  )
  const project = structuredClone(store.project)
  const variant = duplicateVariant({ project, source: project.pages[0], newPageId: randomUUID() })
  assert.ok(
    linkedOriginal(
      variant.layers,
      variant.layers.find((l) => l.imageMask)!,
    ),
  )
  validateProject(project)
  act({ type: 'layer.translate', pageId: req.pageId, id: patchId, dx: 1, dy: 1 })
  assert.equal(patch().patchSourceId, undefined)
  act({ type: 'history.undo' })
  act({ type: 'layer.remove', id })
  assert.equal(patch().patchSourceId, undefined)
})
