import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createRequire } from 'node:module'

import { ProjectStore } from '@/main/module/project'
import { fontFamily, fontWeight, mangaFonts } from '@/shared/lettering/manga-fonts'
import { makeLayer } from '@/shared/model'
import { textUnits, layoutText } from '@/shared/lettering/text-layout'

test('竖排双字单元、纵中横及禁则只作用于字形与分栏', () => {
  const text = '甲乙「丙」，——……！？!!???!'
  const l = makeLayer('balloon', {
    vertical: true,
    balloonStyle: 'caption',
    width: 200,
    height: 30,
    textPadding: 0,
    fontSize: 10,
    autoFit: false,
    tateChuYoko: true,
    text,
  })
  const layout = layoutText({ layer: l })
  const lines = layout.lines.map((line) => line.map((u) => u.text).join(''))
  assert.equal(lines.join(''), text)
  assert.equal(l.text, text)
  assert.ok(lines.every((line) => !line.endsWith('「') && !/^[」，]/.test(line)))
  assert.deepEqual(
    layout.lines
      .flat()
      .filter((u) => u.kind === 'pair')
      .map((u) => [u.text, u.cells]),
    [
      ['——', 2],
      ['……', 2],
    ],
  )
  assert.deepEqual(
    layout.lines
      .flat()
      .filter((u) => u.kind === 'combined')
      .map((u) => u.text),
    ['！？', '!!', '??', '?!'],
  )
  assert.equal(textUnits({ text: '！？', isVertical: true, isCombined: false }).length, 2)
  assert.equal(
    textUnits({ text: '「」『』（）', isVertical: true, isCombined: false })
      .map((u) => u.display)
      .join(''),
    '﹁﹂﹃﹄︵︶',
  )
  assert.equal(mangaFonts.length, 6)
  assert.equal(fontWeight({ ...l, fontFamily: 'shout-heavy' }), 900)
  assert.match(fontFamily('thought-kai'), /LXGW WenKai/)
  assert.match(fontFamily('方正准圆'), /方正准圆/)
  assert.match(fontFamily(), /Microsoft YaHei/)
})
test('同一字体在独立目录中从 chiyo 重开后字节一致；导入与应用属于一次撤销', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'chiyo-type-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const runtime = { root: dir, dataDirectory: dir, mode: 'test', mcpConfig: '' }
  const store = new ProjectStore(join(dir, 'a'), runtime)
  const page = store.project.pages[0]
  const layer = makeLayer('balloon')
  page.layers.push(layer)
  // 从项目已有的浏览器测试依赖取真实的 sfnt 字体。
  const require = createRequire(import.meta.url)
  const fontDir = join(
    dirname(require.resolve('playwright-core/package.json')),
    'lib/vite/traceViewer',
  )
  const path = join(
    fontDir,
    readdirSync(fontDir).find((s) => s.endsWith('.ttf'))!,
  )
  store.importFont({ path, pageId: page.id, layerId: layer.id, revision: 0 })
  const font = store.project.fonts![0]
  assert.equal(store.project.pages[0].layers[0].fontFamily, font.id)
  const archive = join(dir, 'book.chiyo')
  store.save(archive)
  const reopened = new ProjectStore(join(dir, 'b'), runtime)
  reopened.open(archive)
  assert.deepEqual(reopened.project.fonts, [font])
  assert.deepEqual(readFileSync(join(reopened.directory, font.path)), readFileSync(path))
  store.execute({
    input: { type: 'history.undo' },
    expectedRevision: store.project.revision,
    operationId: crypto.randomUUID(),
  })
  assert.equal(store.project.fonts, undefined)
  assert.equal(store.project.pages[0].layers[0].fontFamily, undefined)
})
