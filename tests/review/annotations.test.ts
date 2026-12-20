import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { unzipSync, strFromU8 } from 'fflate'
import sharp from 'sharp'

import {
  annotationHitPanel,
  aiSettingsSchema,
  pageAnnotationSchema,
  type PageAnnotation,
} from '@/shared/review/annotations'
import {
  actionSchema,
  createProject,
  makeLayer,
  isBlankPage,
  validateProject,
} from '@/shared/model'
import { draftFrame } from '@/shared/script/draft-studio'
import { paperPoint } from '@/shared/lettering/tail-anchor'
import { ProjectStore } from '@/main/module/project'
import { aiSettingsService } from '@/main/module/settings'
import {
  computeAnnotationTransform,
  renderAnnotationMask,
  annotationEditService,
  AnnotationQueue,
} from '@/main/module/generation'
import { allBoardItems, ownerAnnotation, cardImageId } from '@/shared/board/element'
import { outcome } from '@/shared/outcome'

const annotation = (panelId: string | null, patch: Partial<PageAnnotation> = {}) => {
  return pageAnnotationSchema.parse({
    id: randomUUID(),
    index: 1,
    panelId,
    mode: 'local',
    region: { shape: 'circle', center: [0.5, 0.5], radius: 0.32 },
    createdAt: '',
    updatedAt: '',
    ...patch,
  })
}
const workspace = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-annotation-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return new ProjectStore(dir, { root: dir, dataDirectory: dir, mode: 'test', mcpConfig: '' })
}
const solid = (width: number, height: number, background: string) => {
  return sharp({ create: { width, height, channels: 4, background } })
    .png()
    .toBuffer()
}
const command = (store: ProjectStore, input: unknown) => {
  return store.execute({
    input,
    expectedRevision: store.project.revision,
    operationId: randomUUID(),
  })
}
const until = async (ready: () => boolean) => {
  const end = Date.now() + 10000
  while (!ready()) {
    assert.ok(Date.now() < end, '未等到任务状态变化')
    await pause(5)
  }
}

test('旋转多边形按可见层序命中并返回格内坐标', () => {
  const page = createProject().pages[0]
  const back = makeLayer('panel', { x: 0, y: 0, width: 400, height: 400 })
  const front = makeLayer('panel', {
    x: 50,
    y: 100,
    width: 180,
    height: 80,
    rotation: 90,
    shape: 'polygon',
    vertices: [
      [0, 0],
      [1, 0],
      [0, 1],
    ],
  })
  const group = makeLayer('group', { visible: false })
  page.layers = [
    back,
    front,
    group,
    makeLayer('panel', { ...front, id: randomUUID(), folderId: group.id }),
  ]
  const [pageX, pageY] = paperPoint(front, [45, 20])
  const hit = annotationHitPanel({ page, pageX, pageY })
  assert.equal(hit?.panel.id, front.id)
  assert.ok(hit.local.every((n) => Math.abs(n - 0.25) < 1e-12))
  const [outsideX, outsideY] = paperPoint(front, [150, 72])
  assert.equal(annotationHitPanel({ page, pageX: outsideX, pageY: outsideY })?.panel.id, back.id)
  assert.equal(annotationHitPanel({ page, pageX: 500, pageY: 500 }), null)
})

test('批注稀疏更新、跨页采用和历史保留候选；删除格框可重绑', async (t) => {
  const store = await workspace(t)
  const panel = makeLayer('panel')
  const pageId = store.project.activePageId
  const current = () => store.project.pages.find((p) => p.id === pageId)!
  const ref = await store.importImage(await solid(64, 64, 'white'), 'character')
  command(store, { type: 'layer.add', layer: panel })
  const art = makeLayer('stroke', { parentId: panel.id })
  const text = makeLayer('balloon', { parentId: panel.id })
  for (const layer of [art, text]) {
    command(store, { type: 'layer.add', layer })
  }
  const a = annotation(panel.id, { references: [{ assetId: ref.id, role: 'character' }] })
  command(store, { type: 'annotation.add', annotation: a })
  assert.throws(() => command(store, { type: 'annotation.add', annotation: a }), /重复/)
  assert.throws(
    () =>
      command(store, {
        type: 'annotation.update',
        id: a.id,
        patch: { references: [{ assetId: ref.id, viewId: randomUUID(), role: 'style' }] },
      }),
    /取景/,
  )
  for (const patch of [
    { panelId: art.id },
    { adoptedAssetId: randomUUID() },
    { candidateAssetIds: [randomUUID()] },
  ]) {
    assert.throws(() => command(store, { type: 'annotation.update', id: a.id, patch }))
  }
  assert.deepEqual(
    actionSchema.parse({ type: 'annotation.update', id: a.id, patch: { prompt: '换装' } }),
    { type: 'annotation.update', id: a.id, patch: { prompt: '换装' } },
  )
  command(store, { type: 'annotation.update', id: a.id, patch: { prompt: '换装' } })
  const candidate = await store.importImage(await solid(64, 64, 'red'), 'artwork')
  command(store, {
    type: 'annotation.update',
    id: a.id,
    patch: { candidateAssetIds: [candidate.id], status: 'ready' },
  })
  const other = createProject().pages[0]
  command(store, { type: 'page.add', page: other })
  const layerId = randomUUID()
  const adopt = {
    type: 'annotation.adopt',
    pageId,
    annotationId: a.id,
    assetId: candidate.id,
    newLayerId: layerId,
  }
  assert.throws(() => command(store, { ...adopt, assetId: ref.id }), /候选/)
  command(store, adopt)
  const layer = current().layers.find((l) => l.id === layerId)!
  assert.deepEqual(
    [layer.parentId, layer.assetId, layer.name, layer.referenceIds],
    [panel.id, candidate.id, 'GPT 批注修订 #1', [ref.id]],
  )
  assert.deepEqual(
    current().layers.map((l) => l.id),
    [panel.id, art.id, layerId, text.id],
  )
  assert.equal(current().annotations![0].adoptedAssetId, candidate.id)
  command(store, { type: 'history.undo' })
  assert.equal(
    current().layers.some((l) => l.id === layerId),
    false,
  )
  assert.equal(current().annotations![0].status, 'ready')
  assert.ok(store.project.assets.some((v) => v.id === candidate.id))
  command(store, { type: 'history.redo' })
  assert.equal(current().annotations![0].status, 'adopted')
  command(store, { type: 'page.select', id: pageId })
  command(store, { type: 'layer.remove', id: panel.id })
  assert.equal(current().annotations![0].panelId, null)
  assert.equal(isBlankPage({ ...current(), layers: [] }), false)
  command(store, { type: 'annotation.remove', id: a.id })
  assert.deepEqual(current().annotations, [])
})

