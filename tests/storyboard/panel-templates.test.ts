import sharp from 'sharp'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startTransform, transformAction, transformedLayers } from '@/shared/layer/free-transform'
import {
  layerPaperPoint,
  resizeLayerFromVisibleHandle,
  panelVertices,
  validPanel,
} from '@/shared/panel/panel-geometry'
import {
  buildTemplatePanels,
  capturePanelTemplate,
  savedPanelTemplateSchema,
  templateIds,
} from '@/shared/panel/panel-templates'
import { applyTemplate } from '@/shared/panel/panel-actions'
import { storyboardTechniques } from '@/shared/library/storyboard-techniques'
import { buildTechniqueLayers } from '@/shared/storyboard'
import { makeLayer, createProject } from '@/shared/model'
import { pageAnnotationSchema } from '@/shared/review/annotations'
import { letteringParts } from '@/shared/lettering/dialogue'
import { balloonPath, defaultTail } from '@/shared/lettering/balloon-geometry'
import { adjustGutter, sharedGutters } from '@/shared/panel/shared-gutter'
import { ProjectStore } from '@/main/module/project'

test('八套模板适配纸张、边距和从右到左的格序', () => {
  for (const size of [
    [1200, 1800, 60],
    [1024, 512, 0],
    [256, 348, 30],
  ]) {
    const [width, height, margin] = size
    for (const [i, id] of templateIds.entries()) {
      const frames = buildTemplatePanels({ width, height, margin }, id)
      assert.equal(frames.length, [4, 4, 4, 4, 3, 5, 3, 2][i])
      for (const [index, f] of frames.entries()) {
        assert.equal(f.readingOrder, index + 1)
        assert.ok(
          f.x >= margin &&
            f.y >= margin &&
            f.x + f.width <= width - margin + 1e-8 &&
            f.y + f.height <= height - margin + 1e-8,
        )
        assert.ok(validPanel(panelVertices(makeLayer('panel', f))))
      }
      if (id === 'four-grid') {
        assert.ok(frames[0].x > frames[1].x)
      }
      if (id === 'diagonal-clash') {
        assert.ok(frames[1].vertices && frames[2].vertices)
      }
    }
  }
})

test('先读的小插格在自定模板预览、新页和叠加中保留上层位置；旧模板继续按已存顺序显示', () => {
  const page = createProject().pages[0]
  const technique = storyboardTechniques.find((entry) => entry.id === 'inset-detail')!
  const [main, inset] = buildTechniqueLayers({
    page,
    technique,
    direction: 'rtl',
    beats: technique.beats,
  })
  Object.assign(main, { readingOrder: 2, fill: '#ffffff' })
  Object.assign(inset, { readingOrder: 1, fill: '#383838' })
  const folder = makeLayer('group')
  main.folderId = folder.id
  page.layers.push(folder, main, inset)
  const template = savedPanelTemplateSchema.parse(
    JSON.parse(JSON.stringify(capturePanelTemplate(page, '反应插格'))),
  )
  assert.deepEqual(
    template.frames.map((f) => f.readingOrder),
    [1, 2],
  )
  assert.deepEqual(template.stackOrder, [1, 0])
  assert.deepEqual(
    buildTemplatePanels(page, template).map((f) => f.fill),
    ['#ffffff', '#383838'],
  )
  assert.ok(!savedPanelTemplateSchema.safeParse({ ...template, stackOrder: [1, 1] }).success)

  const target = createProject().pages[0]
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  const selected = applyTemplate(target, {
    type: 'panel.apply-template',
    pageId: target.id,
    templateId: template,
    newPanelIds: ids,
  })
  assert.equal(selected, ids[0])
  assert.deepEqual(
    target.layers.map((p) => [p.id, p.fill, p.readingOrder]),
    [
      [ids[1], '#ffffff', 2],
      [ids[0], '#383838', 1],
    ],
  )
  const existing = structuredClone(target.layers)
  applyTemplate(target, {
    type: 'panel.apply-template',
    mode: 'overlay',
    pageId: target.id,
    templateId: template,
  })
  assert.deepEqual(target.layers.slice(0, 2), existing)
  assert.deepEqual(
    target.layers.slice(2).map((p) => [p.readingOrder, p.fill]),
    [
      [2, 'none'],
      [1, 'none'],
    ],
  )

  const legacy = savedPanelTemplateSchema.parse({
    id: template.id,
    name: template.name,
    frames: template.frames,
  })
  const empty = createProject().pages[0]
  applyTemplate(empty, { type: 'panel.apply-template', pageId: empty.id, templateId: legacy })
  assert.deepEqual(
    empty.layers.map((p) => p.readingOrder),
    [1, 2],
  )
})

