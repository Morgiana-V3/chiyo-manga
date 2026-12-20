import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { ProjectStore } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import { actionSchema, createProject, makeLayer } from '@/shared/model'
import { panelVertices, validPanel } from '@/shared/panel/panel-geometry'
import {
  buildTechniqueLayers,
  canCreateTechniquePanels,
  planTechniqueEdits,
  techniquePanels,
} from '@/shared/storyboard'
import {
  storyboardTechniques,
  techniqueById,
  type StoryboardTechnique,
} from '@/shared/library/storyboard-techniques'
import { techniqueArt } from '@/shared/library/technique-art'

const workingProject = () => {
  const project = createProject()
  const page = project.pages[0]
  project.board = {
    items: [
      {
        kind: 'page',
        id: crypto.randomUUID(),
        x: 0,
        y: 0,
        z: 0,
        width: 360,
        height: 480,
        pageId: page.id,
      },
    ],
  }
  return project
}

const sample = (layout: StoryboardTechnique['layout'], count: number): StoryboardTechnique => {
  return {
    ...storyboardTechniques[0],
    id: 'sample-' + layout,
    layout,
    beats: Array.from({ length: count }, (_, i) => ({
      title: '节拍 ' + (i + 1),
      direction: '门外的脚步停在第 ' + (i + 1) + ' 级台阶。',
    })),
  }
}

test('已有一格可单独使用第三步反应，写入时保留真实步号', () => {
  const project = workingProject()
  const page = project.pages[0]
  const panel = makeLayer('panel', { name: '门口', prompt: '保持原有机位。' })
  page.layers.push(panel)
  const recipe = sample('triptych', 3)
  recipe.beats[0] = { title: '', direction: '' }
  const makeEdit = (step: number) =>
    planTechniqueEdits({
      page,
      technique: recipe,
      direction: 'ltr',
      beats: recipe.beats,
      mode: 'apply',
      startId: panel.id,
      step,
    })
  const updated = applyAction({ input: project, action: actionSchema.parse(makeEdit(3)) }).pages[0]
    .layers
  assert.equal(updated.length, 1)
  assert.equal(updated[0].name, panel.name)
  assert.deepEqual(updated[0].storyboardTechniques, [{ id: recipe.id, step: 3, title: '节拍 3' }])
  assert.ok(updated[0].prompt.startsWith(panel.prompt))
  assert.ok(!updated[0].prompt.includes('节拍 2'))
  for (const invalid of [0, 1.5, 4]) {
    assert.throws(() => makeEdit(invalid), /有效步骤/)
  }
})

test('目录中的每套技巧均可在横竖纸上生成相应的原生画格，左右读镜像且顺序稳定', () => {
  const project = workingProject()
  const page = project.pages[0]
  assert.equal(new Set(storyboardTechniques.map((t) => t.id)).size, storyboardTechniques.length)
  for (const technique of storyboardTechniques) {
    for (const [width, height, margin] of [
      [1200, 1800, 60],
      [620, 320, 16],
    ]) {
      Object.assign(page, { width, height, margin })
      const ltr = buildTechniqueLayers({
        page,
        technique,
        direction: 'ltr',
        beats: technique.beats,
      })
      const rtl = buildTechniqueLayers({
        page,
        technique,
        direction: 'rtl',
        beats: technique.beats,
      })
      assert.equal(ltr.length, technique.beats.length, technique.name)
      for (const [i, layer] of ltr.entries()) {
        assert.equal(layer.kind, 'panel')
        assert.equal(layer.text, '')
        assert.equal(layer.name, technique.beats[i].title)
        assert.equal(layer.prompt, technique.beats[i].direction)
        assert.equal(layer.readingOrder, i + 1)
        assert.deepEqual(layer.storyboardTechniques, [
          { id: technique.id, step: i + 1, title: technique.beats[i].title },
        ])
        assert.deepEqual(layer.storyboardTechniques, rtl[i].storyboardTechniques)
        assert.ok(layer.x >= 0 && layer.y >= 0)
        assert.ok(layer.x + layer.width <= width + 1e-8 && layer.y + layer.height <= height + 1e-8)
        assert.ok(Math.abs(width - layer.x - layer.width - rtl[i].x) < 1e-8)
        assert.equal(layer.y, rtl[i].y)
        assert.ok(validPanel(panelVertices(layer)) && validPanel(panelVertices(rtl[i])))
      }
    }
  }
})