test('底稿分格再次切分后两份裁框、子图和批注使用各自坐标', async (t) => {
  const store = await workspace(t)
  const asset = await store.importImage(await solid(512, 512, '#aaa'), 'artwork')
  const pageId = store.project.activePageId
  command(store, {
    type: 'draft.confirm',
    assetId: asset.id,
    pageId,
    width: 1024,
    name: '整页',
    confirmedAt: new Date().toISOString(),
  })
  const frame = draftFrame(
    [
      [32, 64],
      [288, 64],
      [288, 192],
      [32, 192],
    ],
    randomUUID(),
  )
  const id = randomUUID()
  command(store, { type: 'draft.cut', pageId, panelId: id, frame })
  for (const [index, x] of [0.25, 0.75].entries()) {
    command(store, {
      type: 'annotation.add',
      annotation: annotation(id, {
        index: index + 1,
        sourceMode: 'draft',
        region: { shape: 'circle', center: [x, 0.5], radius: 0.1 },
      }),
    })
  }
  const next = randomUUID()
  const child = randomUUID()
  command(store, {
    type: 'panel.split',
    id,
    newPanelId: next,
    from: [320, 128],
    to: [320, 384],
    gap: 0,
    childIds: { [frame.imageId]: child },
  })
  const page = store.project.pages[0]
  for (const [i, panelId] of [id, next].entries()) {
    const panel = page.layers.find((l) => l.id === panelId)!
    const f = panel.draftFrame!
    assert.deepEqual(
      [f.left, f.top, f.width, f.height, f.imageId],
      [32 + 128 * i, 64, 128, 128, i ? child : frame.imageId],
    )
    const im = page.layers.find((l) => l.id === f.imageId)!
    assert.equal(im.parentId, panelId)
    assert.deepEqual(im.sourceCrop, [f.left / 512, 64 / 512, (f.left + 128) / 512, 192 / 512])
    assert.deepEqual(
      [im.x, im.y, im.width, im.height],
      [panel.x, panel.y, panel.width, panel.height],
    )
    const a = page.annotations![i]
    assert.equal(a.panelId, panelId)
    assert.deepEqual(a.region.center, [0.5, 0.5])
    const prepared = await annotationEditService.prepareAnnotationEdit({
      project: store.project,
      pageId,
      annotationId: a.id,
      assetPath: (v) => store.assetPath(v),
      renderPanelInk: async () => assert.fail('底稿模式不读取画布'),
      settings: aiSettingsSchema.parse({}),
    })
    assert.equal(prepared.transform.sourceWidth, 128)
  }
})

