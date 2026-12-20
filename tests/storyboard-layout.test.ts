import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { actionSchema, createProject, makeLayer, type Layer } from '@/shared/model'
import { layerPaperPoint, panelVertices, type Point } from '@/shared/panel-geometry'
import { layoutDividers, moveDivider } from '@/shared/storyboard-layout'

const shared = (layers: Layer[], count: number) => {
  const matches = layoutDividers(layers).filter((d) => d.edges.length === count)
  assert.equal(matches.length, 1)
  return matches[0]
}

const near = (actual: number, expected: number) => {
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
  const moved = moveDivider({ layers, divider: d, handle: 'middle', delta: [37, 0] })
  near(moved[0].width, 537)
  assert.equal(moved[0].strokeWidth, 0)
  assert.deepEqual(moved[0].storyboardShot, left.storyboardShot)
  for (const p of moved.slice(1, 3)) {
    near(p.x, 557)
    near(p.x + p.width, 1000)
  }
  assert.deepEqual(moved[3], hidden)
  assert.deepEqual(layers, before)
  assert.throws(() => moveDivider({ layers, divider: d, handle: 'middle', delta: [-499, 0] }))
  assert.throws(() => moveDivider({ layers, divider: d, handle: 'middle', delta: [520, 0] }))
})

// 上下两排的分隔点分别为 x = 620 和 x = 340。格距两侧的边各自共线，斜率均为 −1/10。
const sloped = ({ x, right, isAbove }: { x: number; right: number; isAbove: boolean }) => {
  const width = right - x
  const seam = (isAbove ? 480 : 500) - x / 10
  const y = isAbove ? 0 : seam - width / 10
  const height = isAbove ? seam : 900 - y
  const rise = width / 10 / height
  return makeLayer('panel', {
    x,
    y,
    width,
    height,
    shape: 'polygon',
    vertices: [
      [0, isAbove ? 0 : rise],
      [1, 0],
      [1, isAbove ? 1 - rise : 1],
      [0, 1],
    ],
  })
}

const corners = (p: Layer) => {
  return panelVertices(p).map(([x, y]) => layerPaperPoint(p, [x * p.width, y * p.height]))
}

test('错开切口的四格共用一条斜缝，移边和调角后垂直格距不变', () => {
  const layers = [
    sloped({ x: 0, right: 620, isAbove: true }),
    sloped({ x: 640, right: 1000, isAbove: true }),
    sloped({ x: 0, right: 340, isAbove: false }),
    sloped({ x: 360, right: 1000, isAbove: false }),
  ]
  const d = shared(layers, 4)
  const moved = moveDivider({ layers, divider: d, handle: 'middle', delta: [3, 30] })
  const rise = moved[0].height - layers[0].height
  assert.ok(rise > 0)
  for (const [i, p] of moved.entries()) {
    const old = corners(layers[i])
    corners(p).forEach(([x, y], j) => {
      near(x, old[j][0])
      const isOnSeam = i < 2 ? j >= 2 : j < 2
      near(y, old[j][1] + (isOnSeam ? rise : 0))
    })
  }
  const tilted = moveDivider({
    layers: moved,
    divider: shared(moved, 4),
    handle: 'end',
    delta: [0, 80],
  })
  shared(tilted, 4)
  const [, , b, a] = corners(tilted[0])
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  assert.ok(dy / dx > -0.09)
  const distance = ([x, y]: Point) => (dx * (y - a[1]) - dy * (x - a[0])) / Math.hypot(dx, dy)
  for (const p of tilted.slice(0, 2)) {
    for (const pt of corners(p).slice(2)) {
      near(distance(pt), 0)
    }
  }
  for (const p of tilted.slice(2)) {
    for (const pt of corners(p).slice(0, 2)) {
      near(distance(pt), 20 / Math.hypot(1, 0.1))
    }
  }
})

test('锁定邻格阻止整缝拖动，Alt 只移动指定格的边', () => {
  const layers = [
    sloped({ x: 0, right: 1000, isAbove: true }),
    { ...sloped({ x: 0, right: 1000, isAbove: false }), locked: true },
  ]
  const d = shared(layers, 2)
  const delta: Point = [-2, -20]
  assert.throws(() => moveDivider({ layers, divider: d, handle: 'middle', delta }))
  assert.throws(() =>
    moveDivider({ layers, divider: d, handle: 'middle', delta, only: layers[1].id }),
  )
  const solo = moveDivider({ layers, divider: d, handle: 'middle', delta, only: layers[0].id })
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
  const moved = moveDivider({ layers, divider: horizontal, handle: 'middle', delta: [0, 42] })
  moved.forEach((layer, index) => near(layer.height, index < 2 ? 342 : 258))
  const tilted = moveDivider({ layers, divider: horizontal, handle: 'start', delta: [0, -33] })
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
  assert.throws(() => applyAction({ input: project, action }))
  page.storyboard = true
  const updated = applyAction({ input: project, action })
  assert.equal(updated.revision, project.revision + 1)
  const [top, bottom] = updated.pages[0].layers
  near(top.height, 340)
  near(bottom.y, 360)
  near(bottom.height, 260)
  assert.equal(page.layers[0].height, 300)
})
