import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'

import { ProjectStore } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import { inkRadius, pressurePath } from '@/shared/artwork/ink-path'
import { actionSchema, createProject, makeLayer, type Action } from '@/shared/model'
import { layerPaperPoint, type Point } from '@/shared/panel/panel-geometry'

import {
  addInkSample,
  compactStroke,
  inkPanel,
  newStroke,
  sampledStroke,
  stabilizeInk,
} from '../fixtures/paper-ink'

test('稳线减轻抖动，保留首尾、原采样与变速直线，修正距离不超过屏幕上三像素', () => {
  const original: Point[] = [
    [10, 100],
    [20, 101],
    [30, 98],
    [40, 102],
    [50, 98],
    [60, 100],
    [80, 100],
  ]
  const snapshot = structuredClone(original)
  const amplitude = (points: Point[]) => points.reduce((n, p) => n + Math.abs(p[1] - 100), 0)
  const light = stabilizeInk(original, 1, 1)
  const strong = stabilizeInk(original, 2, 1)
  assert.ok(amplitude(light) < amplitude(original))
  assert.ok(amplitude(strong) < amplitude(light))
  assert.deepEqual(original, snapshot)
  assert.deepEqual(strong[0], original[0])
  assert.deepEqual(strong.at(-1), original.at(-1))
  const corner: Point[] = [
    [0, 0],
    [100, 0],
    [100, 100],
  ]
  const next = stabilizeInk(corner, 2, 2)[1]
  assert.ok(Math.hypot(next[0] - 100, next[1]) <= 1.50001)
  const straight: Point[] = [
    [12, 23],
    [18, 29],
    [43, 54],
    [72, 83],
    [130, 141],
  ]
  assert.deepEqual(stabilizeInk(straight, 2, 0.2), straight)
})

test('格内笔画选取起笔处的可见正式格，继承文件夹且遵守锁定和旋转斜边', () => {
  const project = createProject()
  const page = project.pages[0]
  const folder = makeLayer('group')
  const frame = makeLayer('panel', {
    shape: 'slant',
    rotation: 21,
    x: 80,
    y: 200,
    width: 600,
    height: 340,
    folderId: folder.id,
  })
  const draft = { ...frame, id: crypto.randomUUID(), draft: true }
  const hidden = { ...frame, id: crypto.randomUUID(), visible: false }
  page.layers = [folder, frame, draft, hidden]
  const at = layerPaperPoint(frame, [160, 210])
  assert.equal(inkPanel(page, at).id, frame.id)
  assert.throws(() => inkPanel(page, layerPaperPoint(frame, [1, 2])), /在画格内/)
  const stroke = newStroke({
    paper: page,
    brush: { kind: 'pen', width: 10 },
    start: at,
    panel: inkPanel(page, at),
  })
  assert.equal(stroke.folderId, folder.id)
  assert.equal(stroke.parentId, frame.id)
  const next = applyAction({ input: project, action: { type: 'layer.add', layer: stroke } })
  assert.equal(next.pages[0].layers.at(-1)?.parentId, frame.id)
  folder.locked = true
  assert.throws(() => inkPanel(page, at), /解锁/)
  folder.visible = false
  assert.throws(() => inkPanel(page, at), /在画格内/)
})

test('手写笔采样按点保留压力，长笔画降采样不串位，鼠标和无压感设备保持原笔径', () => {
  const page = createProject().pages[0]
  const stroke = newStroke({ paper: page, brush: { kind: 'pen', width: 16 }, start: [0, 0] })
  const samples: Point[] = [[0, 0]]
  const pressure = [0.1]
  for (let i = 1; i < 16500; i++) {
    const p = ((i % 10) + 1) / 10
    addInkSample({
      points: samples,
      sample: [i % 10, i % 128],
      isFinal: false,
      pressures: pressure,
      pressure: p,
    })
  }
  assert.equal(pressure.length, samples.length)
  assert.ok(pressure.length <= 5000)
  for (const [i, p] of samples.entries()) {
    assert.equal((p[0] + 1) / 10, pressure[i])
  }
  addInkSample({
    points: samples,
    sample: [900, 700],
    isFinal: true,
    pressures: pressure,
    pressure: 0,
  })
  assert.equal(pressure.at(-1), pressure.at(-2))
  const straight = sampledStroke({
    layer: stroke,
    samples,
    pressure,
    isStraight: true,
    mode: 1,
    zoom: 1,
  })
  assert.deepEqual(straight.points, [
    [0, 0],
    [900, 700],
  ])
  assert.deepEqual(straight.inkPressure, [0.1, 1])
  assert.equal(
    sampledStroke({
      layer: stroke,
      samples,
      pressure: undefined,
      isStraight: false,
      mode: 0,
      zoom: 1,
    }).inkPressure,
    undefined,
  )
  assert.equal(
    sampledStroke({
      layer: stroke,
      samples: [[1, 2]],
      pressure: [0.5],
      isStraight: false,
      mode: 0,
      zoom: 1,
    }).inkPressure,
    undefined,
  )
  assert.equal(inkRadius(16), 8)
  const next = compactStroke(
    sampledStroke({ layer: stroke, samples, pressure, isStraight: false, mode: 2, zoom: 0.8 }),
  )
  const project = createProject()
  const result = applyAction({
    input: project,
    action: actionSchema.parse({ type: 'layer.add', layer: next }),
  })
  assert.deepEqual(result.pages[0].layers[0], next)
  assert.throws(
    () =>
      applyAction({
        input: result,
        action: { type: 'layer.update', id: next.id, patch: { inkPressure: [1] } },
      }),
    /逐点/,
  )
  assert.throws(() =>
    actionSchema.parse({ type: 'layer.add', layer: { ...stroke, inkPressure: [1.001] } }),
  )
})

