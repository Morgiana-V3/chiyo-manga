import assert from 'node:assert/strict'
import test from 'node:test'
import {
  makeLayer,
  layerSchema,
  createProject,
  projectSchema,
  type Layer,
} from '../src/shared/model'
import { applyAction } from '../src/shared/actions'
import { layoutText, dialogueAlign } from '../src/shared/text-layout'
import { balloonFit } from '../src/shared/balloon-fit'
import { currentVoice, voiceStyle, voiceTypes } from '../src/shared/manga-fonts'
import { editedLettering, letteringAction } from '../src/renderer/src/board/page-lettering'
import { layerPaperPoint } from '../src/shared/panel-geometry'
import { defaultTail } from '../src/shared/balloon-geometry'
import { inkBalloons } from '../src/shared/ink-balloons'

const bubble = (v: Partial<Layer> = {}) =>
  makeLayer('balloon', {
    text: '你听见了\n吗？',
    vertical: true,
    balloonStyle: 'oval',
    balloonInk: 'long',
    width: 278,
    height: 490,
    fontSize: 42,
    textPadding: 8,
    autoFit: true,
    ...v,
  })
test('竖排位置独立于均衡换行。单字方签居中，手动靠上和无框旁字不被收紧', () => {
  const tag = bubble({
    text: '一',
    fontSize: 39,
    width: 86,
    height: 112,
    balloonStyle: 'caption',
    balloonInk: 'note',
    balanceDialogue: false,
  })
  assert.equal(layoutText(tag).columnTop, 36.5)
  const square = balloonFit(tag)
  assert.ok(square && square.width === square.height && square.width! < 86)
  assert.equal(layoutText({ ...tag, ...square }).columnTop, 20)
  assert.equal(layoutText({ ...tag, dialogueAlign: 'top', balanceDialogue: true }).columnTop, 8)
  const free = { ...tag, balloonStyle: 'borderless' as const, balloonInk: null }
  assert.equal(dialogueAlign(free), 'top')
  assert.equal(balloonFit(free), undefined)
  const pageText = makeLayer('text', { vertical: true, text: '文字', width: 260, height: 220 })
  assert.equal(layoutText(pageText).columnTop, layoutText(pageText).top)
  const original = layoutText(bubble())
  assert.deepEqual(original.columnTops, [161, 203])
  const fixed = layoutText(bubble({ dialogueAlign: 'center' }))
  assert.deepEqual(fixed.columnTops, [161, 161])
  assert.deepEqual(fixed.lines, original.lines)
})
test('收框不偷改字级、原有断句和方向，手动尾尖在旋转后仍指向同一纸面坐标', () => {
  const source = bubble({ rotation: 27, tails: [defaultTail()] })
  const patch = balloonFit(source)
  assert.ok(patch && patch.height! < source.height && patch.width! < source.width)
  const fitted = layerSchema.parse({ ...source, ...patch })
  const tip = (l: Layer) =>
    layerPaperPoint(l, [l.width * l.tails![0].tip[0], l.height * l.tails![0].tip[1]])
  assert.ok(tip(source).every((n, i) => Math.abs(n - tip(fitted)[i]) < 1e-7))
  assert.deepEqual(layoutText(source).lines, layoutText(fitted).lines)
  assert.equal(layoutText(source).size, layoutText(fitted).size)
  assert.equal(balloonFit(fitted), undefined)
  for (const style of Object.keys(inkBalloons) as (keyof typeof inkBalloons)[]) {
    for (const vertical of [true, false]) {
      const l = bubble({
        balloonInk: style,
        balloonStyle: inkBalloons[style].base,
        vertical,
        width: 480,
        height: 590,
        text: '第12话\n｜春天《はる》来了。',
        fontSize: 32,
        compactPunctuation: true,
        verticalRuby: true,
        tateChuYoko: true,
      })
      const patch = balloonFit(l)
      const after = layoutText({ ...l, ...patch })
      assert.equal(after.overflow, false, style)
      assert.equal(after.size, layoutText(l).size, style)
      assert.deepEqual(after.lines, layoutText(l).lines)
    }
  }
})
test('收框刚好容纳六个字时，浮点舍入不会让末尾问号和前一个字另起一列', () => {
  for (const vertical of [true, false]) {
    const layer = bubble({
      text: '就是这个吧？',
      vertical,
      balloonInk: 'plain',
      width: 1600,
      height: 1600,
      fontSize: 39,
      textPadding: 2,
      lineHeight: 1.24,
    })
    const fit = balloonFit(layer)
    assert.ok(fit)
    const fitted = { ...layer, ...fit }
    assert.equal(vertical ? fitted.height : fitted.width, 340)
    const layout = layoutText(fitted)
    assert.equal(layout.lines.length, 1)
    assert.equal(layout.size, 39)
    assert.equal(layout.overflow, false)
    const smaller = { ...fitted, [vertical ? 'height' : 'width']: 339.99, autoFit: false }
    assert.equal(layoutText(smaller).overflow, true)
  }
})
test('只对可独立调整的气泡贴合，不擅动连体、手绘、无字、超界的尾尖和溢出内容', () => {
  for (const l of [
    bubble({ text: '   ' }),
    bubble({ outline: Array.from({ length: 8 }, () => [0.5, 0.6] as [number, number]) }),
    bubble({ lobes: [{ text: '续句', x: 0.6, y: 0.8, width: 0.7, height: 0.7 }] }),
    bubble({ width: 53, height: 70, autoFit: false }),
    bubble({ text: '好', tails: [{ ...defaultTail(), tip: [4.9, 3] }] }),
  ])
    assert.equal(balloonFit(l), undefined)
})
test('新建预览与提交同一版，关闭贴合恢复手拖框，语气只改字形与字距', () => {
  const p = createProject()
  const paper = p.pages[0]
  const layer = bubble({ text: '' })
  const edit = {
    pageId: paper.id,
    layer,
    creating: true,
    fit: true,
    text: '这边',
    vertical: true,
    fontSize: 43,
    inline: false,
  }
  const preview = editedLettering(layer, edit)
  const action = letteringAction(paper, edit)
  assert.ok(action && action.type === 'layer.add')
  const after = applyAction(p, action)
  assert.deepEqual(projectSchema.parse(after).pages[0].layers[0], layerSchema.parse(preview))
  assert.equal(editedLettering(layer, { ...edit, fit: false }).height, layer.height)
  const old = { ...edit, layer: after.pages[0].layers[0], creating: false }
  assert.equal(letteringAction(after.pages[0], old), undefined)
  for (const voice of voiceTypes) {
    const styled = layerSchema.parse({ ...preview, ...voiceStyle(voice, preview.fontSize) })
    assert.equal(currentVoice(styled), voice)
    assert.equal(styled.text, edit.text)
    assert.equal(styled.balloonInk, layer.balloonInk)
    assert.equal(styled.fontSize, preview.fontSize)
  }
})
