import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { unzipSync } from 'fflate'
import sharp from 'sharp'

import { bookExportService } from '@/main/module/export'
import { ProjectStore } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import { pageAnnotationSchema } from '@/shared/review/annotations'
import { bookSpreads } from '@/shared/book/book-spreads'
import { canvasPanelSource } from '@/shared/board/canvas-panel'
import { draftFrame } from '@/shared/script/draft-studio'
import {
  actionSchema,
  activePage,
  adoptedPages,
  assetSchema,
  createProject,
  isAdoptedPage,
  makeLayer,
  pageVariants,
  projectSchema,
  validateProject,
  type Action,
  type Layer,
  type Page,
} from '@/shared/model'
import {
  layerPaperPoint,
  localPoint,
  resizeLayerFromVisibleHandle,
  splitPanel,
  visibleLocalBounds,
  type Point,
} from '@/shared/panel/panel-geometry'

const near = (actual: Point, expected: Point, tolerance = 0.01) => {
  const drift = Math.hypot(actual[0] - expected[0], actual[1] - expected[1])
  assert.ok(drift < tolerance, `坐标误差 ${drift} px`)
}

const opposite = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' } as const
const corner = (layer: Layer, handle: keyof typeof opposite): Point => {
  const b = visibleLocalBounds(layer)
  return [handle.endsWith('e') ? b.maxX : b.minX, handle.startsWith('s') ? b.maxY : b.minY]
}

for (const rotation of [0, 30, 37, 90]) {
  test(`普通分格旋转 ${rotation}° 时，四个可见角分别跟随指针并固定对角`, () => {
    const box = makeLayer('panel', { x: 113.5, y: 225.75, width: 400, height: 320, rotation })
    const pieces = splitPanel({
      layer: box,
      from: layerPaperPoint(box, [0, 64]),
      to: layerPaperPoint(box, [80, 0]),
      gapPx: 0,
    })
    const vertices = pieces.find((piece) => piece.length === 3)!
    // 将切出的三角形在原外框内偏移，让两个轴的最小坐标都不为零。
    const panel = makeLayer('panel', {
      ...box,
      shape: 'polygon',
      vertices: vertices.map(([x, y]) => [x + 0.125, y + 0.25]),
    })
    const before = structuredClone(panel)
    const b = visibleLocalBounds(panel)
    near([b.minX, b.minY], [50, 80])
    near([b.maxX, b.maxY], [130, 144])
    near([b.width, b.height], [80, 64])
    for (const handle of ['nw', 'ne', 'se', 'sw'] as const) {
      const fixed = layerPaperPoint(panel, corner(panel, opposite[handle]))
      const [x, y] = corner(panel, handle)
      const target: Point = [
        x + (handle.endsWith('e') ? 29 : -29),
        y + (handle.startsWith('s') ? -15 : 15),
      ]
      const pointer = layerPaperPoint(panel, target)
      near(localPoint(panel, pointer), target, 1e-9)
      const next = {
        ...panel,
        ...resizeLayerFromVisibleHandle({ layer: panel, handle, targetPagePoint: pointer }),
      }
      near(layerPaperPoint(next, corner(next, handle)), pointer)
      near(layerPaperPoint(next, corner(next, opposite[handle])), fixed)
      const clamped = {
        ...panel,
        ...resizeLayerFromVisibleHandle({ layer: panel, handle, targetPagePoint: fixed }),
      }
      near([visibleLocalBounds(clamped).width, visibleLocalBounds(clamped).height], [8, 8])
      near(layerPaperPoint(clamped, corner(clamped, opposite[handle])), fixed)
    }
    assert.deepEqual(panel, before)
  })
}

test('非格框按整层选框，超大拖动限制到 10000 px 且保持对角', () => {
  const layer = makeLayer('image', { width: 200, height: 100, rotation: 37 })
  assert.deepEqual(visibleLocalBounds(layer), {
    minX: 0,
    minY: 0,
    maxX: 200,
    maxY: 100,
    width: 200,
    height: 100,
  })
  const next = {
    ...layer,
    ...resizeLayerFromVisibleHandle({
      layer,
      handle: 'nw',
      targetPagePoint: layerPaperPoint(layer, [-40000, -40000]),
    }),
  }
  assert.deepEqual([next.width, next.height], [10000, 10000])
  near(layerPaperPoint(next, [next.width, next.height]), layerPaperPoint(layer, [200, 100]))
})

