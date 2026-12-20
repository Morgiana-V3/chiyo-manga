import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

import { ProjectStore } from '@/main/module/project'
import { foregroundService } from '@/main/module/asset'
import { whitePaperMatte } from '@/shared/artwork/foreground'
import { createProject, makeLayer, assetSchema, type Asset } from '@/shared/model'
import {
  breakoutPolygons,
  panelExportPolygons,
  protectedPanels,
  reframedMask,
} from '@/shared/artwork/breakout'
import { layerPaperPoint } from '@/shared/panel/panel-geometry'

import { createViewServer } from '../view-server'

test('白底自动提取只预览可用前景，拒绝手绘修补点，保留原稿并可一步撤销', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chiyo-auto-paper-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const run = foregroundService(store)
  const sample = async (color: string) =>
    store.importImage(
      await sharp({ create: { width: 24, height: 24, channels: 3, background: color } })
        .png()
        .toBuffer(),
      'artwork',
    )
  const white = await sample('white')
  const black = await sample('black')
  await assert.rejects(
    run({ input: whitePaperMatte(white), revision: store.project.revision, isSaving: false }),
    /没有提取到可见前景/,
  )
  await assert.rejects(
    run({ input: whitePaperMatte(black), revision: store.project.revision, isSaving: false }),
    /没有可分离的白底/,
  )
  const source = await store.importImage(
    await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="white"/><rect x="16" y="12" width="32" height="24"/></svg>',
      ),
    )
      .png()
      .toBuffer(),
    'artwork',
  )
  const m = whitePaperMatte(source)
  const panel = makeLayer('panel')
  const layer = makeLayer('image', { assetId: source.id, parentId: panel.id })
  const page = store.project.pages[0]
  page.layers = [panel, layer]
  const revision = store.project.revision
  const target = { pageId: page.id, layerId: layer.id }
  await assert.rejects(
    run({
      input: { ...m, marks: [{ mode: 'erase', x: 0.5, y: 0.4, radius: 0.05 }] },
      revision,
      isSaving: true,
      target,
    }),
    /自动去白底/,
  )
  const { url } = await run({ input: m, revision, isSaving: false })
  assert.ok(url)
  const raw = await sharp(Buffer.from(url.split(',')[1], 'base64'))
    .ensureAlpha()
    .raw()
    .toBuffer()
  assert.equal(raw[3], 0)
  assert.equal(raw[(24 * 64 + 32) * 4 + 3], 255)
  assert.equal(store.project.revision, revision)
  assert.equal(store.project.pages[0].layers.length, 2)
  assert.equal(store.project.assets.length, 3)
  const { assetId } = await run({ input: m, revision, isSaving: true, target })
  assert.ok(assetId)
  const layers = store.project.pages[0].layers
  assert.equal(layers.length, 3)
  assert.equal(layers[2].breakout, true)
  assert.equal(layers[2].assetId, assetId)
  assert.equal(layers[1].assetId, source.id)
  assert.deepEqual(store.project.assets.find((a) => a.id === assetId)?.matte?.marks, [])
  store.execute({
    input: { type: 'history.undo' },
    expectedRevision: store.project.revision,
    operationId: crypto.randomUUID(),
  })
  assert.deepEqual(store.project.pages[0].layers, [panel, layer])
  assert.equal(store.project.assets.length, 3)
})

test('局部白底提取与素材入库共用一个撤销步骤，重开后仍引用原图及透明前景', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chiyo-matte-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const png = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="white"/><circle cx="12" cy="12" r="7"/></svg>',
    ),
  )
    .png()
    .toBuffer()
  const original = await store.importImage(png, 'artwork')
  const panel = makeLayer('panel')
  const source = makeLayer('image', {
    assetId: original.id,
    parentId: panel.id,
    breakoutMask: {
      polygons: [
        [
          [0, 0],
          [1, 0],
          [0.5, 1],
        ],
      ],
    },
  })
  const page = store.project.pages[0]
  page.layers = [panel, source]
  const result = await foregroundService(store)({
    input: {
      sourceId: original.id,
      sourceHash: original.sha256,
      threshold: 242,
      gap: 1,
      marks: [],
    },
    revision: store.project.revision,
    isSaving: true,
    target: { pageId: page.id, layerId: source.id, partial: true },
  })
  const layer = store.project.pages[0].layers[1]
  assert.equal(store.project.pages[0].layers.length, 2)
  assert.equal(layer.assetId, original.id)
  assert.ok(result.assetId)
  assert.equal(layer.breakoutMask?.matteAssetId, result.assetId)
  const archive = join(dir, 'matte.chiyo')
  store.save(archive)
  store.execute({
    input: { type: 'history.undo' },
    expectedRevision: store.project.revision,
    operationId: crypto.randomUUID(),
  })
  assert.deepEqual(store.project.pages[0].layers[1], source)
  assert.deepEqual(
    store.project.assets.map((a) => a.id),
    [original.id],
  )
  store.open(archive)
  assert.equal(store.project.pages[0].layers[1].breakoutMask?.matteAssetId, result.assetId)
})