test('圆、框、多边形与挖空按像素中心交集；保护像素的四通道零差异', async () => {
  const width = 64
  const height = 32
  const sourceData = Buffer.from(
    Array.from({ length: width * height * 4 }, (_, i) => (i * 17) % 251),
  )
  const source = await sharp(sourceData, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
  const t = computeAnnotationTransform({
    sourceWidth: width,
    sourceHeight: height,
    targetWidth: 96,
    targetHeight: 96,
  })
  assert.deepEqual([t.left, t.top, t.innerWidth, t.innerHeight], [0, 24, 96, 48])
  const ret = await solid(48, 48, 'red')
  for (const shape of ['circle', 'rect', 'polygon'] as const) {
    const a = annotation(null, {
      region: {
        shape,
        center: [0.5, 0.5],
        radius: 0.5,
        rect: [0.25, 0.25, 0.5, 0.5],
        points: [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.5, 0.75],
        ],
        holes: [
          [
            [0.43, 0.45],
            [0.57, 0.45],
            [0.57, 0.55],
            [0.43, 0.55],
          ],
        ],
      },
    })
    const mask = await renderAnnotationMask({
      annotation: a,
      width,
      height,
      vertices: [
        [0, 0],
        [1, 0],
        [0, 1],
      ],
    })
    const alpha = await sharp(mask.openaiMaskPng).extractChannel('alpha').raw().toBuffer()
    const result = await sharp(
      await annotationEditService.compositeLocalEdit({
        sourcePanelPng: source,
        returnedPng: ret,
        transform: t,
        compositeAlphaBuffer: mask.compositeAlphaBuffer,
      }),
    )
      .raw()
      .toBuffer()
    let changed = 0
    for (let i = 0; i < width * height; i++) {
      const x = ((i % width) + 0.5) / width
      const y = (Math.floor(i / width) + 0.5) / height
      let isInside = x >= 0.25 && x < 0.75 && y >= 0.25 && y < 0.75
      if (shape === 'circle') {
        isInside = ((x - 0.5) * width) ** 2 + ((y - 0.5) * height) ** 2 <= 16 ** 2
      }
      if (shape === 'polygon') {
        isInside = y >= 0.25 && y < 0.75 && x >= 0.25 + (y - 0.25) / 2 && x < 0.75 - (y - 0.25) / 2
      }
      isInside = isInside && x + y < 1 && !(x >= 0.43 && x < 0.57 && y >= 0.45 && y < 0.55)
      assert.equal(alpha[i], isInside ? 0 : 255)
      assert.equal(mask.compositeAlphaBuffer[i], isInside ? 255 : 0)
      assert.deepEqual(
        result.subarray(i * 4, i * 4 + 4),
        isInside ? Buffer.from([255, 0, 0, 255]) : sourceData.subarray(i * 4, i * 4 + 4),
      )
      if (isInside) {
        changed++
      }
    }
    assert.ok(changed > 0)
  }
  for (const [w, h] of [
    [10000, 200],
    [150, 9000],
    [8000, 8000],
  ]) {
    const t = computeAnnotationTransform({
      sourceWidth: w,
      sourceHeight: h,
      targetWidth: w,
      targetHeight: h,
    })
    assert.ok(
      t.width % 16 === 0 &&
        t.height % 16 === 0 &&
        Math.max(t.width, t.height) <= 3840 &&
        t.width * t.height <= 8294400,
    )
    assert.ok(t.width <= 3 * t.height && t.height <= 3 * t.width)
  }
})

test('编辑包与 API 共用首图、局部取景与补白；两种返图格式可还原', async (t) => {
  const store = await workspace(t)
  const src = await solid(96, 32, '#112233')
  const ref = await store.importImage(src, 'prop')
  const view = {
    id: randomUUID(),
    name: '徽章',
    requirement: '保留三条横线',
    left: 10,
    top: 4,
    width: 17,
    height: 11,
  }
  command(store, { type: 'asset.view.set', id: ref.id, view })
  const panel = makeLayer('panel', { width: 96, height: 32 })
  command(store, { type: 'layer.add', layer: panel })
  const a = annotation(panel.id, {
    region: { shape: 'rect', center: [0.1, 0.1], rect: [0, 0, 0.2, 0.2] },
    references: [{ assetId: ref.id, viewId: view.id, role: 'prop', note: '衣领' }],
    prompt: '修复',
    preserve: '发型',
  })
  command(store, { type: 'annotation.add', annotation: a })
  const settings = aiSettingsSchema.parse({
    apiKey: 'test',
    baseUrl: 'https://unit.invalid/v1/',
    quality: 'medium',
    systemPrompt: '专用规则',
  })
  const pageId = store.project.activePageId
  const p = await annotationEditService.prepareAnnotationEdit({
    project: store.project,
    pageId,
    annotationId: a.id,
    assetPath: (v) => store.assetPath(v),
    renderPanelInk: async () => src,
    settings,
  })
  for (const [i, width, height] of [
    [0, 1536, 1024],
    [1, 17, 11],
  ]) {
    const meta = await sharp(p.pictures[i].data).metadata()
    assert.deepEqual([meta.width, meta.height], [width, height])
  }
  const m = await sharp(p.openaiMaskPng).raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([m.info.width, m.info.height, m.info.channels], [1536, 1024, 4])
  assert.equal(m.data[3], 255)
  assert.equal(m.data[((p.transform.top + 1) * 1536 + 1) * 4 + 3], 0)
  for (const word of [
    '专用规则',
    '左上',
    '图 2',
    'prop',
    '徽章',
    '保留三条横线',
    '衣领',
    '修复',
    '发型',
  ]) {
    assert.ok(p.prompt.includes(word))
  }
  const restored = await sharp(
    await annotationEditService.restoreAnnotationEdit(p.pictures[0].data, p.transform),
  )
    .raw()
    .toBuffer()
  assert.equal(restored[0], 17)
  assert.equal(restored.at(-1), 51)
  for (const mode of ['local', 'whole-panel'] as const) {
    const send: typeof fetch = async (url, init) => {
      if (url === 'https://unit.invalid/download') {
        assert.equal(init?.headers, undefined)
        return new Response(Uint8Array.from(src))
      }
      assert.equal(url, 'https://unit.invalid/v1/images/edits')
      const form = init?.body as FormData
      assert.equal(form.get('model'), 'gpt-image-1.5')
      assert.equal(form.get('quality'), 'medium')
      assert.equal(form.get('size'), '1536x1024')
      assert.equal(form.has('mask'), mode === 'local')
      assert.equal(form.getAll('image[]').length, 2)
      return Response.json({
        data: [
          mode === 'local'
            ? { b64_json: src.toString('base64') }
            : { url: 'https://unit.invalid/download' },
        ],
      })
    }
    assert.deepEqual(
      await annotationEditService.callOpenAIAnnotationEdit({
        settings,
        prepared: { ...p, annotation: { ...a, mode } },
        fetchImpl: send,
      }),
      src,
    )
  }
  const pack = join(store.directory, 'pack.zip')
  const result = join(store.directory, 'reply.png')
  await writeFile(result, await solid(48, 16, 'red'))
  const q = new AnnotationQueue(store, {
    renderPanelInk: async () => src,
    settings: () => settings,
    chooseExportPath: async () => pack,
    chooseResultPath: async () => result,
  })
  assert.equal(await q.exportPack(pageId, a.id), pack)
  const files = unzipSync(await readFile(pack))
  assert.deepEqual(Object.keys(files).sort(), [
    '01-panel.png',
    '02-prop.png',
    'mask.png',
    'prompt.txt',
    'source-panel.png',
    'task.json',
  ])
  assert.equal(JSON.parse(strFromU8(files['task.json'])).annotation.id, a.id)
  command(store, {
    type: 'annotation.update',
    id: a.id,
    patch: { region: { shape: 'rect', center: [0.9, 0.9], rect: [0.8, 0.8, 0.2, 0.2] } },
  })
  await q.importResult(pageId, a.id)
  const candidate = store.project.pages[0].annotations![0].candidateAssetIds[0]
  const rgb = await sharp(store.assetPath(candidate)).removeAlpha().raw().toBuffer()
  assert.deepEqual([...rgb.subarray(0, 3)], [255, 0, 0])
  assert.deepEqual([...rgb.subarray(-3)], [17, 34, 51])
})

