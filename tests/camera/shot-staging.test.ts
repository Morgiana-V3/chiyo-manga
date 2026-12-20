import assert from 'node:assert/strict'
import test from 'node:test'

import {
  naiV5RecipeSchema,
  nextShotRecipe,
  shotPrompt,
  needsPanelDescription,
  panelInkStyle,
} from '@/shared/board/element'
import { cameraInstruction, cameraName, continueAction } from '@/shared/camera/shot-camera'
import { assetSchema, createProject, makeLayer, publicationPages } from '@/shared/model'
import { readingWindow, readingPanels } from '@/shared/panel/panel-order'
import { techniqueById } from '@/shared/library/storyboard-techniques'
import { buildTechniqueLayers } from '@/shared/storyboard'
import { techniqueArt } from '@/shared/library/technique-art'
import { letteringHalo } from '@/shared/lettering/manga-fonts'
import { readerOutlines, siblingOutlines, adjacentLettering } from '@/shared/book/reader-frames'
import {
  stagePair,
  shotNeighbors,
  shotFraming,
  continuityNote,
  shotInFrame,
} from '@/renderer/src/service/camera'

const staged = () => {
  return naiV5RecipeSchema.parse({
    prompt: 'waiting for the bell',
    camera: { framing: 'wide', view: 'high' },
    seriesPrompt: 'ink',
    subjects: [
      { prompt: 'girl', negative: 'glasses', center: [0.73, 0.41] },
      { prompt: 'rabbit', negative: 'hat', center: [0.19, 0.52] },
    ],
  })
}

test('镜头参数进入实际画面提示，不污染全篇风格或角色描述，也不能单独启动计费', () => {
  const recipe = staged()
  const instruction = cameraInstruction(recipe.camera)
  assert.match(instruction, /wide establishing.*high angle/)
  assert.equal(shotPrompt(recipe), 'ink\n\n' + instruction + '\n\nwaiting for the bell')
  assert.equal(cameraName(recipe.camera), '远景 · 俯拍')
  assert.equal(cameraName({ view: 'shoulder' }), '过肩')
  assert.equal(
    shotPrompt(naiV5RecipeSchema.parse({ prompt: ' original prompt ' })),
    ' original prompt ',
  )
  assert.throws(() => naiV5RecipeSchema.parse({ camera: { framing: 'unavailable' } }))
  assert(
    needsPanelDescription(
      naiV5RecipeSchema.parse({ seriesPrompt: panelInkStyle, prompt: '', camera: recipe.camera }),
    ),
  )
  const next = nextShotRecipe({ source: recipe })
  assert.equal(next.camera, undefined)
  assert(!next.subjects.some((s) => s.center))
  const match = nextShotRecipe({ source: recipe, isPositionPreserved: true })
  assert.deepEqual(match.camera, recipe.camera)
  assert.deepEqual(match.subjects, recipe.subjects)
  assert.equal(match.prompt, '')
  assert.notEqual(match.camera, recipe.camera)
})
test('错位和面对面保留人物与左右关系，反向两次可复原，非双人保持原状', () => {
  const { subjects } = staged()
  const original = structuredClone(subjects)
  const reverse = stagePair(subjects, 'reverse')
  assert.deepEqual(
    reverse.map((s) => s.center),
    [
      [0.27, 0.41],
      [0.81, 0.52],
    ],
  )
  assert.deepEqual(stagePair(reverse, 'reverse'), subjects)
  for (const layout of ['opposite', 'stagger'] as const) {
    const made = stagePair(subjects, layout)
    assert.deepEqual(
      made.map(({ prompt, negative }) => [prompt, negative]),
      [
        ['girl', 'glasses'],
        ['rabbit', 'hat'],
      ],
    )
    assert(made[0].center![0] > made[1].center![0])
    assert.equal(made[0].center![1] === made[1].center![1], layout === 'opposite')
  }
  assert.deepEqual(subjects, original)
  const solo = subjects.slice(0, 1)
  assert.equal(stagePair(solo, 'stagger'), solo)
})
test('重复提醒仅比较配方，换机位或调开站位就消失；裁切提示分清方向和尺寸', () => {
  const a = staged()
  assert.match(continuityNote(a, staged()), /描述相同/)
  const movement = { ...staged(), prompt: 'turning around' }
  assert.match(continuityNote(a, movement), /停顿可以保留/)
  assert.equal(continuityNote(a, { ...movement, camera: { ...movement.camera, view: 'low' } }), '')
  assert.equal(
    continuityNote(a, { ...movement, subjects: stagePair(movement.subjects, 'reverse') }),
    '',
  )
  assert.equal(continuityNote(undefined, a), '')
  const wide = makeLayer('panel', { width: 960, height: 400 })
  assert.deepEqual(shotFraming(wide, 1024, 1024), {
    lost: 58,
    edges: '上下',
    size: { width: 1536, height: 640 },
  })
  assert.equal(shotFraming(wide, 1536, 640), undefined)
  assert.equal(shotFraming(wide, NaN, 320), undefined)
  const tall = makeLayer('panel', { width: 400, height: 960 })
  assert.equal(shotFraming(tall, 1408, 704)?.edges, '左右')
})