test('重映射按读序匹配原稿并按模板层序安排格框和格内画稿', () => {
  const source = createProject().pages[0]
  const main = makeLayer('panel', { readingOrder: 2, width: 1000, height: 1300 })
  const inset = makeLayer('panel', { readingOrder: 1, width: 220, height: 310, x: 310, y: 140 })
  source.layers.push(main, inset)
  const template = capturePanelTemplate(source, '读序不同的两格')
  const target = createProject().pages[0]
  const first = makeLayer('panel', { readingOrder: 1, name: '先读的小格' })
  const second = makeLayer('panel', { readingOrder: 2, name: '后读的大格' })
  const firstArt = makeLayer('image', { parentId: first.id })
  const secondArt = makeLayer('image', { parentId: second.id })
  const caption = makeLayer('text', { text: '独立旁白' })
  target.layers.push(first, firstArt, caption, second, secondArt)
  const selection = applyTemplate(target, {
    type: 'panel.apply-template',
    pageId: target.id,
    templateId: template,
    mode: 'remap',
  })
  assert.equal(selection, first.id)
  assert.ok(Math.abs(first.width - inset.width) < 1e-8)
  assert.ok(Math.abs(second.width - main.width) < 1e-8)
  assert.equal(firstArt.parentId, first.id)
  assert.equal(secondArt.parentId, second.id)
  assert.deepEqual(
    target.layers.map((p) => p.id),
    [second.id, secondArt.id, caption.id, first.id, firstArt.id],
  )
})

