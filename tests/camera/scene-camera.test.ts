import test from 'node:test'
import assert from 'node:assert/strict'

import { sceneWindow } from '@/shared/blocking/scene-camera'

test('场景铺满目标画格，变换景别和贴边取景不会读出底图范围', () => {
  const source = { width: 1200, height: 600 }
  const camera = { assetId: crypto.randomUUID(), focus: [0.5, 0.5] as [number, number], zoom: 1 }
  assert.deepEqual(sceneWindow(source, { width: 300, height: 600 }, camera), {
    left: 450,
    top: 0,
    width: 300,
    height: 600,
  })
  assert.deepEqual(
    sceneWindow(source, { width: 600, height: 300 }, { ...camera, focus: [0, 1], zoom: 2 }),
    { left: 0, top: 300, width: 600, height: 300 },
  )
  assert.deepEqual(
    sceneWindow(source, { width: 600, height: 600 }, { ...camera, focus: [1, 0], zoom: 3 }),
    { left: 1000, top: 0, width: 200, height: 200 },
  )
})