test('主格、叠格、长格、留白、出血、斜框与无框实际改变画面几何和线条', () => {
  const page = workingProject().pages[0]
  const frames = (layout: StoryboardTechnique['layout'], count: number) => {
    const technique = sample(layout, count)
    return buildTechniqueLayers({ page, technique, direction: 'ltr', beats: technique.beats })
  }
  const [lead, , reveal] = frames('hero', 3)
  assert.ok(reveal.width * reveal.height > lead.width * lead.height * 2)
  const [main, inset] = frames('inset', 2)
  assert.ok(inset.x > main.x && inset.y > main.y)
  assert.ok(
    inset.x + inset.width < main.x + main.width && inset.y + inset.height < main.y + main.height,
  )
  const [long, upper, lower] = frames('vertical-span', 3)
  assert.ok(long.height > upper.height + lower.height && long.x < upper.x)
  assert.equal(upper.x, lower.x)
  const [setup, silence] = frames('pause', 2)
  assert.ok(silence.y - setup.y - setup.height > page.height * 0.12)
  assert.equal(frames('bleed', 1)[0].width, page.width)
  assert.equal(frames('borderless', 1)[0].strokeWidth, 0)
  assert.ok(frames('diagonal', 3).every((layer) => layer.shape === 'polygon'))
})

test('新图鉴按镜头顺序生成折返、遮挡、跨页、页侧全身像和平行斜格', () => {
  const project = workingProject()
  const page = project.pages[0]
  const frames = (id: string) => {
    const technique = techniqueById.get(id)!
    const action = planTechniqueEdits({
      page,
      technique,
      direction: 'ltr',
      beats: technique.beats,
      mode: 'create',
    })
    return applyAction({ input: project, action: actionSchema.parse(action) }).pages[0].layers
  }
  const [first, turn, below, end] = frames('serpentine')
  assert.ok(first.x < turn.x && below.x > end.x)
  assert.equal(turn.x, below.x)
  assert.ok(below.y > turn.y)
  const [back, front] = frames('overlap-panels')
  assert.ok(back.x < front.x && front.x < back.x + back.width)
  assert.ok(back.y < front.y && front.y < back.y + back.height)
  assert.ok(front.x + front.width > back.x + back.width)
  assert.notEqual(front.fill, 'none')
  const [wide, left, right] = frames('double-spread')
  assert.ok(wide.width > left.width + right.width && wide.height > left.height)
  assert.ok(wide.y < left.y && left.y === right.y)
  const [portrait, ...side] = frames('style-ga')
  assert.equal(portrait.strokeWidth, 0)
  assert.ok(
    side.every(
      (slot) => slot.x > portrait.x && slot.height < portrait.height && slot.strokeWidth > 0,
    ),
  )
  const strips = frames('parallel-diagonal-play')
  assert.ok(strips.every((slot) => slot.shape === 'polygon' && slot.width === strips[0].width))
  assert.ok(strips[0].y < strips[1].y && strips[1].y < strips[2].y)
  const [lineA, lineB, nextA, nextB, merge] = frames('parallel-strands-merge')
  assert.equal(lineA.x, nextA.x)
  assert.equal(lineB.x, nextB.x)
  assert.ok(merge.y > nextA.y && merge.width > lineA.width + lineB.width)
})

test('跨页案例经画布导入后保留原图和节点的宽高比', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-spread-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const technique = techniqueById.get('double-spread')!
  const path = join(process.cwd(), 'src/renderer/public/reference', techniqueArt[technique.id].file)
  await store.importBoardImages({
    paths: [{ path, name: technique.name, provenance: '分镜资料库 · ' + technique.name }],
    x: 50,
    y: 80,
  })
  const node = store.project.board?.items.find((item) => item.kind === 'image')
  assert.ok(node && node.kind === 'image')
  const asset = store.project.assets.find((item) => item.id === node.assetId)
  assert.ok(asset)
  assert.deepEqual([asset.width, asset.height], [1216, 832])
  assert.equal(node.width / node.height, asset.width / asset.height)
  assert.deepEqual([node.x, node.y], [50, 80])
})

test('保留剧本的空页通过书稿事务生成画格、撤销、重做、重开，并拒绝旧版本写入', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-storyboard-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const runtime = { root, dataDirectory: root, mode: 'test' as const, mcpConfig: '' }
  const store = new ProjectStore(root, runtime)
  store.project = workingProject()
  const page = store.project.pages[0]
  page.story = '阿禾：再等等。'
  const technique = sample('hero', 3)
  const plan = planTechniqueEdits({
    page,
    technique,
    direction: 'rtl',
    beats: technique.beats,
    mode: 'create',
  })
  const change = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  assert.ok(canCreateTechniquePanels(page))
  change(plan)
  const created = store.project.pages[0].layers
  assert.equal(created.length, 3)
  assert.equal(store.project.pages[0].story, page.story)
  assert.deepEqual(created[2].storyboardTechniques, [
    { id: technique.id, step: 3, title: technique.beats[2].title },
  ])
  assert.throws(
    () => store.execute({ input: plan, expectedRevision: 0, operationId: crypto.randomUUID() }),
    /版本|修订|变化/,
  )
  change({ type: 'history.undo' })
  assert.equal(store.project.pages[0].layers.length, 0)
  assert.equal(store.project.pages[0].story, page.story)
  change({ type: 'history.redo' })
  assert.deepEqual(store.project.pages[0].layers, created)
  const restored = new ProjectStore(root, runtime)
  assert.deepEqual(restored.project.pages[0].layers, created)
  assert.ok(!canCreateTechniquePanels(restored.project.pages[0]))
})