test('公共沟槽保持间距与外沿，跨行联动并拒绝无效或锁定格', () => {
  const layers = buildTemplatePanels(createProject().pages[0], 'vertical-span').map((f) =>
    makeLayer('panel', f),
  )
  const g = sharedGutters(layers).find((g) => g.axis === 'x')!
  const initial = structuredClone(layers)
  const next = adjustGutter({ layers, before: g.before, after: g.after, axis: 'x', delta: 19 })
  assert.equal(next[0].x, layers[0].x + 19)
  assert.equal(next[1].x, layers[1].x + 19)
  assert.equal(next[2].width, layers[2].width + 19)
  assert.equal(next[0].width, layers[0].width - 19)
  assert.deepEqual(layers, initial)
  assert.throws(() =>
    adjustGutter({ layers, before: g.before, after: g.after, axis: 'x', delta: 2000 }),
  )
  layers[1].locked = true
  assert.throws(
    () => adjustGutter({ layers, before: g.before, after: g.after, axis: 'x', delta: 2 }),
    /锁定/,
  )
})
test('套版内容映射、批注与连体泡各自单步撤销且可重做', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-layout-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const command = (a: unknown) =>
    store.execute({
      input: a,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  const pageId = store.project.activePageId
  const page = () => store.project.pages[0]
  command({ type: 'panel.apply-template', pageId, templateId: 'four-grid' })
  const panel = page().layers[3]
  const art = makeLayer('image', {
    parentId: panel.id,
    x: panel.x,
    y: panel.y,
    width: panel.width,
    height: panel.height,
  })
  const a = makeLayer('balloon', { parentId: panel.id, text: '第一句', x: panel.x, y: panel.y })
  const b = makeLayer('balloon', {
    text: '第二句',
    balloonStyle: 'organic',
    tails: [defaultTail()],
  })
  for (const l of [art, a, b]) {
    command({ type: 'layer.add', layer: l })
  }
  command({
    type: 'annotation.add',
    pageId,
    annotation: pageAnnotationSchema.parse({
      id: crypto.randomUUID(),
      index: 1,
      panelId: panel.id,
      mode: 'local',
      region: { shape: 'circle', radius: 0.1, center: [0.5, 0.5] },
      createdAt: '',
      updatedAt: '',
    }),
  })
  const original = structuredClone(page())
  const gutter = sharedGutters(page().layers)[0]
  command({
    type: 'panel.adjust-gutter',
    pageId,
    before: gutter.before,
    after: gutter.after,
    axis: gutter.axis,
    delta: 16,
  })
  command({ type: 'history.undo' })
  assert.deepEqual(page(), original)
  const before = structuredClone(page())
  command({ type: 'panel.apply-template', pageId, templateId: 'inset-focus', mode: 'remap' })
  assert.deepEqual(
    page().layers.find((l) => l.id === panel.id),
    panel,
  )
  assert.equal(page().annotations![0].panelId, panel.id)
  assert.equal(page().layers.find((l) => l.id === art.id)?.parentId, panel.id)
  assert.equal(page().layers.find((l) => l.id === a.id)?.text, '第一句')
  command({ type: 'history.undo' })
  assert.deepEqual(page(), before)
  command({ type: 'balloon.merge', pageId, id: a.id, otherId: b.id })
  const merged = page().layers.find((l) => l.id === b.id)!
  assert.equal(merged.lobes?.[0].text, a.text)
  assert.equal(merged.text, b.text)
  assert.deepEqual(letteringParts(merged), [a.text, b.text])
  assert.deepEqual(merged.tails, b.tails)
  assert.equal(balloonPath({ layer: merged, hasTails: false }).match(/M /g)?.length, 1)
  command({ type: 'history.undo' })
  assert.deepEqual(page(), before)
  command({ type: 'history.redo' })
  assert.ok(!page().layers.some((l) => l.id === a.id))
})

test('六格改两格：叠加保留原稿；显式映射保持圆脸比例、画面焦点、锁定对白及多余格', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-six-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const cmd = (a: unknown) =>
    store.execute({
      input: a,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  const page = () => store.project.pages[0]
  const panels = Array.from({ length: 6 }, (_, i) =>
    makeLayer('panel', {
      x: 50 + (i % 2) * 540,
      y: 60 + Math.floor(i / 2) * 510,
      width: 500,
      height: 450,
      readingOrder: i + 1,
    }),
  )
  const facePng = await sharp(
    Buffer.from(
      '<svg width="128" height="128"><circle cx="64" cy="64" r="54" fill="#f8ceac"/><circle cx="45" cy="52" r="4"/><circle cx="83" cy="52" r="4"/></svg>',
    ),
  )
    .png()
    .toBuffer()
  const faceAsset = await store.importImage(facePng, 'artwork')
  const baseAsset = await store.importImage(
    await sharp({ create: { width: 120, height: 180, channels: 3, background: '#948b84' } })
      .png()
      .toBuffer(),
    'artwork',
  )
  const folder = makeLayer('group')
  const base = makeLayer('image', {
    assetId: baseAsset!.id,
    folderId: folder.id,
    locked: true,
    width: 1200,
    height: 1800,
  })
  const face = makeLayer('image', {
    name: '圆脸',
    assetId: faceAsset!.id,
    parentId: panels[0].id,
    x: 100,
    y: 100,
    width: 300,
    height: 300,
    rotation: 18,
    sourceCrop: [0.1, 0.1, 0.9, 0.9],
  })
  const fixed = makeLayer('balloon', { parentId: panels[1].id, locked: true, text: '锁定对白' })
  const caption = makeLayer('text', { parentId: panels[0].id, text: '台词', fontSize: 32 })
  page().layers = [
    folder,
    base,
    ...panels,
    face,
    fixed,
    caption,
    makeLayer('stroke', { visible: false }),
  ]
  page().annotations = [
    pageAnnotationSchema.parse({
      id: crypto.randomUUID(),
      index: 1,
      panelId: panels[5].id,
      mode: 'local',
      region: { shape: 'circle', center: [0.4, 0.6], radius: 0.1 },
      createdAt: '',
      updatedAt: '',
    }),
  ]
  page().story = '台词'
  page().storyLinks = [
    {
      id: crypto.randomUUID(),
      anchor: { at: 0, text: '台词', before: '', after: '', unique: true },
      snapshot: '台词',
      mode: 'literal',
      targetId: caption.id,
      note: '',
    },
  ]
  const original = structuredClone(page())
  const apply = { type: 'panel.apply-template', templateId: 'inset-focus', pageId: page().id }
  for (const mode of [undefined, 'overlay']) {
    cmd({ ...apply, mode })
    assert.deepEqual({ ...page(), layers: page().layers.slice(0, -2) }, original)
    assert.ok(
      page()
        .layers.slice(-2)
        .every((l) => l.fill === 'none'),
    )
    const overlay = structuredClone(page())
    cmd({ type: 'history.undo' })
    assert.deepEqual(page(), original)
    cmd({ type: 'history.redo' })
    assert.deepEqual(page(), overlay)
    cmd({ type: 'history.undo' })
  }
  cmd({ ...apply, mode: 'remap' })
  const get = (id: string) => page().layers.find((l) => l.id === id)!
  const mapped = get(face.id)
  const target = get(panels[0].id)
  assert.notEqual(mapped.width, face.width)
  assert.equal(mapped.width / mapped.height, 1)
  const scale = mapped.width / face.width
  assert.ok(
    Math.abs(
      (mapped.x + mapped.width / 2 - target.x - target.width / 2) / scale -
        (face.x + face.width / 2 - panels[0].x - panels[0].width / 2),
    ) < 1e-8,
  )
  assert.deepEqual(mapped.sourceCrop, face.sourceCrop)
  assert.equal(get(caption.id).fontSize, 32)
  assert.equal(get(caption.id).width, caption.width)
  for (const unchanged of [folder, base, fixed, ...panels.slice(1)]) {
    assert.deepEqual(get(unchanged.id), unchanged)
  }
  assert.deepEqual(page().annotations, original.annotations)
  assert.deepEqual(page().storyLinks, original.storyLinks)
  assert.equal(target.fill, 'none')
  assert.equal(page().layers.at(-1)?.fill, 'none')
  cmd({ type: 'history.undo' })
  assert.deepEqual(page(), original)
})

test('自由变换的多次预览只在确认时写一次历史，放弃草稿完整保留进入前的几何', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-transform-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const page = () => store.project.pages[0]
  const layer = makeLayer('stroke', {
    rotation: 30,
    points: [
      [1, 2],
      [42, 53],
    ],
  })
  page().layers.push(layer)
  const before = structuredClone(page())
  const drag = () => {
    const session = startTransform(page().layers, layer.id)!
    const handle = layerPaperPoint(layer, [layer.width + 48, layer.height / 2])
    Object.assign(
      session.draft,
      resizeLayerFromVisibleHandle({
        layer,
        handle: 'e',
        targetPagePoint: handle,
        isProportional: true,
      }),
    )
    assert.ok(
      Math.abs(session.draft.width / session.draft.height - layer.width / layer.height) < 1e-10,
    )
    session.draft.rotation += 45
    session.draft.x += 32
    return session
  }
  const cancelled = drag()
  assert.notDeepEqual(transformedLayers(cancelled, cancelled.draft)[0].points, layer.points)
  assert.deepEqual(page(), before)
  assert.equal(store.state().canUndo, false)
  const session = drag()
  const preview = transformedLayers(session, session.draft)
  const cmd = (a: unknown) =>
    store.execute({
      input: a,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  cmd(transformAction(session, page().id))
  assert.deepEqual(page().layers, preview)
  cmd({ type: 'history.undo' })
  assert.deepEqual(page(), before)
  assert.equal(store.state().canUndo, false)
  cmd({ type: 'history.redo' })
  assert.deepEqual(page().layers, preview)
  assert.equal(startTransform([{ ...layer, locked: true }], layer.id), undefined)
})
