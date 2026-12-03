import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { techniqueArt } from '../src/shared/technique-art'
import { storyboardTechniques } from '../src/shared/storyboard-techniques'

test('资料库每条技法都有独立的离线案例，分步图与可写入的步骤对应', () => {
  assert.deepEqual(
    Object.keys(techniqueArt).sort(),
    storyboardTechniques.map((item) => item.id).sort(),
  )
  const root = join(process.cwd(), 'src/renderer/public/reference')
  const pages = new Set<string>()
  for (const entry of storyboardTechniques) {
    const { file, steps, caption } = techniqueArt[entry.id]
    assert.ok(caption.trim(), entry.name)
    assert.equal(pages.has(file), false, entry.name)
    pages.add(file)
    if (steps) assert.equal(steps.length, entry.beats.length, entry.name)
    for (const image of [file, ...(steps ?? [])]) {
      assert.match(image, /^[a-z0-9-]+\.webp$/)
      assert.ok(existsSync(join(root, image)), image)
    }
  }
})