test('已有格按读序与方向追加动作说明，保留格框和原稿，锁定时整批回退', () => {
  const project = workingProject()
  const page = project.pages[0]
  const explicit = makeLayer('panel', { x: 430, y: 400, readingOrder: 1 })
  const left = makeLayer('panel', { x: 20, y: 40, prompt: '保留作者给的调度。', notes: '原有便签' })
  const folder = makeLayer('group')
  const right = makeLayer('panel', { x: 460, y: 44, folderId: folder.id })
  const word = makeLayer('balloon', { parentId: left.id, text: '等我' })
  const hidden = makeLayer('group', { visible: false })
  const transparent = makeLayer('group', { opacity: 0 })
  const draft = makeLayer('panel', { draft: true, readingOrder: 2 })
  page.layers.push(
    left,
    word,
    folder,
    right,
    explicit,
    hidden,
    makeLayer('panel', { folderId: hidden.id, readingOrder: 2 }),
    transparent,
    makeLayer('panel', { folderId: transparent.id, readingOrder: 2 }),
    draft,
  )
  assert.deepEqual(
    techniquePanels(page, 'rtl').map((l) => l.id),
    [explicit.id, draft.id, right.id, left.id],
  )
  assert.deepEqual(
    techniquePanels(page, 'ltr').map((l) => l.id),
    [explicit.id, draft.id, left.id, right.id],
  )
  const technique = sample('pair', 2)
  const plan = () => {
    return planTechniqueEdits({
      page,
      technique,
      direction: 'ltr',
      beats: technique.beats,
      mode: 'apply',
      startId: left.id,
    })
  }
  const action = actionSchema.parse(plan())
  const applied = applyAction({ input: project, action })
  const changed = applied.pages[0].layers.find((l) => l.id === left.id)!
  assert.deepEqual(changed, {
    ...left,
    prompt: left.prompt + '\n\n' + technique.beats[0].title + '：' + technique.beats[0].direction,
    storyboardTechniques: [{ id: technique.id, step: 1, title: technique.beats[0].title }],
  })
  assert.deepEqual(
    applied.pages[0].layers.find((l) => l.id === word.id),
    word,
  )
  const repeated = planTechniqueEdits({
    page: applied.pages[0],
    technique,
    direction: 'ltr',
    beats: technique.beats,
    mode: 'apply',
    startId: left.id,
  })
  assert.deepEqual(
    applyAction({ input: applied, action: repeated }).pages[0].layers,
    applied.pages[0].layers,
  )
  const closeup = sample('single', 1)
  const stacked = applyAction({
    input: applied,
    action: planTechniqueEdits({
      page: applied.pages[0],
      technique: closeup,
      direction: 'ltr',
      beats: closeup.beats,
      mode: 'apply',
      startId: right.id,
    }),
  })
  // 再次应用同一技巧时，应显示新步骤并复用已有标记。
  const shifted = applyAction({
    input: stacked,
    action: planTechniqueEdits({
      page: stacked.pages[0],
      technique,
      direction: 'rtl',
      beats: technique.beats,
      mode: 'apply',
      startId: right.id,
    }),
  })
  assert.deepEqual(shifted.pages[0].layers.find((l) => l.id === right.id)?.storyboardTechniques, [
    { id: closeup.id, step: 1, title: closeup.beats[0].title },
    { id: technique.id, step: 1, title: technique.beats[0].title },
  ])
  folder.locked = true
  assert.throws(plan, /锁定/)
  assert.throws(() => applyAction({ input: project, action }), /锁/)
  assert.equal(left.prompt, '保留作者给的调度。')
  assert.throws(
    () =>
      planTechniqueEdits({
        page,
        technique,
        direction: 'ltr',
        beats: technique.beats,
        mode: 'apply',
        startId: right.id,
      }),
    /数量不足/,
  )
  assert.throws(
    () =>
      planTechniqueEdits({
        page,
        technique,
        direction: 'ltr',
        beats: technique.beats,
        mode: 'apply',
        startId: word.id,
      }),
    /起始/,
  )
  assert.throws(
    () =>
      planTechniqueEdits({
        page,
        technique,
        direction: 'ltr',
        beats: technique.beats,
        mode: 'create',
      }),
    /已有画面/,
  )
  page.adopted = false
  assert.ok(techniquePanels(page, 'ltr').includes(draft))
  assert.ok(canCreateTechniquePanels({ ...page, layers: [] }))
  assert.doesNotThrow(() =>
    planTechniqueEdits({
      page,
      technique: closeup,
      direction: 'ltr',
      beats: closeup.beats,
      mode: 'apply',
      startId: draft.id,
    }),
  )
})
