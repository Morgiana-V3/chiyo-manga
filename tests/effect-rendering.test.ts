import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeLayer } from '../src/shared/model'
import { effectLinePath, lineSettings, toneGradient, toneTile } from '../src/shared/motion-lines'

test('速度线按给定角度平行，锥度改变端点宽度，抖动可重复', () => {
  const layer = makeLayer('effect', {
    effect: 'speed',
    width: 200,
    height: 100,
    density: 6,
    strokeWidth: 4,
    variance: 0,
    taper: 1,
  })
  const path = effectLinePath(layer)
  assert.equal(path.split('Z').length - 1, 6)
  const first = path
    .split('Z')[0]
    .slice(1)
    .split('L')
    .map((point) => point.split(' ').map(Number))
  assert.deepEqual(first[0], first.at(-1))
  assert.equal(first[2][1] - first[5][1], 4)
  assert.equal(first[3][0], 200)
  assert.equal(first[3][1], first[0][1])
  for (const angle of [-180, -90, -37, 90, 180]) {
    const angled = effectLinePath({ ...layer, angle })
    assert.equal(angled.split('Z').length - 1, 6)
    assert.doesNotMatch(angled, /NaN|Infinity/)
  }
  assert.notEqual(effectLinePath({ ...layer, taper: 0 }), path)
  const irregular = { ...layer, variance: 0.7 }
  assert.notEqual(effectLinePath(irregular), path)
  assert.equal(effectLinePath(irregular), effectLinePath({ ...irregular }))
})

test('集中线沿归一化留白边界起笔，能读取旧中心与半径及新覆盖值', () => {
  const layer = makeLayer('effect', {
    effect: 'focus',
    width: 320,
    height: 120,
    focusCenter: [0.4, 0.7],
    focusRadius: 0.15,
    variance: 0,
    taper: 1,
    density: 20,
  })
  assert.equal(lineSettings(layer).centerY, 0.7)
  for (const path of effectLinePath(layer).trim().split(/Z\s*/u).filter(Boolean)) {
    const [x, y] = path.slice(1).split('L')[0].split(' ').map(Number)
    assert.ok(Math.abs(Math.hypot(x / layer.width - 0.4, y / layer.height - 0.7) - 0.15) < 0.00001)
  }
  assert.equal(lineSettings({ ...layer, innerRadius: 0 }).innerRadius, 0)
  assert.notEqual(effectLinePath({ ...layer, centerX: 0.1, centerY: 0.2 }), effectLinePath(layer))
  assert.equal(effectLinePath({ ...layer, strokeWidth: 0 }), '')
  assert.equal(lineSettings(makeLayer('effect', { effect: 'speed' })).density, 25)
  assert.equal(lineSettings(makeLayer('effect', { effect: 'focus' })).density, 50)
})

test('圆点保留旧半径与锚点；排线覆盖率和砂目颗粒由密度决定', () => {
  const base = makeLayer('effect')
  assert.deepEqual(toneTile(base), {
    size: 10,
    center: 3,
    radius: 2,
    lineWidth: 10 * Math.PI * 0.04,
    grains: [],
  })
  const lines = toneTile({ ...base, pattern: 'lines', toneDensity: 0.25 })
  assert.ok(Math.abs(lines.lineWidth - 2.5) < 1e-10)
  const sand = toneTile({ ...base, pattern: 'sand', toneDensity: 0.4 })
  assert.equal(sand.grains.length, 64)
  assert.deepEqual(sand, toneTile({ ...base, pattern: 'sand', toneDensity: 0.4 }))
  assert.ok(
    sand.grains.every(
      ({ x, y, r }) => x >= r && y >= r && x + r <= sand.size && y + r <= sand.size,
    ),
  )
  assert.ok(new Set(sand.grains.map(({ r }) => r)).size > 32)
  assert.ok(toneTile({ ...base, pattern: 'sand', toneDensity: 0 }).grains.every(({ r }) => r === 0))
})

test('渐变矢量轴覆盖非正方形网点层的投影，支持反向和自选端点', () => {
  const layer = makeLayer('effect', { width: 240, height: 100, gradient: true })
  assert.deepEqual(toneGradient(layer), { x1: 0, y1: 50, x2: 240, y2: 50, start: 1, end: 0 })
  const reverse = toneGradient({ ...layer, gradientAngle: 180, gradientStart: 0, gradientEnd: 0.8 })
  assert.equal(reverse.x1, 240)
  assert.equal(reverse.x2, 0)
  assert.deepEqual([reverse.start, reverse.end], [0, 0.8])
  const diagonal = toneGradient({ ...layer, gradientAngle: 45 })
  assert.ok(Math.abs(diagonal.x2 - diagonal.x1 - (diagonal.y2 - diagonal.y1)) < 1e-10)
})