test('设置持久化且环境密钥不进入配置、工程或公开设置', async (t) => {
  const store = await workspace(t)
  const prior = process.env.OPENAI_API_KEY
  t.after(() => {
    if (prior === undefined) {
      delete process.env.OPENAI_API_KEY
    } else {
      process.env.OPENAI_API_KEY = prior
    }
  })
  process.env.OPENAI_API_KEY = 'env-test-secret'
  const settings = aiSettingsService.save(store.directory, { concurrency: 3, quality: 'low' })
  assert.equal(settings.apiKey, 'env-test-secret')
  assert.equal(aiSettingsService.getPublicSettings(settings).hasApiKey, true)
  assert.ok(!JSON.stringify(aiSettingsService.getPublicSettings(settings)).includes('secret'))
  assert.equal(
    JSON.parse(await readFile(join(store.directory, 'ai-settings.json'), 'utf8')).apiKey,
    '',
  )
  aiSettingsService.save(store.directory, { apiKey: 'saved-test-secret' })
  assert.equal(aiSettingsService.load(store.directory).quality, 'low')
  assert.equal(aiSettingsService.load(store.directory).apiKey, 'saved-test-secret')
  assert.throws(() => aiSettingsService.save(store.directory, { concurrency: 4 }))
  const path = join(store.directory, 'saved.chiyo')
  store.save(path)
  assert.ok(!strFromU8(unzipSync(await readFile(path))['project.json']).includes('secret'))
})

test('跨格并发、同格串行；切页、撤销和单条失败不阻塞付费结果写回', async (t) => {
  const store = await workspace(t)
  const panels = [makeLayer('panel'), makeLayer('panel', { x: 550 })]
  const pageId = store.project.activePageId
  for (const layer of panels) {
    command(store, { type: 'layer.add', layer })
  }
  const list = [0, 0, 1, 1].map((n, i) =>
    annotation(panels[n].id, { index: i + 1, prompt: 'task-' + i }),
  )
  for (const a of list) {
    command(store, { type: 'annotation.add', annotation: a })
  }
  const src = await solid(32, 32, 'white')
  const releases = new Map<number, () => void>()
  const started: number[] = []
  const renderIds: string[] = []
  const queue = new AnnotationQueue(store, {
    settings: () => aiSettingsSchema.parse({ apiKey: 'fixture', concurrency: 2 }),
    renderPanelInk: async (page, panel) => {
      assert.equal(page, pageId)
      renderIds.push(panel)
      if (renderIds.filter((id) => id === panels[1].id).length === 2 && panel === panels[1].id) {
        throw new Error('渲染失败')
      }
      return src
    },
    fetchImpl: async (_url, init) => {
      const form = init!.body as FormData
      const n = Number(String(form.get('prompt')).match(/task-(\d)/)![1])
      started.push(n)
      await new Promise<void>((resolve) => releases.set(n, resolve))
      return n === 0
        ? new Response(null, { status: 503 })
        : Response.json({ data: [{ b64_json: src.toString('base64') }] })
    },
  })
  const other = createProject().pages[0]
  command(store, { type: 'page.add', page: other })
  const queued = queue.enqueue(
    pageId,
    list.map((a) => a.id),
  )
  assert.ok(queued.project.pages[0].annotations!.every((a) => a.status === 'queued'))
  await until(() => started.length === 2)
  assert.deepEqual([...started].sort(), [0, 2])
  assert.equal(store.isBusy, false)
  command(store, { type: 'project.rename', name: '任务期间编辑' })
  releases.get(2)!()
  const annotations = () => store.project.pages[0].annotations!
  await until(() => annotations()[3].status === 'failed')
  assert.equal(annotations()[2].status, 'ready')
  assert.deepEqual([...started].sort(), [0, 2])
  releases.get(0)!()
  await until(() => started.includes(1))
  assert.equal(annotations()[0].status, 'failed')
  releases.get(1)!()
  await until(() => annotations()[1].status === 'ready')
  assert.deepEqual(
    annotations().map((a) => a.status),
    ['failed', 'ready', 'ready', 'failed'],
  )
  const reviewed = annotations()[2]
  assert.ok(reviewed.sourceSnapshotAssetId)
  assert.deepEqual(await readFile(store.assetPath(reviewed.sourceSnapshotAssetId)), src)
  const candidate = store.project.assets.find(
    (asset) => asset.id === reviewed.candidateAssetIds[0],
  )!
  assert.equal(candidate.annotationResult?.sourceSnapshotAssetId, reviewed.sourceSnapshotAssetId)
  assert.equal(store.project.activePageId, other.id)
  const ids = annotations().flatMap((a) => a.candidateAssetIds)
  assert.equal(ids.length, 2)
  command(store, { type: 'history.undo' })
  assert.notEqual(store.project.name, '任务期间编辑')
  assert.deepEqual(
    annotations().flatMap((a) => a.candidateAssetIds),
    ids,
  )
  for (const id of ids) {
    assert.ok(store.project.assets.some((a) => a.id === id))
  }
  validateProject(store.project)
  command(store, { type: 'history.redo' })
  assert.equal(store.project.name, '任务期间编辑')
  command(store, {
    type: 'annotation.adopt',
    pageId,
    annotationId: reviewed.id,
    assetId: candidate.id,
    newLayerId: randomUUID(),
  })
  assert.equal(store.project.activePageId, other.id)
  assert.equal(annotations()[2].adoptedAssetId, candidate.id)
  assert.deepEqual(await readFile(store.assetPath(annotations()[2].sourceSnapshotAssetId!)), src)
})

