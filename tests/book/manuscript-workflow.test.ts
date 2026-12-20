import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { writePsdBuffer } from 'ag-psd'
import sharp from 'sharp'

import { ProjectStore } from '@/main/module/project'
import { psdService } from '@/main/module/asset'
import { applyAction } from '@/shared/actions'
import { letteringValues } from '@/shared/lettering/dialogue'
import { createProject, makeLayer, type Action } from '@/shared/model'
import { capturePanelTemplate } from '@/shared/panel/panel-templates'
import { lineSnapshot, storyAnchor } from '@/shared/script/story-links'
import { layoutText, textUnits } from '@/shared/lettering/text-layout'

test('原句上页后绑定气泡，跨页替换一次提交，锁定图层使整批回退', () => {
  const project = createProject()
  const first = project.pages[0]
  const second = {
    ...first,
    name: '第二页',
    id: crypto.randomUUID(),
    layers: [] as typeof first.layers,
  }
  project.pages.push(second)
  first.story = '阿千：明天见'
  const panel = makeLayer('panel')
  first.layers.push(panel)
  const layer = makeLayer('balloon', { parentId: panel.id, text: '明天见', speaker: '阿千' })
  const linked = applyAction({
    input: project,
    action: {
      type: 'story.place',
      pageId: first.id,
      layer,
      link: {
        id: crypto.randomUUID(),
        mode: 'literal',
        targetId: layer.id,
        anchor: storyAnchor(first.story, 3, 6),
        snapshot: lineSnapshot(layer),
        note: '',
      },
    },
  })
  assert.equal(linked.pages[0].storyLinks?.[0].targetId, layer.id)
  assert.equal(linked.revision, project.revision + 1)
  const other = makeLayer('text', { text: '明天见', locked: true })
  linked.pages[1].layers.push(other)
  const replacement = (
    pageId: string,
    layer: typeof other,
  ): Extract<Action, { type: 'lettering.edit' }> => {
    const before = letteringValues(layer)
    return {
      type: 'lettering.edit',
      pageId,
      id: layer.id,
      before,
      after: { ...before, parts: ['后天见'] },
    }
  }
  const batch = {
    type: 'lettering.batch',
    edits: [replacement(first.id, layer), replacement(second.id, other)],
  } as const
  assert.throws(
    () => applyAction({ input: linked, action: { ...batch, edits: [...batch.edits] } }),
    /解锁/,
  )
  assert.equal(linked.pages[0].layers.find((entry) => entry.id === layer.id)?.text, '明天见')
  other.locked = false
  const result = applyAction({ input: linked, action: { ...batch, edits: [...batch.edits] } })
  assert.equal(result.revision, linked.revision + 1)
  assert.equal(result.pages[1].layers[0].text, '后天见')
  const updated = result.pages[0].layers.find((entry) => entry.id === layer.id)!
  assert.equal(updated.text, '后天见')
  assert.equal(updated.x, layer.x)
  assert.equal(updated.parentId, panel.id)
})

test('自定义格框模板按页面比例重建，保留旋转和多边形', () => {
  const project = createProject()
  const first = project.pages[0]
  const frame = makeLayer('panel', {
    x: 120,
    y: 180,
    width: 600,
    height: 900,
    rotation: 15,
    readingOrder: 1,
    shape: 'polygon',
    vertices: [
      [0.2, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    stroke: '#123456',
  })
  first.layers.push(frame)
  const target = { ...first, id: crypto.randomUUID(), width: 600, height: 900, layers: [] }
  project.pages.push(target)
  const template = capturePanelTemplate(first, '斜格')
  const next = applyAction({
    input: project,
    action: {
      type: 'panel.apply-template',
      pageId: target.id,
      templateId: template,
    },
  })
  const rebuilt = next.pages[1].layers[0]
  assert.equal(rebuilt.x, 60)
  assert.equal(rebuilt.width, 300)
  assert.equal(rebuilt.rotation, 15)
  assert.equal(rebuilt.stroke, '#123456')
  assert.deepEqual(rebuilt.vertices, frame.vertices)
})

test('竖排合排数字与短英文，日文换列和注音使用共享排版', () => {
  assert.deepEqual(
    textUnits({ text: '12 AI 1234', isVertical: true, isCombined: true })
      .filter((u) => u.kind === 'combined')
      .map((u) => u.display),
    ['12', 'AI'],
  )
  const layer = makeLayer('text', {
    vertical: true,
    verticalLanguage: 'ja',
    verticalRuby: true,
    width: 250,
    height: 63,
    textPadding: 0,
    fontSize: 20,
  })
  assert.deepEqual(
    layoutText({ layer, width: undefined, height: undefined, text: '甲乙丙っ' }).lines.map((line) =>
      line.map((unit) => unit.display).join(''),
    ),
    ['甲乙', '丙っ'],
  )
  const annotation = textUnits({
    text: '｜東京《とうきょう》',
    isVertical: true,
    isCombined: true,
    isRuby: true,
  })[0]
  assert.equal(annotation.kind, 'ruby')
  assert.equal(annotation.display, '東京')
  assert.equal(annotation.reading, 'とうきょう')
  assert.equal(annotation.cells, 3)
})

test('PSD 保留图层栈、分组、位移、显隐和透明度，归档后可重开', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'chiyo-psd-test-'))
  try {
    const rgba = (width: number, height: number, value: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4).fill(value),
    })
    const source = writePsdBuffer({
      width: 320,
      height: 360,
      imageData: rgba(320, 360, 255),
      children: [
        { name: '底', left: 0, top: 0, imageData: rgba(320, 360, 255) },
        {
          name: '人物组',
          children: [
            {
              name: '灰面',
              left: 23,
              top: 12,
              opacity: 0.5,
              hidden: true,
              imageData: rgba(80, 92, 210),
            },
          ],
        },
        { name: '效果', left: 80, top: 90, blendMode: 'multiply', imageData: rgba(60, 60, 170) },
      ],
    })
    const preview = psdService.inspectPsd(source, 'page.psd')
    assert.equal(preview.canImportLayers, true)
    assert.equal(preview.layerCount, 4)
    assert.ok(preview.warnings.some((warning) => warning.name === '效果'))
    const { page, images } = await psdService.buildPsdPage(source, preview, 'layers')
    const store = new ProjectStore(directory, {
      root: directory,
      dataDirectory: directory,
      mode: 'development',
      mcpConfig: '',
    })
    const original = store.project.activePageId
    store.importLayeredPage(page, images, 'page.psd')
    assert.equal(store.project.pages.length, 1)
    assert.equal(store.project.board?.homePageId, original)
    assert.equal(store.project.activePageId, original)
    const layers = store.project.pages[0].layers
    assert.deepEqual(
      layers.map((layer) => layer.name),
      ['底', '人物组', '灰面', '效果'],
    )
    assert.equal(layers[2].folderId, layers[1].id)
    assert.equal(layers[2].visible, false)
    assert.equal(layers[2].x, 23)
    assert.ok(Math.abs(layers[2].opacity - 0.5) < 0.01)
    assert.equal(store.past.length, 1)
    const path = join(directory, 'layered.chiyo')
    store.save(path)
    store.open(path)
    assert.deepEqual(
      store.project.pages[0].layers.map((layer) => layer.name),
      layers.map((layer) => layer.name),
    )
    const flattened = await psdService.buildPsdPage(source, preview, 'merged')
    const pixel = await sharp(flattened.images[0].png).metadata()
    assert.equal(pixel.width, 320)
    assert.equal(pixel.height, 360)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
