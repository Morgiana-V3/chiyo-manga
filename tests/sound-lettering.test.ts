import { makeLayer } from '../src/shared/model'
import { fitSoundBounds } from '../src/shared/sound-lettering'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultSoundCurve,
  soundGlyphs,
  soundUnits,
  validSoundText,
  soundCurveSchema,
} from '../src/shared/sound-lettering'
test('拟声字按曲线弧长排版并保留组合字符，缩放容器后仍然对齐端点', () => {
  const curve = defaultSoundCurve()
  curve.points = [
    [1, 0.8],
    [0.7, 0.05],
    [0.05, 0.5],
  ]
  curve.endSize = 0.5
  curve.endOpacity = 0.25
  const l = { text: '哈👩‍🎨哈', fontSize: 40, width: 260, height: 120 }
  const chars = soundGlyphs(l, curve)
  assert.deepEqual(
    chars.map((c) => c.char),
    ['哈', '👩‍🎨', '哈'],
  )
  assert.equal(chars[0].x, 260)
  assert.equal(chars[2].x, 13)
  assert.equal(chars[2].size, 20)
  assert.equal(chars[2].opacity, 0.25)
  assert.ok(chars.every((c) => Math.abs(c.angle) <= 90))
  assert.ok(chars[1].y < 60)
  const resized = soundGlyphs({ ...l, width: 520, height: 240 }, curve)
  assert.equal(resized[1].x, 2 * chars[1].x)
  assert.equal(resized[1].y, 2 * chars[1].y)
  assert.ok(!validSoundText('哈\n哈') && !validSoundText('哈'.repeat(97)))
  assert.ok(validSoundText('哈'.repeat(96)))
  assert.deepEqual(soundUnits('a\u0301'), ['a\u0301'])
  assert.equal(
    soundCurveSchema.safeParse({
      ...curve,
      points: [
        [0, 0],
        [1, 1],
        [0, 0],
      ],
    }).success,
    false,
  )
})
test('单字居中，直立字形不随切线旋转', () => {
  const curve = defaultSoundCurve()
  curve.points = [
    [0, 0.5],
    [0.5, 0.5],
    [1, 0.5],
  ]
  curve.tangent = false
  const glyph = soundGlyphs({ text: '蝉', width: 200, height: 80, fontSize: 30 }, curve)[0]
  assert.deepEqual(glyph, { char: '蝉', x: 100, y: 40, size: 30, opacity: 1, angle: 0 })
})

test('直接在旋转画格中排字，收紧文字选框后印刷字心和方向不动', () => {
  const c = defaultSoundCurve()
  c.points = [
    [0.32, 0.5],
    [0.4, 0.42],
    [0.54, 0.55],
  ]
  const l = makeLayer('text', {
    text: '哈哈哈',
    x: 91,
    y: 37,
    width: 850,
    height: 380,
    rotation: 38,
    fontSize: 26,
    soundCurve: c,
  })
  const fitted = fitSoundBounds(l)
  assert.ok(fitted.width < l.width && fitted.height < l.height)
  const position = (layer: typeof l) =>
    soundGlyphs(layer, layer.soundCurve!).map((g) => {
      const angle = (layer.rotation * Math.PI) / 180
      const x = g.x - layer.width / 2
      const y = g.y - layer.height / 2
      return [
        layer.x + layer.width / 2 + x * Math.cos(angle) - y * Math.sin(angle),
        layer.y + layer.height / 2 + x * Math.sin(angle) + y * Math.cos(angle),
        g.angle,
      ]
    })
  const before = position(l)
  const after = position(fitted)
  before.forEach((g, i) => g.forEach((v, j) => assert.ok(Math.abs(v - after[i][j]) < 1e-8)))
})
