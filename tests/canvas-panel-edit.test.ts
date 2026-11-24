import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import sharp from 'sharp'
import { preparePanel } from '../src/main/panel-edit'
import { applyAction } from '../src/shared/actions'
import { canvasPanelSource } from '../src/shared/canvas-panel'
import { panelEditSchema, type PanelEdit } from '../src/shared/draft-schema'
import {
  assetSchema,
  createProject,
  makeLayer,
  type Layer,
  type Project,
} from '../src/shared/model'

function candidate(project: Project, panel: Layer, sourceHash = 'a'.repeat(64)) {
  const page = project.pages[0]
  const request: PanelEdit = {
    source: 'canvas',
    pageId: page.id,
    panelId: panel.id,
    signature: canvasPanelSource(page, panel).signature,
    sourceHash,
    referenceIds: [],
    instruction: '整理墨线',
  }
  const id = crypto.randomUUID()
  const asset = assetSchema.parse({
    id,
    familyId: id,
    name: '候选',
    kind: 'artwork',
    sourceName: '',
    width: 1024,
    height: 1024,
    createdAt: '',
    sha256: 'b'.repeat(64),
    libraryRole: 'work',
    panelEdit: request,
  })
  project.assets.push(asset)
  return { request, action: { type: 'draft.adopt' as const, assetId: id } }
}

test('手绘墨稿可含草稿笔画；裁切保留旋转斜格，排除邻格、隐藏层和对白', async () => {
  const p = createProject()
  const page = p.pages[0]
  const frame = makeLayer('panel', { width: 128, height: 96, rotation: 24, shape: 'slant' })
  const other = makeLayer('panel', { x: 700 })
  const sketch = makeLayer('stroke', {
    x: 100,
    y: 100,
    width: 32,
    height: 12,
    draft: true,
    points: [
      [0, 0],
      [32, 10],
    ],
  })
  const hidden = makeLayer('stroke', { visible: false })
  const text = makeLayer('balloon', { parentId: frame.id })
  const folder = makeLayer('group', { parentId: other.id })
  const otherInk = makeLayer('stroke', { folderId: folder.id })
  page.layers = [frame, sketch, text, other, hidden, folder, otherInk]
  const { sourcePage } = canvasPanelSource(page, frame)
  assert.deepEqual(
    sourcePage.layers.map((l) => l.id),
    [frame.id, sketch.id],
  )
  const raster = await sharp({
    create: { width: 128, height: 96, channels: 3, background: '#222' },
  })
    .png()
    .toBuffer()
  const { request, action } = candidate(p, frame, createHash('sha256').update(raster).digest('hex'))
  const pack = await preparePanel(
    p,
    request,
    () => {
      throw Error('unexpected reference')
    },
    async () => raster,
  )
  assert.equal(pack.pictures.length, 1)
  assert.deepEqual(pack.manifest.request, panelEditSchema.parse(request))
  assert.ok(pack.output.width >= 128 && pack.output.height >= 96)
  await assert.rejects(
    preparePanel(
      p,
      { ...request, sourceHash: '0'.repeat(64) },
      () => '',
      async () => raster,
    ),
    /像素与预览不一致/,
  )
  text.text = '重新排字'
  other.name = '另一个画格'
  const adopted = applyAction(p, action)
  const layers = adopted.pages[0].layers
  const overlay = layers.find((l) => l.assetId === action.assetId)!
  assert.deepEqual(
    [overlay.parentId, overlay.rotation, overlay.width, overlay.height],
    [frame.id, 24, 128, 96],
  )
  assert.deepEqual(
    layers.filter((l) => l.id !== overlay.id),
    page.layers,
  )
  assert.ok(layers.indexOf(overlay) < layers.findIndex((l) => l.id === text.id))
  assert.throws(() => applyAction(adopted, action), /已改变/)
  sketch.points.push([10, 10])
  assert.throws(() => applyAction(p, action), /已改变/)
})

test('外部扫描稿上框选时保留锁定原稿和已有文字，拒绝不安全层序及失效框线', () => {
  const p = createProject()
  const page = p.pages[0]
  const id = crypto.randomUUID()
  p.assets.push(
    assetSchema.parse({
      id,
      familyId: id,
      name: '扫描',
      kind: 'artwork',
      width: 512,
      height: 512,
      sha256: 'c'.repeat(64),
      sourceName: '',
      createdAt: '',
    }),
  )
  const scan = makeLayer('image', { assetId: id, locked: true, width: 512, height: 512 })
  const lettering = makeLayer('text', { text: '字' })
  const panel = makeLayer('panel', { opacity: 0, strokeWidth: 0, width: 240, height: 380 })
  page.layers = [scan, lettering, panel]
  const { action } = candidate(p, panel)
  const result = applyAction(p, action)
  const [original, overlay, text, frame] = result.pages[0].layers
  assert.deepEqual([original, text, frame], page.layers)
  assert.equal(overlay.parentId, panel.id)
  assert.equal(overlay.assetId, action.assetId)
  panel.x++
  assert.throws(() => applyAction(p, action), /已改变/)
  panel.x--
  panel.locked = true
  assert.throws(() => applyAction(p, action), /锁定/)
  panel.locked = false
  page.layers.push(makeLayer('stroke', { parentId: panel.id }))
  assert.throws(() => canvasPanelSource(page, panel), /墨稿上方/)
})
