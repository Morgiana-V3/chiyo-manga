import assert from 'node:assert/strict'
import test from 'node:test'

import { makeLayer, layerSchema } from '@/shared/model'
import {
  measureStandingInk,
  currentFoot,
  placementPatch,
  standingShadow,
  supportsStanding,
} from '@/shared/asset/standing-figure'

const source = { width: 96, height: 128, sha256: 'a'.repeat(64) }
const figure = () => {
  const ink = new Uint8Array(96 * 128)
  ink.fill(16)
  for (let y = 10; y < 110; y++) {
    ink.fill(255, y * 96 + 20, y * 96 + (y === 35 ? 90 : 40))
  }
  return measureStandingInk(ink, 96, 128)
}
test('伸手时按双脚范围落位，忽略透明边。缩放、换图与裁切不会留下旧的影子', () => {
  const ink = figure()
  assert.deepEqual(ink, { shoeX: 30, bounds: { x: 20, y: 10, width: 70, height: 100 } })
  const frame = makeLayer('panel', { width: 860, height: 518, x: 56, y: 121 })
  const plane = { horizon: 0.35, eyeCm: 158 }
  const feet = { heightCm: 175, footY: 0.83 }
  const patch = placementPatch({ frame, source, ink, x: 0.44, feet, plane, isShadow: true })
  const person = makeLayer('image', { ...patch, parentId: frame.id })
  const pos = currentFoot({ frame, layer: person, source, ink })
  assert.ok(Math.abs(pos.x - 0.44) < 1e-7 && Math.abs(pos.y - 0.83) < 1e-7)
  const shadow = standingShadow(person, source)
  assert.ok(shadow)
  assert.ok(Math.abs(shadow.cx + person.x - frame.x - 0.44 * frame.width) < 1e-6)
  assert.equal(standingShadow(person, { ...source, sha256: 'b'.repeat(64) }), undefined)
  assert.equal(standingShadow({ ...person, sourceCrop: [0, 0, 1, 0.7] }, source), undefined)
  assert.equal(
    standingShadow({ ...person, standing: { ...patch.standing, shadow: false } }, source),
    undefined,
  )
  assert.ok(supportsStanding(person, frame))
  assert.equal(supportsStanding({ ...person, rotation: 5 }, frame), false)
  const away = placementPatch({
    frame,
    source,
    ink,
    x: 0.6,
    feet: { ...feet, footY: 0.59 },
    plane,
    isShadow: true,
  })
  assert.ok(Math.abs(away.height / person.height - 0.5) < 1e-6)
  assert.deepEqual(layerSchema.parse(person).standing, patch.standing)
})
test('透明人物站位拒绝空图、纯底图和错位的透明通道', () => {
  assert.throws(() => measureStandingInk(new Uint8Array(0), 6, 6))
  for (const alpha of [0, 31, 255]) {
    assert.throws(() => measureStandingInk(new Uint8Array(36).fill(alpha), 6, 6))
  }
})
