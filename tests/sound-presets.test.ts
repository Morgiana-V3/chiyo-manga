import assert from 'node:assert/strict'
import test from 'node:test'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createProject, layerSchema, makeLayer } from '../src/shared/model'
import { layerPaperPoint } from '../src/shared/panel-geometry'
import { glyphFootprint } from '../src/shared/preflight'
import { layoutText } from '../src/shared/text-layout'
import {
  defaultSoundCurve,
  soundCorners,
  soundCurveSchema,
  soundGlyphs,
  soundMatrix,
} from '../src/shared/sound-lettering'
import {
  arrangeSound,
  currentSound,
  soundEdit,
  soundInBox,
  soundPresetIds,
  soundPresets,
  soundType,
  suggestSound,
} from '../src/shared/sound-presets'
import { shapeHandles, moveShapeHandle } from '../src/renderer/src/canvas-geometry'
import { planScriptLines } from '../src/renderer/src/board/script-plan'
import { scriptEntries } from '../src/shared/script-lines'
import { operation } from '../src/main/workspace-operations'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b)

test('声源样张、剧本识别和画布 AI 使用同一组预设，创建的文字落在指定框内', () => {
  const project = createProject()
  const page = project.pages[0]
  const panel = makeLayer('panel', { x: 80, y: 80, width: 855, height: 700 })
  page.layers.push(panel)
  assert.equal(
    soundPresetIds.length,
    new Set(soundPresetIds.map((id) => soundPresets[id].label)).size,
  )
  for (const id of soundPresetIds) {
    const { sample: text } = soundPresets[id]
    assert.equal(suggestSound('  ' + text + '！'), id)
    assert.ok(
      operation.safeParse({
        type: 'lettering.place',
        id: panel.id,
        kind: 'text',
        soundPreset: id,
        text,
      }).success,
    )
    const initial = makeLayer('text', {
      x: 451,
      y: 246,
      width: 268,
      height: 129,
      fontSize: 108,
      text,
    })
    const l = soundInBox(initial, id)
    assert.equal(currentSound(l), id)
    assert.equal(l.vertical, false)
    assert.equal(l.text, text)
    assert.ok(l.width <= initial.width && l.height <= initial.height, id)
    near(l.x + l.width / 2, 585)
    near(l.y + l.height / 2, 310.5)
    assert.deepEqual(layerSchema.parse(JSON.parse(JSON.stringify(l))).soundCurve, l.soundCurve)
    page.story = '拟声字：' + text
    const row = scriptEntries(page)[0]
    const result = planScriptLines(page, [{ row, panelId: panel.id }], 'rtl', true)
    assert.equal(result.failed.size, 0, id)
    const scripted = result.entries[0].layer
    assert.equal(currentSound(scripted), id)
    assert.equal(scripted.vertical, false)
  }
  assert.equal(suggestSound('呼'), 'breath')
  assert.equal(suggestSound('呼——'), 'wind')
  assert.equal(suggestSound('嘶…'), 'breath')
  assert.equal(suggestSound('嘶啦'), 'rip')
  assert.equal(suggestSound('哗啦'), 'drop')
  assert.equal(suggestSound('潺潺'), 'drop')
})

