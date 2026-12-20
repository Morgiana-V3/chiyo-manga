import assert from 'node:assert/strict'
import test from 'node:test'

import { storyboardPorts } from '@/renderer/src/service/storyboard-ports'
import { createProject, makeLayer } from '@/shared/model'

test('镜头拖线按格内命中，遵循页面缩放、斜格、留白和格序', () => {
  const page = createProject().pages[0]
  page.width = 1000
  page.height = 1000
  const left = makeLayer('panel', { x: 0, y: 0, width: 450, height: 1000, strokeWidth: 0 })
  const right = makeLayer('panel', {
    x: 500,
    y: 0,
    width: 500,
    height: 1000,
    shape: 'polygon',
    vertices: [
      [0.5, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  })
  page.layers = [left, right]
  const card = {
    kind: 'page' as const,
    id: 'a',
    pageId: page.id,
    x: 50,
    y: 100,
    width: 700,
    height: 500,
    z: 1,
    title: '分镜',
    locked: false,
  }
  const { at } = storyboardPorts({ target: card, page, box: card, direction: 'rtl' })
  assert.equal(at([60, 105]), undefined)
  assert.equal(at([175, 250])?.rank, 2)
  assert.equal(at([390, 250]), undefined)
  assert.equal(at([420, 110]), undefined)
  assert.equal(at([420, 590])?.rank, 1)
})

test('隐藏插格跳过，锁定插格阻止穿透，支持旋转', () => {
  const page = createProject().pages[0]
  const main = makeLayer('panel', { x: 0, y: 0, width: 400, height: 400 })
  const inset = makeLayer('panel', {
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    rotation: 90,
    locked: true,
  })
  page.layers = [main, inset]
  const card = {
    kind: 'page' as const,
    id: 'a',
    pageId: page.id,
    x: 0,
    y: 0,
    width: page.width,
    height: page.height,
    z: 1,
    title: '分镜',
    locked: false,
  }
  const { at } = storyboardPorts({ target: card, page, box: card, direction: 'ltr' })
  assert.equal(at([110, 150])?.panel.id, main.id)
  assert.equal(at([200, 60])?.panel.id, inset.id)
  assert.equal(at([200, 60])?.locked, true)
  inset.visible = false
  assert.equal(
    storyboardPorts({ target: card, page, box: card, direction: 'ltr' }).at([200, 60])?.panel.id,
    main.id,
  )
})
