import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { createHash, randomUUID } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'

import { lineSnapshot, storyAnchor } from '@/shared/script/story-links'
import { draftFrame, panelLayers } from '@/shared/script/draft-studio'
import { applyAction } from '@/shared/actions'
import { artworkPages } from '@/shared/artwork/artwork-pages'
import {
  adoptedPages,
  assetSchema,
  createProject,
  makeLayer,
  type Action,
  type Project,
} from '@/shared/model'
import { parseStory, scriptPages } from '@/shared/script/story-layout'
import { ProjectStore } from '@/main/module/project'

test('分镜分页矩阵保留所有镜头及对白，支持连续翻页、自然满页与末页单格', () => {
  for (const isRtl of [true, false]) {
    for (const layout of ['grid', 'strip'] as const) {
      for (const limit of [1, 3, 6]) {
        const shots = parseStory(
          ['空镜', '「甲」「乙」', '动作', '「丙」', '全景', '停顿', '转场'].join('\n\n'),
        )
        for (const i of [0, 2, 3, 6]) {
          shots[i].pageBreakBefore = true
        }
        const pages = scriptPages({
          shots,
          paper: createProject().pages[0],
          title: '稿',
          perPage: limit,
          layout,
          isRtl: isRtl,
        })
        const frames = pages.map((p) => p.layers.filter((l) => l.kind === 'panel'))
        assert.deepEqual(
          frames.flat().map((l) => l.id),
          shots.map((s) => s.id),
        )
        assert.deepEqual(
          frames.map((ls) => ls.length),
          limit === 1 ? [1, 1, 1, 1, 1, 1, 1] : [2, 1, 3, 1],
        )
        assert.deepEqual(
          pages.flatMap((p) => p.layers.filter((l) => l.kind === 'balloon').map((l) => l.text)),
          ['甲', '乙', '丙'],
        )
        if (limit > 1 && layout === 'grid') {
          assert.equal(frames[0][0].x > frames[0][1].x, isRtl)
        }
      }
    }
  }
})