test('弧线上变宽、变长、倾斜、加粗和描边的每个字都纳入选区和印刷检查', () => {
  const l = arrangeSound(
    makeLayer('text', {
      x: 271,
      y: 502,
      width: 204,
      height: 340,
      fontSize: 52,
      rotation: -33,
      text: '呜——',
      ...soundType('wind'),
    }),
  )
  const curve = l.soundCurve!
  const glyphs = soundGlyphs(l, curve)
  const footprint = glyphFootprint(l, layoutText)
  assert.equal(footprint.length, glyphs.length)
  for (const [i, g] of glyphs.entries()) {
    const [a, b, c, d, x, y] = soundMatrix(g, curve)
    near(a * d - b * c, curve.stretchX! * curve.stretchY!)
    near(g.x, x)
    near(g.y, y)
    const corners = soundCorners(g, curve)
    for (const [j, pt] of corners.entries()) {
      assert.ok(pt[0] >= 0 && pt[0] <= l.width && pt[1] >= 0 && pt[1] <= l.height)
      const expected = layerPaperPoint(l, pt)
      near(footprint[i][0][j][0], expected[0])
      near(footprint[i][0][j][1], expected[1])
    }
  }
  const box = soundCorners(glyphs[0], { ...curve, tangent: false, ink: 0.1 })
  assert.ok(
    Math.hypot(box[0][0] - box[1][0], box[0][1] - box[1][1]) > glyphs[0].size * curve.stretchX!,
  )
})

test('换拟声文本不漂移，微调后保留所选声源的排列，用手拖过轨迹后不再覆盖控制点', () => {
  const l = arrangeSound(
    makeLayer('text', {
      x: 70,
      y: 170,
      width: 260,
      height: 100,
      fontSize: 52,
      text: '当',
      ...soundType('bell'),
    }),
  )
  const curve = { ...l.soundCurve!, ink: 0.015, outline: 3, border: '#101010' }
  const edited = { ...l, ...soundEdit(l, { text: '当啷啷', soundCurve: curve }) }
  assert.equal(edited.text, '当啷啷')
  assert.ok(edited.width > l.width)
  near(edited.x + edited.width / 2, 200)
  near(edited.y + edited.height / 2, 220)
  assert.equal(currentSound(edited), undefined)
  const gs = soundGlyphs(edited, edited.soundCurve!)
  near(
    gs.at(-1)!.x - gs[0].x,
    2 * 52 * (0.8 + 0.38 * Math.tan((4 * Math.PI) / 180) * 1.23) * 0.86 * 1.56,
  )
  const handle = shapeHandles(edited)[1]
  const patch = moveShapeHandle(
    edited,
    handle,
    layerPaperPoint(edited, [edited.width * 0.4, edited.height * 0.77]),
  )
  const moved = { ...edited, ...patch }
  assert.equal(moved.soundCurve?.autoSpace, false)
  assert.equal(edited.soundCurve?.autoSpace, true)
  assert.deepEqual(soundEdit(moved, { text: '叮铃' }), { text: '叮铃' })
  const swapped = { ...moved, ...soundEdit(moved, soundType('rip', moved.soundCurve!)) }
  assert.equal(swapped.text, edited.text)
  assert.equal(swapped.soundCurve?.border, '#101010')
  assert.deepEqual(swapped.soundCurve?.points, moved.soundCurve?.points)
  assert.equal(swapped.width, moved.width)
  const reset = soundEdit(swapped, { soundCurve: { ...swapped.soundCurve!, autoSpace: true } })
  assert.notDeepEqual(reset.soundCurve?.points, moved.soundCurve?.points)
})

test('旧工程的拟声轨迹不自动更改，不合法的变形参数不能写回工程', () => {
  const legacy = defaultSoundCurve('ambient')
  assert.deepEqual(soundCurveSchema.parse(legacy), legacy)
  const g = { char: '沙', angle: 0, x: 27, y: 55, size: 36, opacity: 1 }
  assert.deepEqual(soundMatrix(g, legacy), [1, 0, 0, 1, 27, 55])
  assert.deepEqual(soundCorners(g, legacy), [
    [8, 36],
    [46, 36],
    [46, 74],
    [8, 74],
  ])
  const layer = makeLayer('text', { text: '沙沙', soundCurve: legacy })
  assert.deepEqual(soundEdit(layer, { fontSize: 44 }), { fontSize: 44 })
  for (const field of [
    { stretchX: 0 },
    { stretchY: 4 },
    { skew: 41 },
    { ink: -0.03 },
    { flow: { rise: 0, bow: 0, spacing: 0 } },
  ])
    assert.ok(!soundCurveSchema.safeParse({ ...legacy, ...field }).success)
})