test('同一批注的两轮修订各自绑定原图，工程归档后仍可跨页采用早期版本', async (t) => {
  const store = await workspace(t)
  const pageId = store.project.activePageId
  const panel = makeLayer('panel')
  command(store, { type: 'layer.add', layer: panel })
  const a = annotation(panel.id, { mode: 'whole-panel', prompt: '调整画稿' })
  command(store, { type: 'annotation.add', annotation: a })
  const other = createProject().pages[0]
  command(store, { type: 'page.add', page: other })
  const sources = await Promise.all([solid(32, 32, 'white'), solid(32, 32, 'black')])
  let round = 0
  const queue = new AnnotationQueue(store, {
    settings: () => aiSettingsSchema.parse({ apiKey: 'fixture' }),
    renderPanelInk: async (id) => {
      assert.equal(id, pageId)
      return sources[round]
    },
    fetchImpl: async () =>
      Response.json({ data: [{ b64_json: sources[round].toString('base64') }] }),
  })
  for (round = 0; round < 2; round++) {
    queue.enqueue(pageId, [a.id])
    await until(() => store.project.pages[0].annotations![0].status === 'ready')
  }
  const file = join(store.directory, 'review.chiyo')
  store.save(file)
  store.open(file)
  const note = store.project.pages[0].annotations![0]
  assert.equal(note.candidateAssetIds.length, 2)
  for (const [index, id] of note.candidateAssetIds.entries()) {
    const snapshot = store.project.assets.find((asset) => asset.id === id)?.annotationResult
      ?.sourceSnapshotAssetId
    assert.ok(snapshot)
    assert.deepEqual(await readFile(store.assetPath(snapshot)), sources[index])
    if (index === 1) {
      assert.equal(note.sourceSnapshotAssetId, snapshot)
    }
  }
  command(store, {
    type: 'annotation.adopt',
    pageId,
    annotationId: a.id,
    assetId: note.candidateAssetIds[0],
    newLayerId: randomUUID(),
  })
  assert.equal(store.project.activePageId, other.id)
  assert.equal(store.project.pages[0].annotations![0].adoptedAssetId, note.candidateAssetIds[0])
})

test('取消排队和运行中的任务，中止信号送达；迟到的返图不写入其他工程', async (t) => {
  const store = await workspace(t)
  const panel = makeLayer('panel')
  command(store, { type: 'layer.add', layer: panel })
  const annotations = [annotation(panel.id), annotation(panel.id)]
  for (const a of annotations) {
    command(store, { type: 'annotation.add', annotation: a })
  }
  const src = await solid(32, 32, 'red')
  const signals: AbortSignal[] = []
  const replies: Array<() => void> = []
  const queue = new AnnotationQueue(store, {
    settings: () => aiSettingsSchema.parse({ apiKey: 'fixture' }),
    renderPanelInk: async () => src,
    fetchImpl: async (_url, init) => {
      signals.push(init!.signal!)
      await new Promise<void>((resolve) => replies.push(resolve))
      return Response.json({ data: [{ b64_json: src.toString('base64') }] })
    },
  })
  const pageId = store.project.activePageId
  queue.enqueue(
    pageId,
    annotations.map((a) => a.id),
  )
  await until(() => signals.length === 1)
  queue.cancel(annotations[1].id, randomUUID())
  assert.equal(store.project.pages[0].annotations![1].status, 'queued')
  queue.cancel(annotations[1].id, pageId)
  assert.equal(store.project.pages[0].annotations![1].status, 'draft')
  assert.equal(signals[0].aborted, false)
  queue.cancel()
  assert.equal(signals[0].aborted, true)
  replies[0]()
  queue.enqueue(pageId, [annotations[0].id])
  await until(() => signals.length === 2)
  // 重开同一工程时各项标识不变，但会话必须更新。
  const replacement = structuredClone(store.project)
  store.replace({ project: replacement })
  assert.equal(signals[1].aborted, true)
  replies[1]()
  await pause(25)
  assert.equal(store.project.pages[0].annotations![0].status, 'failed')
  assert.equal(store.project.assets.length, 1)
  assert.equal(store.project.assets[0].provenance, '批注工作快照')
  assert.ok(!store.project.assets.some((asset) => asset.annotationResult))
  assert.equal(signals.length, 2)
})

