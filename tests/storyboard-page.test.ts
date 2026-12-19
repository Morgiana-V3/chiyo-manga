import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, makeLayer, pageSchema } from '../src/shared/model'
import { newStoryboardPage, withoutStoryboardText } from '../src/shared/storyboard-page'

test('复制格框为分镜稿保留异形和读序，排除原稿、已隐藏格和锁定状态', () => {
  const source = createProject().pages[0]
  const panel = makeLayer('panel', {
    rotation: 12,
    shape: 'polygon',
    vertices: [
      [0, 0.3],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    strokeWidth: 0,
    readingOrder: 2,
    locked: true,
  })
  source.layers = [
    panel,
    makeLayer('panel', { visible: false }),
    makeLayer('image'),
    makeLayer('text'),
  ]
  const page = pageSchema.parse(newStoryboardPage(source))
  assert.notEqual(source.id, page.id)
  assert.equal(page.storyboard, true)
  assert.equal(page.layers.length, 1)
  const [copy] = page.layers
  assert.notEqual(copy.id, panel.id)
  assert.equal(copy.locked, false)
  assert.equal(copy.rotation, 12)
  assert.equal(copy.readingOrder, 2)
  assert.equal(copy.strokeWidth, 0)
  assert.deepEqual(copy.vertices, panel.vertices)
  copy.vertices![0][0] = 0.1
  assert.equal(panel.vertices![0][0], 0)
})

test('无字参考清除文字并保留原分镜和气泡', () => {
  const source = newStoryboardPage()
  source.layers = [
    makeLayer('panel'),
    makeLayer('text', { text: '旁白' }),
    makeLayer('balloon', { text: '喝点。' }),
  ]
  const clean = withoutStoryboardText(source)
  assert.deepEqual(
    clean.layers.map((l) => l.kind),
    ['panel', 'balloon'],
  )
  assert.equal(clean.layers[1].text, '')
  assert.equal(source.layers[2].text, '喝点。')
})