const artwork = () => {
  const id = randomUUID()
  return assetSchema.parse({
    id,
    familyId: id,
    kind: 'artwork',
    name: '底稿',
    width: 256,
    height: 256,
    sha256: 'a'.repeat(64),
    sourceName: '',
    createdAt: '',
  })
}

const workspace = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-v2-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return new ProjectStore(dir, { root: dir, dataDirectory: dir, mode: 'test', mcpConfig: '' })
}

const command = (store: ProjectStore, action: Action) => {
  return store.execute({
    input: action,
    expectedRevision: store.project.revision,
    operationId: randomUUID(),
  })
}

test('复制页内对象和引用可重放，原页、外部素材和任务彼此独立', () => {
  const project = createProject()
  const source = activePage(project)
  const asset = artwork()
  project.assets.push(asset)
  const group = makeLayer('group')
  const frame = draftFrame(
    [
      [0, 0],
      [200, 0],
      [20, 180],
    ],
    randomUUID(),
  )
  const panel = makeLayer('panel', {
    folderId: group.id,
    draftFrame: frame,
    shape: 'polygon',
    vertices: frame.vertices,
  })
  const image = makeLayer('image', {
    assetId: asset.id,
    id: frame.imageId,
    parentId: panel.id,
    folderId: group.id,
  })
  const balloon = makeLayer('balloon', {
    parentId: panel.id,
    tails: [
      {
        width: 0.1,
        tip: [0, 0],
        bend: [0, 0],
        anchor: { layerId: image.id, assetId: asset.id, point: [64, 64] },
      },
    ],
  })
  source.layers.push(group, panel, image, balloon)
  source.annotations = [
    pageAnnotationSchema.parse({
      id: randomUUID(),
      panelId: panel.id,
      index: 1,
      mode: 'local',
      region: { shape: 'circle', center: [0.3, 0.5], radius: 0.1 },
      status: 'queued',
      latestJobId: randomUUID(),
      createdAt: '',
      updatedAt: '',
    }),
  ]
  const before = structuredClone(project)
  const duplicate = {
    type: 'page.duplicate-variant',
    sourcePageId: source.id,
    newPageId: randomUUID(),
    name: '方案 B',
  } as const
  const next = applyAction({ input: project, action: duplicate })
  const copy = activePage(next)
  assert.deepEqual(applyAction({ input: project, action: duplicate }), next)
  assert.deepEqual(project, before)
  assert.deepEqual(copy, projectSchema.parse(next).pages[1])
  assert.equal(copy.variantGroupId, source.id)
  assert.equal(copy.name, '方案 B')
  assert.equal(next.pages[0].adopted, true)
  assert.equal(copy.adopted, false)
  const ids = (p: Page) => [p.id, ...p.layers.map((l) => l.id), ...p.annotations!.map((a) => a.id)]
  const all = [...ids(source), ...ids(copy)]
  assert.equal(new Set(all).size, all.length)
  const get = (kind: Layer['kind']) => copy.layers.find((l) => l.kind === kind)!
  assert.equal(get('image').assetId, asset.id)
  assert.equal(get('image').folderId, get('group').id)
  assert.equal(get('panel').folderId, get('group').id)
  assert.equal(get('image').parentId, get('panel').id)
  assert.equal(get('panel').draftFrame?.imageId, get('image').id)
  assert.equal(get('balloon').tails![0].anchor!.layerId, get('image').id)
  assert.equal(get('balloon').tails![0].anchor!.assetId, asset.id)
  assert.equal(copy.annotations![0].panelId, get('panel').id)
  assert.equal(copy.annotations![0].latestJobId, undefined)
  assert.equal(copy.annotations![0].status, 'draft')
  validateProject(next)
  assert.throws(() => applyAction({ input: next, action: duplicate }))
})