test('重启恢复仅发送真实入队的排队任务；删除运行中批注后静默丢弃候选', async (t) => {
  const original = await workspace(t)
  const panel = makeLayer('panel')
  command(original, { type: 'layer.add', layer: panel })
  const interrupted = annotation(panel.id)
  const queued = annotation(panel.id)
  const forged = annotation(panel.id, { latestJobId: randomUUID(), status: 'queued' })
  for (const a of [interrupted, queued, forged]) {
    command(original, { type: 'annotation.add', annotation: a })
  }
  // 普通编辑动作不能伪造 queued 任务
  assert.equal(original.project.pages[0].annotations![2].status, 'draft')
  assert.throws(
    () =>
      command(original, {
        type: 'annotation.update',
        id: forged.id,
        patch: { status: 'queued' },
      }),
    /任务队列/,
  )
  const queuedJobId = randomUUID()
  original.updateCurrent({
    mutate: (project) => {
      const list = project.pages[0].annotations!
      list[0].status = 'running'
      list[0].latestJobId = randomUUID()
      list[1].status = 'queued'
      list[1].latestJobId = queuedJobId
      return true
    },
    isHistoryEnabled: false,
    enqueuedIds: [queuedJobId],
  })
  const store = new ProjectStore(original.directory, original.runtime)
  const src = await solid(32, 32, 'red')
  let resolveRequest: (() => void) | undefined
  const queue = new AnnotationQueue(store, {
    settings: () => aiSettingsSchema.parse({ apiKey: 'fixture' }),
    renderPanelInk: async () => src,
    fetchImpl: async () => {
      await new Promise<void>((resolve) => (resolveRequest = resolve))
      return Response.json({ data: [{ b64_json: src.toString('base64') }] })
    },
  })
  queue.recover()
  assert.equal(store.project.pages[0].annotations![0].status, 'failed')
  await until(() => !!resolveRequest)
  command(store, { type: 'annotation.remove', id: queued.id })
  resolveRequest!()
  await until(() => queue.jobs.get(queuedJobId)?.status !== 'running')
  assert.equal(store.project.assets.length, 1)
  assert.equal(store.project.assets[0].provenance, '批注工作快照')
  assert.ok(!store.project.assets.some((asset) => asset.annotationResult))
  command(store, { type: 'history.undo' })
  assert.equal(store.project.pages[0].annotations![1].status, 'draft')
})

test('一键锚定整页底稿是单步撤销；有批注的空画布保留并新增页', async (t) => {
  const store = await workspace(t)
  const path = join(store.directory, '原稿.png')
  await writeFile(path, await solid(512, 256, '#abc'))
  const emptyPage = store.project.activePageId
  await store.importDraftPage(path)
  const first = store.project.pages[0]
  assert.equal(first.id, emptyPage)
  assert.equal(first.approvedDraft?.assetId, first.layers[0].assetId)
  assert.equal(first.layers[0].locked, true)
  command(store, { type: 'history.undo' })
  assert.equal(store.project.assets.length, 0)
  assert.equal(isBlankPage(store.project.pages[0]), true)
  const note = annotation(null)
  command(store, { type: 'annotation.add', annotation: note })
  await store.importDraftPage(path)
  const [old, draft] = store.project.pages
  assert.equal(old.annotations![0].id, note.id)
  assert.equal(draft.annotations, undefined)
  assert.equal(draft.id, store.project.activePageId)
  const panel = makeLayer('panel', { x: 24, y: 40, width: 64, height: 32, rotation: 90 })
  command(store, { type: 'layer.add', layer: panel })
  const a = annotation(panel.id, { mode: 'whole-panel', sourceMode: 'draft' })
  command(store, { type: 'annotation.add', annotation: a })
  const prepared = await annotationEditService.prepareAnnotationEdit({
    project: store.project,
    pageId: draft.id,
    annotationId: a.id,
    assetPath: (id) => store.assetPath(id),
    renderPanelInk: async () => assert.fail('使用已锚定底稿'),
    settings: aiSettingsSchema.parse({}),
  })
  assert.deepEqual([prepared.transform.sourceWidth, prepared.transform.sourceHeight], [64, 32])
  assert.deepEqual(
    [...(await sharp(prepared.sourcePanelPng).removeAlpha().raw().toBuffer()).subarray(0, 3)],
    [170, 187, 204],
  )
})

test('整格返图先按已发送画布对齐，再去除真正的补白', async () => {
  const t = computeAnnotationTransform({
    sourceWidth: 40,
    sourceHeight: 20,
    targetWidth: 80,
    targetHeight: 80,
  })
  const red = await solid(40, 20, 'red')
  const blue = await solid(20, 20, 'blue')
  const small = await sharp(await solid(40, 40, 'lime'))
    .composite([
      { input: red, left: 0, top: 10 },
      { input: blue, left: 20, top: 10 },
    ])
    .png()
    .toBuffer()
  const result = await sharp(await annotationEditService.restoreAnnotationEdit(small, t))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([result.info.width, result.info.height], [40, 20])
  for (const row of [2, 10, 17]) {
    assert.deepEqual([...result.data.subarray((row * 40 + 8) * 3, (row * 40 + 9) * 3)], [255, 0, 0])
    assert.deepEqual(
      [...result.data.subarray((row * 40 + 32) * 3, (row * 40 + 33) * 3)],
      [0, 0, 255],
    )
  }
})

