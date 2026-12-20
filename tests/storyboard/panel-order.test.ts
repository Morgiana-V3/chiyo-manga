import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { createProject, actionSchema, makeLayer, type Layer } from '@/shared/model'
import { pageLettering } from '@/shared/lettering/dialogue'
import { panelReadingOrder, readingPanels } from '@/shared/panel/panel-order'
import { frameAt, readerCrop, detailCrop } from '@/shared/book/reader-frames'
import { techniquePanels } from '@/shared/storyboard'

const frame = ({
  name,
  x,
  y,
  width = 300,
  height = 300,
}: {
  name: string
  x: number
  y: number
  width?: number
  height?: number
}) => {
  return makeLayer('panel', { name, x, y, width, height, strokeWidth: 4 })
}
const names = (layers: Layer[]) => layers.map((p) => p.name).join(' ')
test('横贯的行先读，竖向长格与两侧叠格按书稿方向分列，忽略图层堆放顺序', () => {
  const panels = [
    frame({ name: '下', x: 10, y: 712, width: 1000 }),
    frame({ name: '长', x: 420, y: 100, width: 400, height: 600 }),
    frame({ name: '上', x: 10, y: 0, width: 1000, height: 90 }),
    frame({ name: '左下', x: 10, y: 410, width: 400, height: 290 }),
    frame({ name: '左上', x: 10, y: 100, width: 400, height: 290 }),
  ]
  assert.equal(names(panelReadingOrder({ panels, direction: 'rtl' })), '上 长 左上 左下 下')
  assert.equal(names(panelReadingOrder({ panels, direction: 'ltr' })), '上 左上 左下 长 下')
  assert.equal(names(panels), '下 长 上 左下 左上')
  panels[3].readingOrder = 1
  panels[0].readingOrder = 2
  assert.equal(names(panelReadingOrder({ panels, direction: 'rtl' })), '左下 下 上 长 左上')
  assert.equal(
    names(panelReadingOrder({ panels, direction: 'rtl', isByLayout: true })),
    '上 长 左上 左下 下',
  )
})
test('手绘重叠容差、插格命中和隐藏、草稿、零透明度、纸外过滤', () => {
  const page = createProject().pages[0]
  const right = frame({ name: '右', x: 300, y: 28 })
  const left = frame({ name: '左', x: 12, y: 24 })
  const inset = frame({ name: '插', x: 240, y: 156, width: 120, height: 120 })
  const group = makeLayer('group', { visible: false })
  page.layers = [
    left,
    right,
    inset,
    group,
    { ...frame({ name: '隐', x: 32, y: 48 }), folderId: group.id },
    { ...frame({ name: '草', x: 120, y: 90 }), draft: true },
    { ...frame({ name: '透', x: 240, y: 90 }), opacity: 0 },
    frame({ name: '外', x: -300, y: 0 }),
  ]
  const panels = readingPanels(page, 'rtl')
  assert.equal(names(panels), '右 左 插')
  assert.equal(frameAt({ page, frames: panels, x: 303, y: 224 })?.id, inset.id)
  assert.equal(frameAt({ page, frames: panels, x: 570, y: 96 })?.id, right.id)
  assert.equal(frameAt({ page, frames: panels, x: 750, y: 96 }), undefined)
})
test('手动排序同时作用于校对、逐格阅读和技法应用，撤回自动排序不改动图层内容', () => {
  const project = createProject()
  const page = project.pages[0]
  const a = frame({ name: '左', x: 0, y: 20 })
  const b = frame({ name: '右', x: 360, y: 20 })
  const c = { ...frame({ name: '草稿', x: 640, y: 20 }), draft: true, readingOrder: 5 }
  page.layers = [
    a,
    b,
    c,
    makeLayer('text', { text: '乙', parentId: b.id }),
    makeLayer('balloon', { text: '甲', parentId: a.id }),
  ]
  const action = { type: 'panel.order', pageId: page.id, ids: [a.id, b.id] } as const
  const manual = applyAction({ input: project, action: actionSchema.parse(action) })
  const updated = manual.pages[0]
  assert.equal(names(readingPanels(updated, 'rtl')), '左 右')
  assert.equal(names(techniquePanels(updated, 'rtl').filter((p) => !p.draft)), '左 右')
  assert.deepEqual(
    pageLettering(updated, 'rtl').map((x) => x.layer.text),
    ['甲', '乙'],
  )
  assert.equal(a.readingOrder, undefined)
  assert.equal(updated.layers.find((l) => l.id === c.id)?.readingOrder, 5)
  assert.equal(manual.revision, project.revision + 1)
  const restored = applyAction({
    input: manual,
    action: actionSchema.parse({ ...action, automatic: true }),
  }).pages[0]
  assert.equal(names(readingPanels(restored, 'rtl')), '右 左')
  assert.deepEqual(
    restored.layers.map((l) => l.id),
    page.layers.map((l) => l.id),
  )
  assert.deepEqual(
    pageLettering(restored, 'rtl').map((x) => x.layer.text),
    ['乙', '甲'],
  )
})
test('读序拒绝重复、非画格及锁定画格，不留下部分更改', () => {
  const project = createProject()
  const page = project.pages[0]
  const group = makeLayer('group', { locked: true })
  const a = frame({ name: 'A', x: 12, y: 0 })
  const b = { ...frame({ name: 'B', x: 600, y: 0 }), folderId: group.id }
  page.layers = [a, group, b]
  const order = (ids: string[]) =>
    applyAction({ input: project, action: { type: 'panel.order', pageId: page.id, ids } })
  assert.throws(() => order([a.id, a.id]), /重复/u)
  assert.throws(() => order([a.id, group.id]), /变化/u)
  assert.throws(() => order([a.id, b.id]), /解锁/u)
  assert.equal(a.readingOrder, undefined)
  b.readingOrder = 2
  assert.equal(order([a.id, b.id]).pages[0].layers[0].readingOrder, 1)
})
test('逐格试读按旋转后的实际格边、破框和页上浮字取景，不超出纸张', () => {
  const page = createProject().pages[0]
  const panel = {
    ...frame({ name: '旋转', x: 200, y: 200, width: 400, height: 200 }),
    rotation: 90,
  }
  page.layers = [panel]
  assert.deepEqual(readerCrop(page, panel), { x: 296, y: 96, width: 208, height: 408 })
  const caption = makeLayer('text', { x: 100, y: 220, width: 500, height: 100 })
  page.layers.push(caption)
  assert.deepEqual(readerCrop(page, panel), { x: 96, y: 96, width: 508, height: 408 })
  assert.deepEqual(detailCrop(page, caption), { x: 100, y: 220, width: 500, height: 100 })
  caption.parentId = panel.id
  assert.equal(readerCrop(page, panel).x, 296)
  caption.breakout = true
  caption.x = -50
  assert.equal(readerCrop(page, panel).x, 0)
  caption.visible = false
  assert.equal(readerCrop(page, panel).x, 296)
})