test('横、竖、方形稿可独立组页、排字、撤销、重做、保存及重开', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-production-'))
  try {
    const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
    const anchorId = store.project.activePageId
    const originals: Buffer[] = []
    for (const [width, height] of [
      [512, 256],
      [300, 600],
      [320, 320],
    ]) {
      const buffer = await sharp({ create: { width, height, channels: 3, background: '#222' } })
        .png()
        .toBuffer()
      originals.push(buffer)
      await store.importImage(buffer, 'artwork', { libraryRole: 'work', name: width + 'px' })
    }
    const ids = store.project.assets.map((a) => a.id)
    const exec = (a: Action) =>
      store.execute({
        input: a,
        expectedRevision: store.project.revision,
        operationId: crypto.randomUUID(),
      })
    exec(
      artworkPages({
        project: store.project,
        anchorId,
        orderedIds: [ids[2], ids[0], ids[1]],
        paper: 'source',
        isBlankPageUsed: true,
      }),
    )
    assert.deepEqual(
      store.project.pages.map((p) => [p.width, p.height]),
      [
        [320, 320],
        [512, 256],
        [300, 600],
      ],
    )
    assert.equal(store.project.pages[0].id, anchorId)
    assert.ok(
      store.project.pages.every(
        (p) => p.layers.length === 1 && p.layers[0].locked && !p.approvedDraft,
      ),
    )
    exec({ type: 'history.undo' })
    assert.deepEqual(
      store.project.pages.map((p) => p.layers),
      [[]],
    )
    exec({ type: 'history.redo' })
    const art = structuredClone(store.project.pages[0].layers[0])
    const text = makeLayer('text', { text: '校样', x: 0, y: 0 })
    exec({ type: 'layer.add', layer: text })
    exec({ type: 'layer.update', id: text.id, patch: { text: '改字' } })
    assert.deepEqual(store.project.pages[0].layers[0], art)
    const file = join(root, 'roundtrip.chiyo')
    store.save(file)
    const expected = structuredClone(store.project)
    store.open(file)
    assert.deepEqual(store.project.pages, expected.pages)
    for (const [i, id] of ids.entries()) {
      assert.deepEqual(await readFile(store.assetPath(id)), originals[i])
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('沿用纸张等比缩小、居中、拒绝放大；已有原文、参考库或超限时保护原工程', () => {
  const p = createProject()
  const page = p.pages[0]
  const id = crypto.randomUUID()
  const asset = assetSchema.parse({
    id,
    familyId: id,
    kind: 'artwork',
    name: '图',
    width: 8000,
    height: 4000,
    sha256: 'a'.repeat(64),
    createdAt: '',
    sourceName: '',
    provenance: '',
    libraryRole: 'work',
  })
  p.assets.push(asset)
  const make = ({ project, isBlank }: { project: Project; isBlank: boolean }) =>
    artworkPages({
      project,
      anchorId: page.id,
      orderedIds: [id],
      paper: 'page',
      isBlankPageUsed: isBlank,
    })
  assert.throws(
    () =>
      artworkPages({
        project: p,
        anchorId: page.id,
        orderedIds: [id],
        paper: 'source',
        isBlankPageUsed: true,
      }),
    /6000/,
  )
  let action = make({ project: p, isBlank: true })
  const layer = action.pages[0].layers[0]
  assert.deepEqual([layer.width, layer.height, layer.x, layer.y], [1200, 600, 0, 600])
  page.story = '已有原文'
  assert.throws(() => applyAction({ input: p, action }), /空白页/)
  assert.throws(() => make({ project: p, isBlank: true }), /已变化/)
  asset.width = asset.height = 400
  action = make({ project: p, isBlank: false })
  assert.equal(action.pages[0].layers[0].width, 400)
  const result = applyAction({ input: p, action })
  assert.deepEqual(result.pages[0], page)
  assert.equal(result.pages[1].layers[0].height, 400)
  asset.libraryRole = 'reference'
  assert.throws(() => make({ project: p, isBlank: false }), /制作记录/)
  asset.libraryRole = 'work'
  while (p.pages.length < 100) {
    p.pages.push({ ...page, id: crypto.randomUUID() })
  }
  assert.throws(() => make({ project: p, isBlank: false }), /100/)
})

test('schema:1 历史底稿、生成素材、对白、校样、批注与连线在另存后完整重开', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-legacy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const runtime = { root, dataDirectory: root, mode: 'test', mcpConfig: '' }
  const png = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#345' } })
    .png()
    .toBuffer()
  const hash = createHash('sha256').update(png).digest('hex')
  const id = randomUUID()
  const asset = assetSchema.parse({
    id,
    familyId: id,
    kind: 'artwork',
    name: '历史生成稿',
    width: 256,
    height: 256,
    sha256: hash,
    sourceName: 'draft.png',
    createdAt: '',
    provenance: '旧工程',
  })
  const project = createProject()
  const page = project.pages[0]
  const frame = draftFrame(
    [
      [4, 8],
      [200, 8],
      [160, 190],
      [4, 190],
    ],
    randomUUID(),
  )
  const [panel, image] = panelLayers({ asset, frame, id: randomUUID(), order: 1, page })
  const balloon = makeLayer('balloon', { text: '翻到下一页。', parentId: panel.id })
  page.layers = [panel, image, balloon]
  page.story = balloon.text
  page.approvedDraft = { assetId: id, sha256: hash, confirmedAt: new Date().toISOString() }
  page.proofs = [
    {
      id: randomUUID(),
      referenceId: id,
      referenceHash: hash,
      pageHash: hash,
      pageFocus: [0.4, 0.6],
      referenceFocus: [0.2, 0.7],
      pageSpan: 64,
      referenceSpan: 64,
      verdict: 'match',
      note: '核对已通过',
    },
  ]
  page.storyLinks = [
    {
      id: randomUUID(),
      targetId: balloon.id,
      mode: 'literal',
      anchor: storyAnchor(page.story, 0, page.story.length),
      snapshot: lineSnapshot(balloon),
      note: '原句保留',
    },
  ]
  page.annotations = [
    {
      id: randomUUID(),
      index: 1,
      panelId: panel.id,
      mode: 'local',
      region: { shape: 'circle', center: [0.3, 0.5], radius: 0.1 },
      prompt: '保留对白',
      references: [],
      sourceMode: 'draft',
      status: 'ready',
      candidateAssetIds: [id],
      createdAt: '',
      updatedAt: '',
    },
  ]
  const other = { ...createProject().pages[0], name: '旧书首页' }
  const alternate = { ...createProject().pages[0], adopted: false }
  const sourceCardId = randomUUID()
  const card = { x: 0, y: 0, width: 256, height: 256, z: 0 }
  const legacy = {
    ...project,
    assets: [asset],
    pages: [other, alternate, page],
    binding: { direction: 'ltr', firstSingle: false },
    board: {
      items: [
        { ...card, id: sourceCardId, kind: 'image', assetId: id },
        {
          ...card,
          x: 300,
          id: randomUUID(),
          kind: 'nai-v5',
          recipe: { references: [{ assetId: id, sourceCardId, role: 'character', strength: 1 }] },
        },
      ],
    },
    generations: [
      {
        id: randomUUID(),
        createdAt: '',
        sourceRevision: 0,
        resultAssetId: id,
        status: 'succeeded',
        message: '完成',
        receipt: '历史回执',
        input: { provider: 'comfy-qwen', prompt: '漫画底稿', seed: 42, referenceIds: [id] },
      },
    ],
  }
  const original = join(root, 'legacy.chiyo')
  const copy = join(root, 'copy.chiyo')
  await writeFile(
    original,
    zipSync({ 'project.json': strToU8(JSON.stringify(legacy)), ['assets/' + id + '.png']: png }),
  )
  const store = new ProjectStore(join(root, 'first'), runtime)
  store.open(original)
  const assertContents = (p: Project) => {
    assert.deepEqual(p.pages, legacy.pages)
    assert.deepEqual(
      adoptedPages(p).map((page) => page.id),
      [other.id, page.id],
    )
    assert.deepEqual(p.assets, [asset])
    assert.equal(p.generations.length, 1)
    assert.deepEqual(
      { ...p.generations[0], input: legacy.generations[0].input },
      legacy.generations[0],
    )
    for (const [key, value] of Object.entries(legacy.generations[0].input)) {
      assert.deepEqual(Reflect.get(p.generations[0].input, key), value)
    }
    const wire = p.board!.items[1]
    assert.ok(wire.kind === 'nai-v5')
    assert.deepEqual(wire.recipe.references, [
      { assetId: id, sourceCardId, role: 'character', strength: 1 },
    ])
    assert.equal(p.board!.items[0].id, sourceCardId)
    assert.ok(!p.board!.items.some((item) => item.kind === 'page'))
    assert.deepEqual(p.binding, { direction: 'ltr', firstPageSingle: false })
  }
  assertContents(store.project)
  store.execute({
    input: { type: 'project.rename', name: '另存校订本' },
    expectedRevision: store.project.revision,
    operationId: randomUUID(),
  })
  store.save(copy)
  const fresh = new ProjectStore(join(root, 'fresh'), runtime)
  fresh.open(copy)
  assert.equal(fresh.project.name, '另存校订本')
  assertContents(fresh.project)
  assert.deepEqual(await readFile(fresh.assetPath(id)), png)
})
