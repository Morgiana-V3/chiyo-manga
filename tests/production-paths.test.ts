import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { applyAction } from '../src/shared/actions'
import { artworkPages } from '../src/shared/artwork-pages'
import {
  assetSchema,
  createProject,
  makeLayer,
  type Action,
  type Project,
} from '../src/shared/model'
import { parseStory, scriptPages } from '../src/shared/story-layout'
import { ProjectStore } from '../src/main/project-store'

test('分镜分页矩阵保留所有镜头及对白，支持连续翻页、自然满页与末页单格', () => {
  for (const rtl of [true, false]) {
    for (const layout of ['grid', 'strip'] as const) {
      for (const limit of [1, 3, 6]) {
        const shots = parseStory(
          ['空镜', '「甲」「乙」', '动作', '「丙」', '全景', '停顿', '转场'].join('\n\n'),
        )
        for (const i of [0, 2, 3, 6]) shots[i].pageBreakBefore = true
        const pages = scriptPages(shots, createProject().pages[0], '稿', limit, layout, rtl)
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
        if (limit > 1 && layout === 'grid') assert.equal(frames[0][0].x > frames[0][1].x, rtl)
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
    const exec = (a: Action) => store.execute(a, store.project.revision, crypto.randomUUID())
    exec(artworkPages(store.project, anchorId, [ids[2], ids[0], ids[1]], 'source', true))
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
    for (const [i, id] of ids.entries())
      assert.deepEqual(await readFile(store.assetPath(id)), originals[i])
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
  const make = (project: Project, blank: boolean) =>
    artworkPages(project, page.id, [id], 'page', blank)
  assert.throws(() => artworkPages(p, page.id, [id], 'source', true), /6000/)
  let action = make(p, true)
  const layer = action.pages[0].layers[0]
  assert.deepEqual([layer.width, layer.height, layer.x, layer.y], [1200, 600, 0, 600])
  page.story = '已有原文'
  assert.throws(() => applyAction(p, action), /空白页/)
  assert.throws(() => make(p, true), /已变化/)
  asset.width = asset.height = 400
  action = make(p, false)
  assert.equal(action.pages[0].layers[0].width, 400)
  const result = applyAction(p, action)
  assert.deepEqual(result.pages[0], page)
  assert.equal(result.pages[1].layers[0].height, 400)
  asset.libraryRole = 'reference'
  assert.throws(() => make(p, false), /制作记录/)
  asset.libraryRole = 'work'
  while (p.pages.length < 100) p.pages.push({ ...page, id: crypto.randomUUID() })
  assert.throws(() => make(p, false), /100/)
})
