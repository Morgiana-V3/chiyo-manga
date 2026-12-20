import assert from 'node:assert/strict'
import test from 'node:test'

import { naiV5RecipeSchema, nextShotRecipe } from '@/shared/board/element'
import { naiV5Service } from '@/main/module/generation'
import {
  standingProjection,
  groundPlaneSchema,
  standAt,
  standingLayer,
  stagedSubjects,
} from '@/shared/asset/standing-guide'
import { stagePair } from '@/renderer/src/service/camera'

const plane = { horizon: 0.4, eyeCm: 150 }
const near = { footY: 0.9, heightCm: 150 }
const far = { footY: 0.65, heightCm: 150 }

test('平地上相同身高随脚底接近地平线等比缩短，头顶越界时保留估算值', () => {
  assert.deepEqual(standingProjection(plane, near), {
    top: 0.4,
    bottom: 0.9,
    height: 0.5,
    middle: 0.65,
    center: 0.65,
  })
  assert.equal(standingProjection(plane, far).height, 0.25)
  const tall = standingProjection(plane, { ...near, heightCm: 186 })
  assert.equal(tall.height / 0.5, 186 / 150)
  assert.equal(standingProjection(plane, { ...far, footY: 0.1 }).bottom, plane.horizon + 0.02)
  assert.throws(() => groundPlaneSchema.parse({ ...plane, eyeCm: 0 }))
  const crop = standingProjection({ horizon: 0, eyeCm: 60 }, near)
  assert(crop.top < 0 && crop.center === 0)
})
test('落地以角色可见区域为准，透明留白不计入身高，画格缩放前后脚点一致', () => {
  const panel = { x: 88, y: 379, width: 1024, height: 500 }
  const source = { width: 768, height: 1344 }
  const ink = { x: 250, y: 37, width: 284, height: 1280 }
  const box = standingLayer({ frame: panel, source, ink, x: 0.75, feet: near, plane })
  const factor = box.width / source.width
  assert.equal(factor, box.height / source.height)
  assert.equal(box.y + (ink.y + ink.height) * factor, panel.y + near.footY * panel.height)
  assert.equal(box.x + (ink.x + ink.width / 2) * factor, panel.x + panel.width * 0.75)
  assert.equal(factor * ink.height, panel.height * 0.5)
  assert.throws(() =>
    standingLayer({ frame: panel, source, ink: { ...ink, height: 1555 }, x: 0, feet: near, plane }),
  )
})
test('V5 请求使用重算的中心与身高提示，未站立的角色、台词和原设定不变', async () => {
  const recipe = naiV5RecipeSchema.parse({
    plane,
    subjects: [
      { prompt: 'hero, Text: More!', center: [0.8, 0.57], footing: near },
      { prompt: 'on the stairs', center: [0.23, 0.41] },
    ],
  })
  const before = structuredClone(recipe)
  const response = await naiV5Service.preparePayload({ recipe, sources: { references: [] } })
  const p = response.parameters.v4_prompt
  const caps = p.caption.char_captions
  assert.equal(p.use_coords, true)
  assert.deepEqual(caps[0].centers, [{ x: 0.8, y: 0.65 }])
  assert.deepEqual(
    response.parameters.v4_negative_prompt.caption.char_captions[0].centers,
    caps[0].centers,
  )
  assert.match(caps[0].char_caption, /hero, standing.*150 cm.*50%.*90%.*Text: More!$/)
  assert.equal(caps[1].char_caption, 'on the stairs')
  assert.deepEqual(recipe, before)
  const mirrored = stagePair(recipe.subjects, 'reverse')
  assert.deepEqual(stagedSubjects(mirrored, plane)[0].center, [0.2, 0.65])
  assert.equal(nextShotRecipe({ source: recipe }).plane, undefined)
  assert.equal(nextShotRecipe({ source: recipe }).subjects[0].footing, undefined)
  assert.deepEqual(nextShotRecipe({ source: recipe, isPositionPreserved: true }).plane, plane)
  const auto = naiV5RecipeSchema.parse({ subjects: [{ prompt: 'test' }] })
  assert.equal(
    (await naiV5Service.preparePayload({ recipe: auto, sources: { references: [] } })).parameters
      .v4_prompt.use_coords,
    false,
  )
  const actor = standAt({ actor: auto.subjects[0], plane, x: 0.85, feet: far })
  assert.deepEqual(actor.center, [0.85, 0.525])
  assert(!auto.subjects[0].center)
})