test('减细笔画可以独立于描边，文字、字宽、中心和印前安全范围保持不变', () => {
  const source = soundType('ambient')
  const normal = arrangeSound(
    makeLayer('text', {
      ...source,
      text: '沙沙',
      fontSize: 76,
      rotation: 15,
      soundCurve: { ...source.soundCurve, outline: 0, ink: 0 },
    }),
  )
  const thin = layerSchema.parse({
    ...normal,
    ...soundEdit(normal, { soundCurve: { ...normal.soundCurve!, ink: -0.025 } }),
  })
  assert.equal(thin.soundCurve?.ink, -0.025)
  assert.equal(thin.soundCurve?.outline, 0)
  assert.equal(thin.text, normal.text)
  assert.deepEqual(thin.soundCurve?.points, normal.soundCurve?.points)
  assert.deepEqual(glyphFootprint(thin, layoutText), glyphFootprint(normal, layoutText))
  assert.equal(thin.width, normal.width)
  near(thin.x, normal.x)
  near(thin.y, normal.y)
})

test('长拟声在页幅上限内按字数重排，保留组合字符和全部原文', () => {
  const text = 'a\u0301'.repeat(96)
  const l = makeLayer('text', { x: 27, y: 100, text: '风', fontSize: 300, ...soundType('slant') })
  const updated = { ...l, ...soundEdit(l, { text }) }
  assert.ok(layerSchema.safeParse(updated).success)
  assert.ok(updated.width > 5000 && updated.fontSize < 300)
  const glyphs = soundGlyphs(updated, updated.soundCurve!)
  assert.equal(glyphs.length, 96)
  assert.equal(glyphs.map((g) => g.char).join(''), text)
  assert.ok(glyphs[1].x - glyphs[0].x > updated.fontSize)
})

test('声源示例的数值均符合属性框步长，反白细字预览中每个字使用自己的蒙版', async (t) => {
  // Load Vite as ESM so tsx does not rewrite its Less worker functions.
  const { createServer } = await import('vite')
  const { default: vue } = await import('@vitejs/plugin-vue')
  const server = await createServer({
    configFile: false,
    plugins: [vue()],
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  })
  t.after(() => server.close())
  const component = (await server.ssrLoadModule('/src/renderer/src/components/SoundInspector.vue'))
    .default
  const pageId = createProject().pages[0].id
  const render = (layer: ReturnType<typeof makeLayer>) =>
    renderToString(createSSRApp(component, { layer, curve: layer.soundCurve, pageId }))
  for (const id of soundPresetIds) {
    const layer = arrangeSound(
      makeLayer('text', { text: soundPresets[id].sample, ...soundType(id) }),
    )
    const html = await render(layer)
    const controls = html.match(/<input\b[^>]*\btype="number"[^>]*>/g) ?? []
    assert.equal(controls.length, 7, id)
    for (const tag of controls) {
      const { min, max, step, value } = Object.fromEntries(
        Array.from(tag.matchAll(/\b(min|max|step|value)="([^"]+)"/g), (m) => [m[1], Number(m[2])]),
      )
      assert.ok(min <= value && value <= max && step > 0, id + tag)
      const ticks = (value - min) / step
      near(ticks, Math.round(ticks))
    }
  }
  const style = soundType('bell')
  const html = await render(
    arrangeSound(
      makeLayer('text', {
        ...style,
        text: '叮铃铃',
        stroke: '#ffffff',
        soundCurve: { ...style.soundCurve, ink: -0.015, outline: 0, border: '#171717' },
      }),
    ),
  )
  const masks = Array.from(html.matchAll(/<mask\b[^>]*\bid="([^"]+)"/g), (m) => m[1])
  assert.equal(new Set(masks).size, 3)
  for (const id of masks) assert.ok(html.includes('mask="url(#' + id + ')"'))
})
