import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAction } from '../src/shared/actions'
import { actionSchema, createProject, makeLayer, type Layer } from '../src/shared/model'
import { layerPaperPoint, panelVertices, type Point } from '../src/shared/panel-geometry'
import { layoutDividers, moveDivider } from '../src/shared/storyboard-layout'

function shared(layers: Layer[], count: number) {
  const matches = layoutDividers(layers).filter((d) => d.edges.length === count)
  assert.equal(matches.length, 1)
  return matches[0]
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} ≠ ${expected}`)
}

test('一对二竖缝联动两侧，保留镜头和无框设置，跳过隐藏格', () => {
  const left = makeLayer('panel', {
    x: 0,
    y: 0,
    width: 500,
    height: 660,
    strokeWidth: 0,
    storyboardShot: { cameraId: crypto.randomUUID(), subjectsOnly: true },
  })
  const right = [0, 340].map((y) => makeLayer('panel', { x: 520, y, width: 480, height: 320 }))
  const hidden = makeLayer('panel', { x: 512, y: 0, width: 300, height: 660, visible: false })
  const layers = [left, ...right, hidden]
  const before = structuredClone(layers)
  const d = shared(layers, 3)
  const moved = moveDivider(layers, d, 'middle', [37, 0])
  near(moved[0].width, 537)
  assert.equal(moved[0].strokeWidth, 0)
  assert.deepEqual(moved[0].storyboardShot, left.storyboardShot)
  for (const p of moved.slice(1, 3)) {
    near(p.x, 557)
    near(p.x + p.width, 1000)
  }
  assert.deepEqual(moved[3], hidden)
  assert.deepEqual(layers, before)
  assert.throws(() => moveDivider(layers, d, 'middle', [-499, 0]))
  assert.throws(() => moveDivider(layers, d, 'middle', [520, 0]))
})

// The upper row splits at x=620 and the lower row at x=340. Each side of
// the gutter lies on a single line y = intercept - x / 10.
function sloped(x: number, right: number, above: boolean) {
  const width = right - x
  const seam = (above ? 480 : 500) - x / 10
  const y = above ? 0 : seam - width / 10
  const height = above ? seam : 900 - y
  const rise = width / 10 / height
  return makeLayer('panel', {
    x,
    y,
    width,
    height,
    shape: 'polygon',
    vertices: [
      [0, above ? 0 : rise],
      [1, 0],
      [1, above ? 1 - rise : 1],
      [0, 1],
    ],
  })
}

function corners(p: Layer) {
  return panelVertices(p).map(([x, y]) => layerPaperPoint(p, [x * p.width, y * p.height]))
}

test('错开切口的四格共用一条斜缝，移边和调角后垂直格距不变', () => {
  const layers = [
    sloped(0, 620, true),
    sloped(640, 1000, true),
    sloped(0, 340, false),
    sloped(360, 1000, false),
  ]
  const d = shared(layers, 4)
  const moved = moveDivider(layers, d, 'middle', [3, 30])
  const rise = moved[0].height - layers[0].height
  assert.ok(rise > 0)
  for (const [i, p] of moved.entries()) {
    const old = corners(layers[i])
    corners(p).forEach(([x, y], j) => {
      near(x, old[j][0])
      const onSeam = i < 2 ? j >= 2 : j < 2
      near(y, old[j][1] + (onSeam ? rise : 0))
    })
  }
  const tilted = moveDivider(moved, shared(moved, 4), 'end', [0, 80])
  shared(tilted, 4)
  const [, , b, a] = corners(tilted[0])
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  assert.ok(dy / dx > -0.09)
  const distance = ([x, y]: Point) => (dx * (y - a[1]) - dy * (x - a[0])) / Math.hypot(dx, dy)
  for (const p of tilted.slice(0, 2)) for (const pt of corners(p).slice(2)) near(distance(pt), 0)
  for (const p of tilted.slice(2))
    for (const pt of corners(p).slice(0, 2)) near(distance(pt), 20 / Math.hypot(1, 0.1))
})

test('锁定邻格阻止整缝拖动，Alt 只移动指定格的边', () => {
  const layers = [sloped(0, 1000, true), { ...sloped(0, 1000, false), locked: true }]
  const d = shared(layers, 2)
  const delta: Point = [-2, -20]
  assert.throws(() => moveDivider(layers, d, 'middle', delta))
  assert.throws(() => moveDivider(layers, d, 'middle', delta, layers[1].id))
  const solo = moveDivider(layers, d, 'middle', delta, layers[0].id)
  assert.ok(solo[0].height < layers[0].height)
  assert.deepEqual(solo[1], layers[1])
})

test('十字交叉的两条贯通线分别联动四格，外侧边仍可独立调整', () => {
  const layers = [0, 320].flatMap((y) =>
    [0, 320].map((x) => makeLayer('panel', { x, y, width: 300, height: 300 })),
  )
  const lines = layoutDividers(layers)
  const full = lines.filter((d) => d.edges.length === 4)
  assert.equal(full.length, 2)
  assert.equal(lines.filter((d) => d.edges.length === 1).length, 8)
  const horizontal = full.find((d) => Math.abs(d.start[1] - d.end[1]) < 0.01)!
  const moved = moveDivider(layers, horizontal, 'middle', [0, 42])
  moved.forEach((layer, index) => near(layer.height, index < 2 ? 342 : 258))
  const tilted = moveDivider(layers, horizontal, 'start', [0, -33])
  assert.equal(layoutDividers(tilted).filter((d) => d.edges.length === 4).length, 2)
})

test('调整版式只对分镜稿生效，一次操作更新两格', () => {
  const project = createProject()
  const page = project.pages[0]
  page.layers = [0, 320].map((y) => makeLayer('panel', { x: 0, y, width: 500, height: 300 }))
  const action = actionSchema.parse({
    type: 'panel.adjust-layout',
    pageId: page.id,
    panelId: page.layers[1].id,
    edge: 0,
    handle: 'middle',
    delta: [0, 40],
    solo: false,
  })
  assert.throws(() => applyAction(project, action))
  page.storyboard = true
  const updated = applyAction(project, action)
  assert.equal(updated.revision, project.revision + 1)
  const [top, bottom] = updated.pages[0].layers
  near(top.height, 340)
  near(bottom.y, 360)
  near(bottom.height, 260)
  assert.equal(page.layers[0].height, 300)
})