test('方案前后分散时采用仍占原出版页位，可单步撤销、删除备选并清理组', async (t) => {
  const store = await workspace(t)
  const first = activePage(store.project)
  const middle = createProject().pages[0]
  const last = createProject().pages[0]
  store.project.pages.push(middle, last)
  const b = randomUUID()
  const c = randomUUID()
  command(store, { type: 'page.duplicate-variant', sourcePageId: middle.id, newPageId: b })
  command(store, { type: 'page.duplicate-variant', sourcePageId: b, newPageId: c })
  assert.deepEqual(
    store.project.pages.map((p) => p.id),
    [first.id, middle.id, b, c, last.id],
  )
  command(store, { type: 'page.move', id: b, anchor: { id: last.id, side: 'after' } })
  command(store, { type: 'page.move', id: c, anchor: { id: first.id, side: 'before' } })
  const before = structuredClone(store.project.pages)
  for (const id of [b, c]) {
    command(store, { type: 'page.adopt-variant', pageId: id })
    assert.deepEqual(
      adoptedPages(store.project).map((p) => p.id),
      [first.id, id, last.id],
    )
    assert.deepEqual(
      bookSpreads(store.project)
        .flat()
        .filter((i) => i !== null)
        .map((i) => store.project.pages[i].id),
      [first.id, last.id, id],
    )
    assert.throws(() => command(store, { type: 'page.remove-variant', pageId: id }))
    command(store, { type: 'history.undo' })
    assert.deepEqual(store.project.pages, before)
  }
  command(store, { type: 'page.remove-variant', pageId: c })
  assert.equal(store.project.activePageId, middle.id)
  assert.equal(pageVariants(store.project, activePage(store.project)).length, 2)
  command(store, { type: 'page.remove-variant', pageId: b })
  assert.equal(activePage(store.project).variantGroupId, undefined)
  assert.deepEqual(pageVariants(store.project, activePage(store.project)), [
    activePage(store.project),
  ])
  validateProject(store.project)
})

test('旧工程缺省采用，拒绝无正式页和组内零个或多个正式页', () => {
  const project = createProject()
  const page = activePage(project)
  assert.ok(isAdoptedPage(page))
  page.adopted = false
  assert.throws(() => validateProject(project), /正式采用页/)
  project.pages.push(createProject().pages[0])
  page.variantGroupId = randomUUID()
  assert.throws(() => validateProject(project), /同一方案组/)
  page.adopted = true
  project.pages[1].variantGroupId = page.variantGroupId
  assert.throws(() => validateProject(project), /同一方案组/)
})

test('整册 CBZ 只渲染采用页并连续编号', async (t) => {
  const store = await workspace(t)
  const project = store.project
  const a = activePage(project)
  a.width = a.height = 256
  project.pages.push({ ...a, id: randomUUID() })
  const next = applyAction({
    input: project,
    action: {
      type: 'page.duplicate-variant',
      sourcePageId: a.id,
      newPageId: randomUUID(),
    },
  })
  const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#fff' } })
    .png()
    .toBuffer()
  const rendered: string[] = []
  const file = join(store.directory, 'book.cbz')
  await bookExportService.exportBook({
    destination: file,
    pages: next.pages,
    renderPage: async (id) => {
      rendered.push(id)
      return png
    },
  })
  assert.deepEqual(
    rendered,
    project.pages.map((p) => p.id),
  )
  assert.deepEqual(Object.keys(unzipSync(await readFile(file))), ['0001.png', '0002.png'])
})

const backgroundPage = (project = createProject()) => {
  const a = activePage(project)
  const selected = makeLayer('text')
  const b = { ...a, id: randomUUID(), layers: [selected] }
  project.pages.push(b)
  project.activePageId = b.id
  project.selectedId = selected.id
  const edit = (action: Action) => {
    project = applyAction({ input: project, action: actionSchema.parse(action) })
    assert.equal(project.activePageId, b.id)
    assert.equal(project.selectedId, selected.id)
    assert.deepEqual(activePage(project), b)
    validateProject(project)
    return project.pages[0]
  }
  return { pageId: a.id, edit }
}

test('在 B 页选中图层时，显式 pageId 的编辑只写入 A 页', () => {
  const project = createProject()
  const { pageId, edit } = backgroundPage(project)
  const panel = makeLayer('panel', { x: 0, y: 0, width: 200, height: 120 })
  const layer = makeLayer('text')
  assert.equal(edit({ type: 'layer.add', pageId, layer: panel }).layers[0].id, panel.id)
  edit({ type: 'layer.add', pageId, layer })
  assert.equal(
    edit({ type: 'layer.update', id: layer.id, pageId, patch: { text: 'A' } }).layers[1].text,
    'A',
  )
  const split = edit({
    type: 'panel.split',
    pageId,
    id: panel.id,
    newPanelId: randomUUID(),
    from: [0, 40],
    to: [50, 0],
    gap: 0,
    childIds: {},
  })
  assert.equal(split.layers.filter((l) => l.kind === 'panel' && l.shape === 'polygon').length, 2)
  assert.ok(
    split.layers
      .filter((l) => l.kind === 'panel')
      .every((l) => l.x === 0 && l.y === 0 && l.width === 200 && l.height === 120),
  )
  const folder = makeLayer('group')
  edit({
    type: 'layer.paste',
    pageId,
    sourceProjectId: project.id,
    layers: [folder],
    selectedId: folder.id,
  })
  edit({ type: 'layer.order', pageId, id: folder.id, direction: 'down' })
  const grouped = edit({
    type: 'layer.move',
    pageId,
    id: layer.id,
    targetId: folder.id,
    placement: 'inside',
  })
  assert.equal(grouped.layers.find((l) => l.id === layer.id)?.folderId, folder.id)
  edit({ type: 'layer.ungroup', pageId, id: folder.id })
  edit({ type: 'layer.remove', pageId, id: layer.id })
  assert.equal(edit({ type: 'page.update', pageId, patch: { name: 'A' } }).name, 'A')
  assert.throws(() => edit({ type: 'layer.add', pageId: randomUUID(), layer }))
})