test('压感路径实绘验证，轻重笔径不同，点按、重叠、转弯和交叉处不漏白', async () => {
  const paths = [
    pressurePath(
      [
        [20, 30],
        [110, 30],
        [180, 30],
      ],
      24,
      [0.08, 1, 0.08],
    ),
    pressurePath(
      [
        [20, 65],
        [140, 145],
        [140, 65],
        [20, 145],
      ],
      20,
      [0.5, 1, 0.5, 1],
    ),
    pressurePath(
      [
        [175, 110],
        [175, 110],
        [176, 111],
      ],
      22,
      [0.1, 0.1, 1],
    ),
    pressurePath([[177, 75]], 20, [0.9]),
  ]
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="160"><rect width="200" height="160" fill="white"/><path fill="black" d="' +
    paths.join('') +
    '"/></svg>'
  const pixels = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer()
  const at = (x: number, y: number) => pixels[y * 200 + x]
  assert.ok(at(20, 23) > 250 && at(110, 23) < 5 && at(180, 23) > 250)
  for (let x = 20; x <= 180; x++) {
    assert.ok(at(x, 30) < 10)
  }
  for (let x = 20; x <= 140; x++) {
    assert.ok(at(x, 65 + Math.round(((x - 20) * 2) / 3)) < 10)
    assert.ok(at(x, 145 - Math.round(((x - 20) * 2) / 3)) < 10)
  }
  for (const [x, y] of [
    [140, 102],
    [140, 145],
    [80, 105],
    [175, 110],
    [175, 119],
    [177, 75],
  ]) {
    assert.ok(at(x, y) < 10)
  }
  assert.equal(at(199, 158), 255)
})

test('格内压感笔画经过变换、撤销重做和保存重开后保留点与压力对应', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-ink-'))
  try {
    const store = new ProjectStore(dir, {
      root: dir,
      dataDirectory: dir,
      mode: 'test',
      mcpConfig: '',
    })
    const exec = (action: Action) =>
      store.execute({
        input: action,
        expectedRevision: store.project.revision,
        operationId: crypto.randomUUID(),
      })
    const panel = makeLayer('panel', { x: 40, y: 60, width: 900, height: 1000 })
    exec({ type: 'layer.add', layer: panel })
    const page = store.project.pages[0]
    const stroke = newStroke({
      paper: page,
      brush: { kind: 'pen', width: 22 },
      start: [80, 80],
      panel,
    })
    const layer = compactStroke(
      sampledStroke({
        layer: stroke,
        samples: [
          [80, 80],
          [220, 164],
          [500, 432],
        ],
        pressure: [0.2, 0.96, 0.1],
        isStraight: false,
        mode: 1,
        zoom: 1,
      }),
    )
    exec({ type: 'layer.add', layer })
    exec({
      type: 'layer.transform',
      id: layer.id,
      pageId: page.id,
      box: { x: 20, y: 65, width: 630, height: 400, rotation: 15 },
    })
    const edited = structuredClone(store.project.pages[0].layers[1])
    assert.deepEqual(edited.inkPressure, layer.inkPressure)
    assert.notDeepEqual(edited.points, layer.points)
    exec({ type: 'history.undo' })
    assert.deepEqual(store.project.pages[0].layers[1], layer)
    exec({ type: 'history.redo' })
    const file = join(dir, 'ink.chiyo')
    store.save(file)
    store.open(file)
    assert.deepEqual(store.project.pages[0].layers[1], edited)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
