import assert from 'node:assert/strict'
import test from 'node:test'

import { shotLines } from '@/renderer/src/service/camera'
import { makeLayer, layerSchema, createProject } from '@/shared/model'
import { artworkLayers } from '@/shared/layer/layers'
import { projectScreen, validScreen } from '@/shared/artwork/screen-photo'
import {
  surfaceTextSchema,
  surfaceCaption,
  findWhiteSurfaces,
  orientSurface,
  rotateSurface,
} from '@/shared/artwork/surface-text'

const corners: [[number, number], [number, number], [number, number], [number, number]] = [
  [0.6, 0.08],
  [0.86, 0.31],
  [0.37, 0.9],
  [0.1, 0.68],
]
const form = {
  kind: 'form',
  title: '调查',
  content: '选择一项\n甲\n乙',
  sourceHash: 'd'.repeat(64),
  corners,
}
test('画内嵌字是可存取且可撤下的独立设置，无字版不带屏幕文字，也不修改源图层', () => {
  const layer = makeLayer('image', { surfaceText: surfaceTextSchema.parse(form) })
  assert.deepEqual(layerSchema.parse(layer).surfaceText, form)
  assert.equal(artworkLayers([layer], 'sample-art')[0].surfaceText, null)
  assert.deepEqual(artworkLayers([layer], 'final')[0].surfaceText, form)
  assert.equal(surfaceTextSchema.safeParse({ ...form, content: '\n选一个\n甲' }).success, false)
  assert.equal(
    surfaceTextSchema.safeParse({ ...form, corners: [...corners].reverse() }).success,
    false,
  )
  assert.equal(surfaceTextSchema.safeParse({ ...form, kind: 'call', title: '   ' }).success, false)
  assert.equal(surfaceTextSchema.safeParse({ ...form, kind: 'call', content: '' }).success, true)
})
test('封闭留白识别倾斜屏幕，忽略通向纸外的白底。可换方向，投影不会把边框外刷白', () => {
  const width = 186
  const height = 129
  const white = new Uint8ClampedArray(4 * 96 * 96).fill(255)
  const spec = { corners, zoom: 1, focus: [0.5, 0.5] as [number, number] }
  const p = projectScreen({
    width,
    height,
    spec,
    source: { width: 96, height: 96, data: white },
    isCornerFitEnabled: true,
  })
  const data = new Uint8Array(width * height)
  for (let y = 0; y < p.oh; y++) {
    for (let x = 0; x < p.ow; x++) {
      data[(y + p.top) * width + x + p.left] = p.pixels[(y * p.ow + x) * 4 + 3]
    }
  }
  assert.equal(data[p.top * width + p.left], 0)
  assert.equal(data[65 * width + 93], 255)
  data.fill(254, 0, width * 4)
  const found = findWhiteSurfaces(data, width, height)
  assert.equal(found.length, 1)
  const q = orientSurface({ points: found[0], width, height, isPortrait: true })
  assert.ok(validScreen(q))
  for (let i = 0; i < 4; i++) {
    assert.ok(q[i].every((v, j) => Math.abs(v - corners[i][j]) < 0.035))
  }
  assert.deepEqual(rotateSurface(rotateSurface(rotateSurface(rotateSurface(q)))), q)
  assert.deepEqual(findWhiteSurfaces(new Uint8Array(width * height).fill(255), width, height), [])
  assert.deepEqual(findWhiteSurfaces(data, 22, 25), [])
})

test('选项、署名和搜索结果与原画绑定，镜头连读和文本引用只给出有效的一版', () => {
  const marked = surfaceTextSchema.parse({ ...form, checked: 0, signedBy: '甲同学' })
  assert.equal(surfaceTextSchema.safeParse({ ...marked, checked: 2 }).success, false)
  assert.equal(surfaceTextSchema.safeParse({ ...marked, kind: 'note' }).success, false)
  const hash = form.sourceHash
  const expected = { name: '画内·选项表', text: '调查　选择一项　☑甲　☐乙　签名　甲同学' }
  assert.deepEqual(surfaceCaption(marked, hash), expected)
  assert.equal(surfaceCaption(marked, 'b'.repeat(64)), undefined)
  const page = createProject().pages[0]
  const panel = makeLayer('panel')
  const assetId = crypto.randomUUID()
  const image = makeLayer('image', { parentId: panel.id, surfaceText: marked, assetId })
  page.layers = [panel, image]
  assert.deepEqual(shotLines(page, panel, [{ id: assetId, sha256: hash }]), [
    { id: image.id, ...expected },
  ])
  assert.deepEqual(shotLines(page, panel, [{ id: assetId, sha256: 'b'.repeat(64) }]), [])
  assert.deepEqual(shotLines(page, panel, []), [])
  image.visible = false
  assert.deepEqual(shotLines(page, panel, [{ id: assetId, sha256: hash }]), [])
  const result = surfaceTextSchema.parse({ ...form, kind: 'search', content: '比赛结果\n今日预告' })
  assert.deepEqual(surfaceCaption(result, hash), {
    name: '画内·搜索',
    text: '调查　比赛结果　今日预告',
  })
  assert(!surfaceTextSchema.safeParse({ ...result, content: '一\n二\n三\n四' }).success)
  assert(!surfaceTextSchema.safeParse({ ...result, content: '文'.repeat(17) }).success)
})