test('后台页底稿划格、采用修订和选区贴回均保留活动页选中态', () => {
  const project = createProject()
  const page = activePage(project)
  page.width = page.height = 256
  const asset = artwork()
  const candidate = artwork()
  project.assets.push(asset, candidate)
  page.approvedDraft = {
    assetId: asset.id,
    sha256: asset.sha256,
    confirmedAt: new Date().toISOString(),
  }
  const frame = draftFrame(
    [
      [0, 0],
      [200, 0],
      [200, 180],
      [0, 180],
    ],
    randomUUID(),
  )
  const panelId = randomUUID()
  const cutAction = { type: 'draft.cut' as const, panelId, frame }
  const preview = activePage(applyAction({ input: project, action: cutAction }))
  const panel = preview.layers.find((l) => l.id === panelId)!
  candidate.panelEdit = {
    source: 'canvas',
    pageId: page.id,
    panelId,
    signature: canvasPanelSource(preview, panel).signature,
    sourceHash: asset.sha256,
    referenceIds: [],
    instruction: '修订',
  }
  const { pageId, edit } = backgroundPage(project)
  const cut = edit({ ...cutAction, pageId })
  assert.deepEqual(cut.layers, preview.layers)
  const adoption = edit({ type: 'draft.adopt', pageId, assetId: candidate.id })
  assert.ok(adoption.layers.some((l) => l.parentId === panelId && l.assetId === candidate.id))

  const image = makeLayer('image', { assetId: asset.id })
  edit({ type: 'layer.add', pageId, layer: image })
  const region = {
    id: randomUUID(),
    name: '局部',
    kind: 'character' as const,
    state: '',
    notes: '',
    referenceIds: [],
    points: [
      [0, 0],
      [1, 0],
      [0, 1],
    ] as Point[],
  }
  const target = { pageId, id: image.id, regionId: region.id, sourceAssetId: asset.id }
  edit({ type: 'region.set', ...target, region })
  edit({ type: 'region.to-panel', ...target, panelId, newLayerId: randomUUID() })
  edit({ type: 'layer.extract', ...target, newLayerId: randomUUID() })
  const patchId = randomUUID()
  const patched = edit({
    type: 'image.patch',
    ...target,
    assetId: candidate.id,
    newLayerId: patchId,
  })
  assert.equal(patched.layers.find((l) => l.id === patchId)?.assetId, candidate.id)
  edit({ type: 'region.remove', ...target })
  const replaced = edit({ type: 'image.replace', ...target, assetId: candidate.id })
  assert.equal(replaced.layers.find((l) => l.id === image.id)?.assetId, candidate.id)
})

test('切页和切换选中态保留原 dirty，通知并可从恢复文件读回', async (t) => {
  const store = await workspace(t)
  const layer = makeLayer('text')
  const page = { ...activePage(store.project), id: randomUUID(), layers: [layer] }
  store.project.pages.push(page)
  let notifications = 0
  store.notify = () => {
    notifications++
  }
  assert.equal(command(store, { type: 'page.select', id: page.id }).dirty, false)
  assert.equal(command(store, { type: 'selection.set', id: layer.id }).dirty, false)
  const recovered = new ProjectStore(store.directory, store.runtime)
  assert.equal(recovered.project.activePageId, page.id)
  assert.equal(recovered.project.selectedId, layer.id)
  assert.equal(recovered.isDirty, false)
  assert.equal(notifications, 2)
  assert.equal(store.state().canUndo, false)
  command(store, { type: 'layer.update', id: layer.id, patch: { text: '修改' } })
  assert.equal(command(store, { type: 'selection.set', id: null }).dirty, true)
  assert.equal(command(store, { type: 'page.select', id: store.project.pages[0].id }).dirty, true)
})
