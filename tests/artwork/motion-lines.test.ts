import test from 'node:test'
import assert from 'node:assert/strict'

import { defaultMotion, motionPath, motionSchema } from '@/shared/layer/motion-lines'

test('动作线在宽画格中以真实页像素定位并保留敲击留空，线尾朝向可翻转', () => {
  const s = defaultMotion()
  s.contact = [0.5, 0.5]
  s.end = [0.75, 0.5]
  s.count = 3
  s.gap = 0.25
  const lines = motionPath({ settings: s, width: 400, height: 100, weight: 4 }).split(' Z')
  assert.match(lines[1], /M 225 50 L/)
  assert.match(lines[1], /L 284 50 L/)
  s.end = [0.25, 0.5]
  assert.match(motionPath({ settings: s, width: 400, height: 100, weight: 4 }), /M 175 50 L/)
  s.end = [0.5, 0.5]
  assert.equal(motionSchema.safeParse(s).success, false)
})
test('挪动迹线使用平行笔道；旧效果无需动作参数', () => {
  const s = defaultMotion()
  s.mode = 'slide'
  s.count = 4
  s.contact = [0.5, 0.5]
  s.end = [0.75, 0.5]
  const strokes = motionPath({ settings: s, width: 200, height: 200, weight: 3 })
    .split(' Z')
    .filter((x) => x.trim())
  assert.equal(strokes.length, 4)
  for (const stroke of strokes) {
    const ns = stroke.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
    assert.ok(Math.abs(ns[1] - ns[5]) < 1e-6)
  }
  assert.equal(motionPath({ settings: s, width: 200, height: 200, weight: 0 }), '')
})