test('图层归一化圈选随旋转和取景移动；关闭指定边后格外前景收回', () => {
  const panel = makeLayer('panel', { x: 20, y: 20, width: 100, height: 100 })
  const image = makeLayer('image', {
    x: 20,
    y: 20,
    width: 100,
    height: 150,
    parentId: panel.id,
    breakoutMask: {
      polygons: [
        [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.75, 1],
          [0.25, 1],
        ],
      ],
    },
  })
  assert.equal(
    Math.max(
      ...panelExportPolygons(panel, [image])
        .flat()
        .map((p) => p[1]),
    ),
    150,
  )
  image.breakoutMask!.edges = [0, 1, 3]
  assert.equal(
    Math.max(
      ...breakoutPolygons(image, panel)
        .flat()
        .map((p) => p[1]),
    ),
    118.5,
  )
  delete image.breakoutMask!.edges
  image.rotation = 30
  assert.deepEqual(breakoutPolygons(image, panel)[0][0], layerPaperPoint(image, [25, 37.5]))
  const asset = { width: 100, height: 150 } as Asset
  const next = {
    ...image,
    sourceCrop: [0.25, 0.25, 0.75, 0.75] as [number, number, number, number],
  }
  const pts = reframedMask(image, next, asset)!.polygons.flat()
  assert.ok(pts.some(([x, y]) => x === 0 && y === 0))
})
test('图4合成：互补前后景、透明透线、相邻斜格授权、床底图裁切及对白置顶', async (t) => {
  const server = await createViewServer(t)
  const print = (await server.ssrLoadModule('/src/renderer/src/view/export/PrintPage.vue')).default
  const { editorSession } = await server.ssrLoadModule('/src/renderer/src/service/editor/index.ts')
  const project = createProject()
  const page = project.pages[0]
  page.width = 256
  page.height = 256
  const assets = new Map<string, string>()
  const asset = async ({
    color,
    isTransparentStrip = false,
  }: {
    color: string
    isTransparentStrip?: boolean
  }) => {
    const id = crypto.randomUUID()
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="${isTransparentStrip ? 75 : 100}" height="100" fill="${color}"/></svg>`
    const png = await sharp(Buffer.from(svg)).png().toBuffer()
    assets.set('chiyo://asset/' + id, 'data:image/png;base64,' + png.toString('base64'))
    project.assets.push(
      assetSchema.parse({
        id,
        familyId: id,
        name: color,
        kind: 'artwork',
        width: 100,
        height: 100,
        sha256: '0'.repeat(64),
        sourceName: '',
        createdAt: '',
      }),
    )
    return id
  }
  const middle = makeLayer('panel', {
    x: 10,
    y: 10,
    width: 180,
    height: 90,
    stroke: '#000000',
    strokeWidth: 6,
  })
  const bottom = makeLayer('panel', {
    x: 10,
    y: 110,
    width: 200,
    height: 100,
    shape: 'slant',
    stroke: '#000000',
    strokeWidth: 6,
    fill: '#e0e0e0',
  })
  const bed = makeLayer('image', {
    x: 10,
    y: 10,
    width: 180,
    height: 140,
    parentId: middle.id,
    assetId: await asset({ color: '#00ff00' }),
  })
  const person = makeLayer('image', {
    x: 50,
    y: 30,
    width: 100,
    height: 100,
    parentId: middle.id,
    assetId: await asset({ color: '#ff0000' }),
    opacity: 0.5,
    breakoutMask: {
      polygons: [
        [
          [0.2, 0.2],
          [1, 0.2],
          [1, 1],
          [0.2, 1],
        ],
      ],
      matteAssetId: await asset({ color: '#0000ff', isTransparentStrip: true }),
      abovePanelIds: [bottom.id],
    },
  })
  const speech = makeLayer('balloon', {
    balloonStyle: 'caption',
    x: 94,
    y: 102,
    width: 18,
    height: 18,
    fill: '#ffff00',
    strokeWidth: 0,
  })
  page.layers = [middle, bed, speech, bottom, person]
  editorSession.receive({ project })
  const render = async () => {
    let svg = await renderToString(createSSRApp(print, { page, view: 'final' }))
    // Vue 服务端输出 HTML。补齐作用域标记的空值并恢复 SVG 大小写，与浏览器的 XMLSerializer 一致。
    svg = svg.replace(/ (data-v-[\da-f]+)(?=\s|\/?>)/g, ' $1=""')
    for (const attr of [
      'maskUnits',
      'filterUnits',
      'tableValues',
      'viewBox',
      'preserveAspectRatio',
    ]) {
      svg = svg.replaceAll(' ' + attr.toLowerCase() + '=', ' ' + attr + '=')
    }
    for (const [url, data] of assets) {
      svg = svg.replaceAll(url, data)
    }
    const { data, info } = await sharp(Buffer.from(svg))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    return {
      svg,
      pixel: (x: number, y: number) =>
        Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)),
    }
  }
  const { svg, pixel } = await render()
  assert.match(svg, /data-pass="foreground"/)
  assert.deepEqual(pixel(80, 65), [0, 127, 128]) // 蓝色以半透明覆盖底图，下面不能再叠一层红色。
  assert.deepEqual(pixel(80, 110), [0, 0, 128]) // 人物越过黑色格框。
  assert.deepEqual(pixel(140, 110), [0, 0, 0]) // 蒙版透明处仍要露出格框。
  assert.deepEqual(pixel(103, 111), [255, 255, 0]) // 对白主体压在最上层。
  assert.deepEqual(pixel(25, 105), [255, 255, 255]) // 底图不能越过格框进入格间留白。
  person.breakoutMask!.abovePanelIds = []
  assert.deepEqual(protectedPanels(person, [middle, bottom]), [bottom])
  assert.deepEqual((await render()).pixel(80, 110), [0, 0, 0])
  person.breakoutMask = null
  person.breakout = true
  assert.deepEqual((await render()).pixel(80, 110), [128, 0, 0])
})