test('更换 API 域名清空旧密钥并拒绝第三方明文 HTTP；换格自动清空旧候选与支持清空保留要求', async (t) => {
  const store = await workspace(t)
  aiSettingsService.save(store.directory, {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-official-secret',
  })
  assert.equal(aiSettingsService.load(store.directory).apiKey, 'sk-official-secret')
  assert.throws(
    () => aiSettingsService.save(store.directory, { baseUrl: 'http://evil.example.com/v1' }),
    /HTTPS/,
  )
  const switched = aiSettingsService.save(store.directory, {
    baseUrl: 'https://relay.example.com/v1',
  })
  assert.equal(switched.apiKey, '')
  assert.equal(aiSettingsService.getPublicSettings(switched).hasApiKey, false)

  const panelA = makeLayer('panel', { name: 'A 格' })
  const panelB = makeLayer('panel', { name: 'B 格', x: 500 })
  command(store, { type: 'layer.add', layer: panelA })
  command(store, { type: 'layer.add', layer: panelB })
  const asset = await store.importImage(await solid(32, 32, 'blue'), 'artwork')
  const note = annotation(panelA.id, {
    preserve: '保留原发丝',
    candidateAssetIds: [asset.id],
    status: 'ready',
  })
  command(store, { type: 'annotation.add', annotation: note })
  command(store, { type: 'annotation.update', id: note.id, patch: { preserve: '' } })
  assert.equal(store.project.pages[0].annotations![0].preserve, undefined)
  command(store, { type: 'annotation.update', id: note.id, patch: { panelId: panelB.id } })
  assert.deepEqual(store.project.pages[0].annotations![0].candidateAssetIds, [])
  assert.equal(store.project.pages[0].annotations![0].status, 'draft')
})

test('待提交卡片批注可改、可删、可撤销，不能改底图或覆盖已入队的结果', async (t) => {
  const store = await workspace(t)
  const source = await store.importImage(await solid(96, 80, '#123'), 'artwork')
  const cardId = randomUUID()
  command(store, {
    type: 'board.item.add',
    item: { kind: 'image', id: cardId, x: 0, y: 0, width: 240, height: 200, assetId: source.id },
  })
  const a = annotation(null, { cardSource: { assetId: source.id }, prompt: '一稿' })
  command(store, { type: 'board.annotation.add', cardId, annotation: a })
  const current = () => ownerAnnotation(store.project, cardId, a.id)
  const edit = {
    type: 'board.annotation.edit-draft',
    cardId,
    annotationId: a.id,
    patch: { prompt: '二稿', mode: 'local', region: a.region, references: [] },
  }
  const remove = { type: 'board.annotation.remove-draft', cardId, annotationId: a.id }
  assert.throws(() =>
    command(store, { ...edit, patch: { ...edit.patch, cardSource: { assetId: randomUUID() } } }),
  )
  command(store, edit)
  assert.equal(current()?.prompt, '二稿')
  assert.equal(current()?.cardSource?.assetId, source.id)
  assert.equal(current()?.status, 'draft')
  command(store, remove)
  assert.equal(current(), undefined)
  command(store, { type: 'history.undo' })
  assert.equal(current()?.prompt, '二稿')
  command(store, { type: 'history.undo' })
  assert.equal(current()?.prompt, '一稿')
  for (const status of ['queued', 'running', 'ready', 'adopted'] as const) {
    current()!.status = status
    assert.throws(() => command(store, edit), /尚未提交/)
    assert.throws(() => command(store, remove), /尚未提交/)
    assert.equal(current()?.prompt, '一稿')
  }
})

