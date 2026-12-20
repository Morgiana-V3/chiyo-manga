import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { unzipSync } from 'fflate'
import sharp from 'sharp'

import { bookExportService } from '@/main/module/export'
import { ProjectStore } from '@/main/module/project'
import { blankBookPage, bookLayout, folioLabel } from '@/shared/book/book-spreads'
import { createProject, makeLayer, manuscriptPageRows, pageSchema } from '@/shared/model'
import { preflight } from '@/shared/book/preflight'
import { buildTechniqueLayers } from '@/shared/storyboard'
import { techniqueById } from '@/shared/library/storyboard-techniques'

test('旧单页保持原样，最大纸张可创建原生跨页并作为一笔画布事务撤销', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-native-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const runtime = { root, dataDirectory: root, mode: 'test' as const, mcpConfig: '' }
  const store = new ProjectStore(root, runtime)
  const original = store.project.pages[0]
  assert.equal('spread' in pageSchema.parse(original), false)
  const wide = blankBookPage({ paper: { ...original, width: 6000 }, start: 2, isSpread: true })
  assert.equal(wide.width, 12000)
  assert.equal(blankBookPage({ paper: wide, start: 4, isSpread: false }).width, 6000)
  assert.equal(blankBookPage({ paper: wide, start: 4, isSpread: true }).width, 12000)
  const technique = techniqueById.get('double-spread')!
  wide.layers = buildTechniqueLayers({
    page: wide,
    technique,
    direction: 'rtl',
    beats: technique.beats,
  })
  assert.equal(wide.layers[0].width, wide.width - 2 * wide.margin)
  const perform = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  const placement = { id: crypto.randomUUID(), x: 0, y: 0, width: 480, height: 360, z: 1 }
  perform({ type: 'page.add', page: wide, boardPlacement: placement })
  assert.equal(store.project.pages.at(-1)?.spread, true)
  perform({ type: 'history.undo' })
  assert.equal(store.project.pages.length, 1)
  assert.ok(!store.project.board?.items.some((card) => card.id === placement.id))
  perform({ type: 'history.redo' })
  const reopened = new ProjectStore(root, runtime).project
  assert.deepEqual(reopened.pages.at(-1), wide)
  assert.ok(reopened.board?.items.some((card) => card.id === placement.id))
  perform({
    type: 'page.update',
    pageId: original.id,
    patch: { spread: true, width: original.width * 2 },
  })
  perform({ type: 'history.undo' })
  assert.deepEqual(store.project.pages[0], original)
  const file = join(root, '跨页.chiyo')
  store.save(file)
  store.open(file)
  assert.deepEqual(store.project.pages, [original, wide])
})

test('出版页码、备选和左右页序共用同一映射，首页、相邻及落单后的跨页均独占对页', () => {
  const project = createProject()
  const first = project.pages[0]
  const wide = blankBookPage({ paper: first, start: 2, isSpread: true })
  const single = blankBookPage({ paper: first, start: 4, isSpread: false })
  single.variantGroupId = single.id
  const alternate = { ...single, id: crypto.randomUUID(), adopted: false }
  const next = blankBookPage({ paper: first, start: 5, isSpread: false })
  for (const direction of ['rtl', 'ltr'] as const) {
    project.binding = { direction, firstPageSingle: true }
    project.pages = [first, wide, alternate, single, next]
    const { pages, spreads, total } = bookLayout(project)
    assert.equal(total, 5)
    assert.deepEqual(
      pages.map(({ start, end }) => folioLabel(start, end)),
      ['P1', 'P2–P3', 'P4', 'P5'],
    )
    assert.deepEqual(
      spreads[1].slots.map((entry) => entry?.page.id),
      [wide.id],
    )
    const pair = spreads[2].slots.map((entry) => entry?.page.id)
    assert.deepEqual(pair, direction === 'rtl' ? [next.id, single.id] : [single.id, next.id])
    assert.equal(manuscriptPageRows(project).find(({ page }) => page === alternate)?.number, 4)
    project.pages = [
      wide,
      first,
      blankBookPage({ paper: first, start: 4, isSpread: true }),
      blankBookPage({ paper: first, start: 6, isSpread: true }),
    ]
    assert.deepEqual(
      bookLayout(project).spreads.map(({ start, end }) => [start, end]),
      [
        [1, 2],
        [3, 3],
        [4, 5],
        [6, 7],
      ],
    )
  }
})

test('跨页预检按中线两侧各 6 mm 检查对白，外缘和备选不会误报', () => {
  const project = createProject()
  const wide = blankBookPage({ paper: project.pages[0], start: 1, isSpread: true })
  const center = wide.width / 2
  const halfBand = (6 * wide.dpi) / 25.4
  wide.layers = [0, center - halfBand, center + halfBand - 20, wide.width - 40].map((x) =>
    makeLayer('balloon', { x, y: 200, width: 40, height: 80, tail: 0, text: '' }),
  )
  project.pages = [wide, { ...wide, id: crypto.randomUUID(), adopted: false }]
  for (const direction of ['rtl', 'ltr'] as const) {
    project.binding = { direction, firstPageSingle: false }
    assert.deepEqual(
      preflight(project)
        .filter(({ kind }) => kind === 'gutter')
        .map(({ layerId }) => layerId),
      wide.layers.slice(1, 3).map(({ id }) => id),
    )
  }
})

test('CBZ 以连续文件编号保留整张跨页 PNG 并跳过备选', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-native-cbz-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const project = createProject()
  const single = { ...project.pages[0], width: 256, height: 320 }
  const wide = blankBookPage({ paper: single, start: 2, isSpread: true })
  const pages = [single, { ...single, id: crypto.randomUUID(), adopted: false }, wide]
  const path = join(root, '试读.cbz')
  await bookExportService.exportBook({
    destination: path,
    pages,
    renderPage: (id) => {
      const page = pages.find((page) => page.id === id)!
      return sharp({
        create: { width: page.width, height: page.height, channels: 3, background: '#ffffff' },
      })
        .png()
        .toBuffer()
    },
  })
  const files = unzipSync(await readFile(path))
  assert.deepEqual(Object.keys(files), ['0001.png', '0002.png'])
  const { width, height } = await sharp(files['0002.png']).metadata()
  assert.deepEqual([width, height], [512, 320])
})