test('试读和配方共用采纳顺序，整页插画占一站，跨页后标号正确，备选页不会串入正文', () => {
  const project = createProject('读序')
  const page = project.pages[0]
  const left = makeLayer('panel', { x: 60, y: 130, width: 430, height: 530 })
  const right = makeLayer('panel', { x: 560, y: 130, width: 430, height: 530 })
  page.layers = [left, right]
  const variant = { ...page, id: crypto.randomUUID(), adopted: false, layers: [makeLayer('panel')] }
  const spread = { ...page, id: crypto.randomUUID(), spread: true, layers: [] }
  const final = { ...page, id: crypto.randomUUID(), layers: [makeLayer('panel')] }
  project.pages.push(variant, spread, final)
  const pages = publicationPages(project)
  const row = readingWindow({ pages, pageId: page.id, frameId: left.id, direction: 'rtl' })!
  assert.equal(row.previous?.panel?.id, right.id)
  assert.equal(row.next?.page.id, spread.id)
  assert.equal(row.next?.panel, undefined)
  assert.equal(row.next?.end, 3)
  const ltr = readingWindow({ pages, pageId: page.id, frameId: left.id, direction: 'ltr' })!
  assert.equal(ltr.previous, undefined)
  assert.equal(ltr.next?.panel?.id, right.id)
  assert.equal(
    readingWindow({ pages, pageId: variant.id, frameId: undefined, direction: 'rtl' }),
    undefined,
  )
  assert.equal(
    readingWindow({ pages, pageId: page.id, frameId: variant.layers[0].id, direction: 'rtl' }),
    undefined,
  )
  const across = readingWindow({ pages, pageId: spread.id, frameId: undefined, direction: 'rtl' })!
  assert.equal(across.previous?.panel?.id, left.id)
  assert.equal(across.next?.start, 4)
  assert.equal(
    shotNeighbors({ project, page: final, panel: final.layers[0] })!.previous?.position,
    'P2–3 · 整页',
  )
  assert.match(
    shotNeighbors({ project, page: final, panel: final.layers[0] })!.current.position,
    /P4/,
  )
  assert.equal(shotNeighbors({ project, page: variant, panel: variant.layers[0] })!.next, undefined)
  assert.equal(
    shotNeighbors({ project, page: variant, panel: variant.layers[0] })!.previous,
    undefined,
  )
  right.visible = false
  assert.equal(shotNeighbors({ project, page, panel: right }), undefined)
})
test('入格对照只在副本合成候选，正文气泡仍在上方，缺图时维持原页', () => {
  const p = createProject('候选')
  const page = p.pages[0]
  const panel = makeLayer('panel', { width: 720, height: 420 })
  const words = makeLayer('balloon', { parentId: panel.id })
  page.layers = [panel, words]
  const asset = assetSchema.parse({
    id: crypto.randomUUID(),
    familyId: crypto.randomUUID(),
    kind: 'artwork',
    name: '候选',
    sourceName: 'candidate.png',
    width: 1088,
    height: 960,
    sha256: 'c'.repeat(64),
    createdAt: '',
  })
  p.assets.push(asset)
  const preview = shotInFrame({ project: p, page, panel, candidate: asset.id })
  assert.deepEqual(
    preview.layers.map((l) => l.kind),
    ['panel', 'image', 'balloon'],
  )
  assert.equal(preview.layers[1].assetId, asset.id)
  assert.equal(preview.layers[1].parentId, panel.id)
  assert.equal(shotInFrame({ project: p, page, panel, candidate: 'missing' }), page)
  assert.equal(page.layers.length, 2)
})
test('斜格取景保留自己的破框对白，隐藏邻格的越线对白，无字取景只留画稿', () => {
  const p = createProject('斜格')
  const page = p.pages[0]
  const panel = makeLayer('panel', {
    x: 100,
    y: 100,
    width: 500,
    height: 300,
    shape: 'polygon',
    vertices: [
      [0, 0],
      [1, 0],
      [1, 0.75],
      [0, 1],
    ],
  })
  const below = makeLayer('panel', { x: 100, y: 428, width: 500, height: 300 })
  const own = makeLayer('balloon', {
    parentId: panel.id,
    x: 350,
    y: 46,
    width: 124,
    height: 160,
    breakout: true,
  })
  const other = makeLayer('balloon', {
    parentId: below.id,
    x: 140,
    y: 320,
    width: 134,
    height: 220,
    breakout: true,
  })
  page.layers = [panel, below, own, other]
  const art = readerOutlines({ page, frame: panel, isArtOnly: true })
  const ink = readerOutlines({ page, frame: panel })
  assert.equal(art.length, 1)
  assert.deepEqual(art[0].points[2], [600, 325])
  assert(ink.length > art.length)
  assert(ink.some((t) => t.points.some(([, y]) => y < 100)))
  assert(!ink.some((t) => t.points.some(([, y]) => y > 400)))
  assert.equal(adjacentLettering(panel, own), false)
  assert.equal(adjacentLettering(panel, other), true)
  assert(siblingOutlines(page, panel).length)
  other.visible = false
  assert.equal(siblingOutlines(page, panel).length, 0)
  assert.equal(letteringHalo('#ffffff'), '#171717')
  assert.equal(letteringHalo('#171717'), '#ffffff')
  assert.equal(letteringHalo('none'), undefined)
})