for (const kind of ['image', 'image-view', 'nai-v5', 'gpt-image'] as const) {
  test(kind + ' 卡片队列锁定提交快照，按原图回贴并单步采用', async (t) => {
    const store = await workspace(t)
    const width = 96
    const height = 80
    const bytes = Buffer.alloc(width * height * 4)
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = (i * 13 + Math.floor(i / 7)) % 256
    }
    const source = await store.importImage(
      await sharp(bytes, { raw: { width, height, channels: 4 } })
        .png()
        .toBuffer(),
      'artwork',
    )
    const other = await store.importImage(await solid(width, height, '#456'), 'artwork')
    const view = { id: randomUUID(), name: '手部', left: 12, top: 17, width: 40, height: 36 }
    const isCropped = kind === 'image-view'
    const isGeneration = kind === 'nai-v5' || kind === 'gpt-image'
    if (isCropped) {
      command(store, { type: 'asset.view.set', id: source.id, view })
    }
    const cardId = randomUUID()
    const card = () => allBoardItems(store.project).find((c) => c.id === cardId)!
    command(store, {
      type: 'board.item.add',
      item: {
        kind: isCropped ? 'image' : kind,
        id: cardId,
        x: 0,
        y: 0,
        width: 240,
        height: 200,
        ...(isGeneration
          ? { recipe: {}, runAssetIds: [source.id, other.id], displayedAssetId: source.id }
          : { assetId: source.id, viewId: isCropped ? view.id : undefined }),
      },
    })
    const region = {
      shape: 'rect' as const,
      rect: [0.25, 0.25, 0.5, 0.5] as [number, number, number, number],
      center: [0.5, 0.5] as [number, number],
    }
    const a = annotation(null, {
      cardSource: { assetId: source.id, view: isCropped ? view : undefined },
      region,
      prompt: '修改线条',
    })
    command(store, { type: 'board.annotation.add', cardId, annotation: a })
    const edited = await solid(
      isCropped ? view.width : width,
      isCropped ? view.height : height,
      '#123456',
    )
    let requests = 0
    const queue = new AnnotationQueue(store, {
      settings: () => aiSettingsSchema.parse({ apiKey: 'test' }),
      renderPanelInk: async () => {
        throw Error('卡片不应采样页面')
      },
      fetchImpl: async () => {
        requests++
        return Response.json({ data: [{ b64_json: edited.toString('base64') }] })
      },
    })
    queue.enqueue(cardId, [a.id, a.id])
    if (isGeneration) {
      command(store, {
        type: 'board.item.update',
        id: cardId,
        patch: { displayedAssetId: other.id },
      })
    }
    const current = () => ownerAnnotation(store.project, cardId, a.id)!
    await until(() => current().status === 'ready' || current().status === 'failed')
    assert.equal(current().status, 'ready', current().errorMessage ?? '')
    assert.equal(requests, 1)
    assert.equal(current().sourceSnapshotAssetId, source.id)
    const candidate = current().candidateAssetIds[0]
    const pixels = await sharp(store.assetPath(candidate)).ensureAlpha().raw().toBuffer()
    const rect = isCropped ? view : { left: 0, top: 0, width, height }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const xx = (x + 0.5 - rect.left) / rect.width
        const yy = (y + 0.5 - rect.top) / rect.height
        const i = 4 * (y * width + x)
        if (xx >= 0.25 && xx < 0.75 && yy >= 0.25 && yy < 0.75) {
          assert.deepEqual([...pixels.subarray(i, i + 4)], [18, 52, 86, 255])
        } else {
          assert.ok(
            bytes.subarray(i, i + 4).equals(pixels.subarray(i, i + 4)),
            `外部像素 ${x},${y}`,
          )
        }
      }
    }
    const adopt = {
      type: 'board.annotation.adopt',
      cardId,
      annotationId: a.id,
      assetId: candidate,
      switchDisplay: !isGeneration,
    }
    command(store, adopt)
    const after = card()
    if (after.kind === 'image') {
      assert.equal(after.assetId, candidate)
      assert.equal(after.viewId, isCropped ? view.id : undefined)
    } else if ('runAssetIds' in after) {
      assert.equal(after.runAssetIds.at(-1), candidate)
      assert.equal(after.displayedAssetId, other.id)
    }
    assert.equal(current().status, 'adopted')
    command(store, { type: 'history.undo' })
    assert.equal(current().status, 'ready')
    assert.equal(cardImageId(card()), isGeneration ? other.id : source.id)
    command(store, { ...adopt, switchDisplay: true })
    assert.equal(cardImageId(card()), candidate)
    assert.ok(
      (await sharp(store.assetPath(source.id)).ensureAlpha().raw().toBuffer()).equals(bytes),
    )
  })
}

test('统一删除优先批注，取消失败保留选区，成功取消后删除，可单步撤销图层和批注', async (t) => {
  const { editorSelection, editorSession, selectedAnnotationId, error, annotationService } =
    await import('@/renderer/src/service/editor')
  const { nextTick } = await import('vue')
  const store = await workspace(t)
  const layer = makeLayer('panel')
  command(store, { type: 'layer.add', layer })
  const a = annotation(layer.id)
  command(store, { type: 'annotation.add', annotation: a })
  store.project.pages[0].annotations![0].status = 'running'
  let failure: unknown = outcome.failure('ACTION_REJECTED', '取消失败')
  const calls: string[] = []
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      chiyo: {
        annotationCancel: async (id: string, pageId: string) => {
          assert.equal(id, a.id)
          assert.equal(pageId, store.project.activePageId)
          calls.push('cancel')
          if (failure) {
            throw failure
          }
          store.project.pages[0].annotations![0].status = 'draft'
          return store.state()
        },
        execute: async ({ action }: { action: { type: string } }) => {
          calls.push(action.type)
          return command(store, action)
        },
      },
    },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
    editorSession.clear()
  })
  editorSession.receive(store.state())
  await nextTick()
  editorSelection.setAnnotation(a.id)
  await annotationService.deleteSelection()
  assert.equal(error.value, '取消失败')
  assert.equal(selectedAnnotationId.value, a.id)
  failure = new Error('file C:/private/path.json')
  await annotationService.deleteSelection()
  assert.equal(error.value, '未能完成当前操作，请核对工程。')
  assert.equal(selectedAnnotationId.value, a.id)
  assert.equal(store.project.pages[0].annotations?.[0].status, 'running')
  failure = undefined
  await annotationService.deleteSelection()
  assert.deepEqual(calls, ['cancel', 'cancel', 'cancel', 'annotation.remove'])
  assert.equal(selectedAnnotationId.value, undefined)
  assert.equal(store.project.pages[0].layers.length, 1)
  editorSession.receive(command(store, { type: 'history.undo' }))
  assert.equal(store.project.pages[0].annotations![0].id, a.id)
  await annotationService.deleteSelection()
  assert.equal(store.project.pages[0].layers.length, 0)
  editorSession.receive(command(store, { type: 'history.undo' }))
  assert.equal(store.project.pages[0].layers[0].id, layer.id)
  editorSession.receive(
    command(store, { type: 'layer.update', id: layer.id, patch: { locked: true } }),
  )
  await annotationService.deleteSelection()
  assert.equal(store.project.selectedId, layer.id)
})
