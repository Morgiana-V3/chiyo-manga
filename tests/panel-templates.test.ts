import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildTemplatePanels, templateIds } from '../src/shared/panel-templates'
import { makeLayer, createProject } from '../src/shared/model'
import { pageAnnotationSchema } from '../src/shared/annotations'
import { panelVertices, validPanel } from '../src/shared/panel-geometry'
import { letteringParts } from '../src/shared/lettering'
import { balloonPath, defaultTail } from '../src/shared/balloon-geometry'
import { adjustGutter, sharedGutters } from '../src/shared/shared-gutter'
import { ProjectStore } from '../src/main/project-store'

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
      if (id === 'four-grid') assert.ok(frames[0].x > frames[1].x)
      if (id === 'diagonal-clash') assert.ok(frames[1].vertices && frames[2].vertices)
    }
  }
})

test('公共沟槽保持间距与外沿，跨行联动并拒绝无效或锁定格', () => {
  const layers = buildTemplatePanels(createProject().pages[0], 'vertical-span').map((f) =>
    makeLayer('panel', f),
  )
  const g = sharedGutters(layers).find((g) => g.axis === 'x')!
  const initial = structuredClone(layers)
  const next = adjustGutter(layers, g.before, g.after, 'x', 19)
  assert.equal(next[0].x, layers[0].x + 19)
  assert.equal(next[1].x, layers[1].x + 19)
  assert.equal(next[2].width, layers[2].width + 19)
  assert.equal(next[0].width, layers[0].width - 19)
  assert.deepEqual(layers, initial)
  assert.throws(() => adjustGutter(layers, g.before, g.after, 'x', 2000))
  layers[1].locked = true
  assert.throws(() => adjustGutter(layers, g.before, g.after, 'x', 2), /锁定/)
})
test('套版内容映射、批注与连体泡各自单步撤销且可重做', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-layout-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const command = (a: unknown) => store.execute(a, store.project.revision, crypto.randomUUID())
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
  for (const l of [art, a, b]) command({ type: 'layer.add', layer: l })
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
  command({ type: 'panel.apply-template', pageId, templateId: 'inset-focus' })
  const inset = page().layers.find((l) => l.kind === 'panel' && l.readingOrder === 2)!
  assert.equal(page().annotations![0].panelId, inset.id)
  assert.equal(page().layers.find((l) => l.id === art.id)?.parentId, inset.id)
  assert.equal(page().layers.find((l) => l.id === a.id)?.text, '第一句')
  command({ type: 'history.undo' })
  assert.deepEqual(page(), before)
  command({ type: 'balloon.merge', pageId, id: a.id, otherId: b.id })
  const merged = page().layers.find((l) => l.id === b.id)!
  assert.equal(merged.lobes?.[0].text, a.text)
  assert.equal(merged.text, b.text)
  assert.deepEqual(letteringParts(merged), [a.text, b.text])
  assert.deepEqual(merged.tails, b.tails)
  assert.equal(balloonPath(merged, false).match(/M /g)?.length, 1)
  command({ type: 'history.undo' })
  assert.deepEqual(page(), before)
  command({ type: 'history.redo' })
  assert.ok(!page().layers.some((l) => l.id === a.id))
})
