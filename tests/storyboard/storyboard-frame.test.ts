import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cameraSetup,
  cameraView,
  initialLens,
  type CameraScene,
} from '@/shared/camera/camera-stage'
import { bindStage, packStage, placeStage } from '@/shared/stage/stage-model'
import { subjectColor } from '@/shared/blocking/scene-orientation'
import { renderStoryboardFrame } from '@/shared/storyboard'

const colors = (pixels: Uint8ClampedArray) => {
  const result = new Set<number>()
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]) {
      result.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2])
    }
  }
  return result
}

test('分镜按每格独立画幅重新取景，同一镜头复用时不改变原机位或人物颜色', () => {
  const scene = { ...cameraSetup('dialogue'), lens: initialLens() }
  const before = structuredClone(scene)
  for (const [width, height] of [
    [480, 196],
    [186, 480],
  ]) {
    const result = renderStoryboardFrame({
      scene,
      aspect: width / height,
      edge: 480,
      isSubjectsOnly: false,
    })
    assert.deepEqual([result.width, result.height], [width, height])
    const palette = colors(result.pixels)
    for (const slot of [1, 2]) {
      assert.ok(palette.has(parseInt(subjectColor(slot - 1).slice(1), 16)))
    }
    assert.ok(palette.has(0xf6f6f6))
    assert.ok(result.pixels.every((value, i) => i % 4 !== 3 || value === 255))
  }
  assert.deepEqual(scene, before)
  assert.equal(cameraView(scene).ratio, 16 / 9)
})

test('只显示人物时先隐藏遮挡的灰模和道具，保留原镜头的取景和透明底', () => {
  const wall = packStage('前景墙', [-4, 0, 0.5, 4, 0, 0.5, 0, 5, 0.5], [0, 1, 2])
  const scene: CameraScene = {
    ...cameraSetup('single'),
    lens: { ...initialLens(), fixed: { x: 0, y: 0.86, z: 3 } },
    stage: placeStage(wall),
    obstacles: [
      { id: 1, name: '桌', kind: 'table', x: 0.45, y: 0.6, width: 0.1, height: 0.1, heightCm: 75 },
    ],
  }
  const shot = bindStage(scene, { stageModels: [wall] })
  const full = renderStoryboardFrame({ scene: shot, aspect: 1, edge: 200, isSubjectsOnly: false })
  const cast = renderStoryboardFrame({ scene: shot, aspect: 1, edge: 200, isSubjectsOnly: true })
  assert.ok(colors(full.pixels).size > 2)
  assert.ok(!colors(full.pixels).has(parseInt(subjectColor(0).slice(1), 16)))
  assert.ok(colors(cast.pixels).has(parseInt(subjectColor(0).slice(1), 16)))
  assert.equal(cast.pixels[3], 0)
  const actorOnly = renderStoryboardFrame({
    scene: { ...scene, stage: undefined, obstacles: [] },
    aspect: 1,
    edge: 200,
    isSubjectsOnly: true,
  })
  assert.deepEqual(cast.pixels, actorOnly.pixels)
})