test('案例裁区在原图之内，五格三版强弱位置和两种读向一致，四格试排保留原始步号', () => {
  for (const art of Object.values(techniqueArt)) {
    if (!art.compare) {
      continue
    }
    const { width, height, variants } = art.compare
    for (const v of variants) {
      const [l, t, r, b] = v.rect
      assert(l >= 0 && r <= width && t >= 0 && b <= height && r > l && b > t)
      assert(v.note.trim() && v.label.trim())
    }
  }
  const page = createProject().pages[0]
  for (const id of ['wide-panel-placement', 'dialogue-pauses']) {
    const entry = techniqueById.get(id)!
    const choices = techniqueArt[id].compare!.variants
    for (const [i, opt] of choices.entries()) {
      const trial = opt.trial!
      const beats = trial.steps?.map((n) => entry.beats[n - 1]) ?? entry.beats
      const pick = { ...entry, layout: trial.layout, beats, sourceSteps: trial.steps }
      const ltr = buildTechniqueLayers({ page, technique: pick, direction: 'ltr', beats })
      const rtl = buildTechniqueLayers({ page, technique: pick, direction: 'rtl', beats })
      if (id === 'wide-panel-placement') {
        assert.equal(rtl.length, 5)
        assert.equal(
          rtl.findIndex((l) => l.width === page.width - 2 * page.margin),
          2 * i,
        )
      } else {
        assert.equal(rtl.length, i === 0 ? 4 : 6)
      }
      assert.deepEqual(
        readingPanels({ ...page, layers: rtl }, 'rtl').map((l) => l.name),
        beats.map((b) => b.title),
      )
      for (const [j, l] of rtl.entries()) {
        assert(Math.abs(l.x + ltr[j].x + l.width - page.width) < 0.01)
        assert.equal(l.storyboardTechniques?.[0].step, trial.steps?.[j] ?? j + 1)
      }
    }
  }
})

test('动作分解保留读者看到的方向，建议可以跳过，不改原稿和普通自动构图', () => {
  const move = naiV5RecipeSchema.parse({ ...staged(), camera: { beat: 'travel', travel: 'left' } })
  const before = structuredClone(move)
  const contact = continueAction(move.camera)
  assert.equal(cameraName(contact), '细节 · 接触 · 向左')
  assert.equal(continueAction({ beat: 'reaction' }), undefined)
  assert.equal(continueAction({ beat: 'result', travel: 'left' })?.travel, undefined)
  assert.match(shotPrompt(move), /decisive moving pose.*right to left/)
  assert.match(shotPrompt({ ...move, camera: contact }), /point of contact/)
  assert.doesNotMatch(shotPrompt(nextShotRecipe({ source: move })), /right to left/)
  assert.deepEqual(nextShotRecipe({ source: move, isPositionPreserved: true }).camera, move.camera)
  assert.deepEqual(move, before)
  assert.throws(() => naiV5RecipeSchema.parse({ camera: { beat: 'auto' } }))
  assert.equal(
    needsPanelDescription(
      naiV5RecipeSchema.parse({ prompt: '', seriesPrompt: panelInkStyle, camera: contact }),
    ),
    true,
  )
})

test('相邻格换向或重复接触才提醒，重新交代位置、反应镜头与单纯推进不误报', () => {
  const a = naiV5RecipeSchema.parse({ ...staged(), camera: { beat: 'travel', travel: 'right' } })
  const b = naiV5RecipeSchema.parse({
    ...staged(),
    camera: { beat: 'contact', travel: 'left', framing: 'close' },
  })
  assert.match(continuityNote(a, b), /上格到本格.*向右.*向左/)
  assert.match(continuityNote(undefined, a, b), /本格到下格/)
  assert.match(continuityNote(b, b), /连续两格/)
  for (const beat of ['reaction', 'setup'] as const) {
    assert.equal(continuityNote(a, { ...b, camera: { beat, travel: 'left' } }), '')
  }
  assert.equal(continuityNote(a, { ...b, camera: continueAction(a.camera) }), '')
})
