import test from 'node:test'
import assert from 'node:assert/strict'
import { makeLayer } from '../src/shared/model'
import { artworkLayers } from '../src/shared/layers'
test('画格取样保留多个墨稿层和已采用贴片，草稿和字层能分别排除', () => {
  const panel = makeLayer('panel')
  const ink = makeLayer('image', { parentId: panel.id })
  const patch = makeLayer('image', { parentId: panel.id })
  const folder = makeLayer('group', { draft: true })
  const draft = makeLayer('image', { folderId: folder.id })
  const speech = makeLayer('balloon')
  const sound = makeLayer('text')
  const layers = [panel, ink, patch, folder, draft, speech, sound]
  assert.deepEqual(artworkLayers(layers, 'sample-art'), [panel, ink, patch])
  assert.deepEqual(artworkLayers(layers, 'sample-final'), artworkLayers(layers, 'final'))
  assert.equal(artworkLayers(layers, 'visible'), layers)
})
