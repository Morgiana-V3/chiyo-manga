import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, readdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { unzipSync } from 'fflate'

import { createProject, publicationPages } from '@/shared/model'
import { manuscriptRange } from '@/shared/book/book-spreads'
import {
  planSocial,
  socialFilename,
  socialModes,
  socialPreset,
  socialFormat,
} from '@/shared/export/social-edition'
import {
  defaultPrintSettings,
  editionFilename,
  manuscriptExportSettings,
} from '@/shared/export/print-edition'
import { writeSocialBook } from '@/main/module/export'

const make = (count: number) => {
  const project = createProject('保密书名')
  const base = project.pages[0]
  project.pages = Array.from({ length: count }, (_, i) => ({
    ...base,
    id: crypto.randomUUID(),
    name: '不公开的页名' + i,
    width: 1200,
    height: 1800,
    layers: [],
  }))
  return project
}
const dest = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'chiyo-social-'))
  return {
    folder,
    path: join(folder, 'pages.zip'),
    clean: () => rm(folder, { recursive: true, force: true }),
  }
}
test('九图连载覆盖全部书页，断在剧情转折后，导出文件名只含编号和页码', () => {
  const book = make(55)
  book.pages[0].chapter = 'cover'
  for (const i of [1, 7, 17, 24, 34, 41, 47]) {
    book.pages[i].chapter = { title: '未公开章节' }
  }
  const sheets = publicationPages(book)
  const s = socialPreset('weibo')
  s.after = [6, 14, 22, 29, 36, 41, 46].map((i) => book.pages[i].id)
  const plan = planSocial(sheets, s)
  assert.deepEqual(
    plan.images.map((im) => im.parts.length),
    [1, 6, 8, 8, 7, 7, 5, 5, 8],
  )
  assert.equal(plan.groups, 1)
  assert.equal(plan.tallest, 14400)
  assert.equal(socialFilename(plan, 3), '004_P16-P23.png')
  assert.deepEqual(
    plan.images.flatMap((im) => im.parts.map((p) => p.id)),
    book.pages.map((p) => p.id),
  )
  assert.equal(plan.images[3].parts.at(-1)?.id, book.pages[22].id)
  const cards = planSocial(sheets, socialPreset('portrait'))
  assert.equal(cards.groups, 7)
  assert.equal(cards.images[1].group, 1)
  assert.equal(socialFilename(cards, 7), '002/008_P8.png')
  assert.deepEqual(cards.images[2].parts[0], {
    id: book.pages[2].id,
    index: 2,
    top: 0,
    left: 60,
    width: 960,
    height: 1440,
  })
  const story = planSocial(sheets, { ...socialPreset('story'), chapters: false, perGroup: 99 })
  assert.equal(story.groups, 2)
  assert.equal(story.images[29].group, 1)
  assert.equal(story.images[30].group, 2)
  assert.equal(story.images[30].parts[0].top, 150)
})
test('按整页平衡高度，可选封面和章节，允许局部书稿含跨页，忽略未采用稿', () => {
  const book = make(9)
  book.pages[0].chapter = 'cover'
  book.pages[1].chapter = { title: '甲' }
  book.pages[3].chapter = { title: '乙' }
  book.pages[6].adopted = false
  book.pages[7].spread = true
  book.pages[7].width = 2400
  const sheets = publicationPages(book)
  const s = socialPreset('strip')
  assert.deepEqual(
    planSocial(sheets, s)
      .images.slice(0, 2)
      .map((im) => im.label),
    ['P1', 'P2–P3'],
  )
  assert.equal(planSocial(sheets, { ...s, cover: false }).images[0].label, 'P1–P3')
  const sub = manuscriptRange(sheets, 4, 7)!
  assert(sub.expanded)
  const plan = planSocial(sub.sheets, { ...s, gap: 12 })
  assert.equal(plan.images.length, 1)
  assert.equal(plan.images[0].label, 'P4–P8')
  assert.equal(plan.tallest, 6336)
  assert.equal(plan.images[0].parts.at(-1)?.height, 900)
  assert.equal(plan.images[0].parts[1].top, 1812)
  assert(!plan.images[0].parts.some((p) => p.id === book.pages[6].id))
  const balance = planSocial(publicationPages(make(5)), s)
  assert.deepEqual(
    balance.images.map((im) => im.parts.length),
    [3, 2],
  )
  assert.equal(planSocial(publicationPages(make(4)), { ...s, gap: 1 }).images.length, 2)
})
test('各版式使用原始顺序，限制长边、像素和文件名，普通页不会被推定为封面', () => {
  const sheets = publicationPages(make(12))
  for (const mode of socialModes) {
    const s = socialPreset(mode)
    const f = socialFormat(s)
    const plan = planSocial(sheets, s)
    assert(plan.images.every((im) => im.width === f.width && im.height <= f.height))
    assert.deepEqual(
      plan.images.flatMap((im) => im.parts.map((p) => p.id)),
      sheets.map((r) => r.page.id),
    )
    for (const im of plan.images) {
      for (const p of im.parts) {
        assert(
          p.left >= 0 &&
            p.left + p.width <= im.width &&
            p.top >= 0 &&
            p.top + p.height <= im.height,
        )
      }
    }
  }
  const s = socialPreset()
  assert.equal(planSocial(sheets, s).images.length, 3)
  assert.throws(() => planSocial([], s), /范围/)
  assert.throws(() => planSocial(sheets, { ...s, maxHeight: 1000 }), /高度/)
  assert.throws(() => planSocial(sheets, { ...s, width: 2160, maxHeight: 22000 }), /像素/)
  assert.throws(() => planSocial(sheets, { ...s, gap: -1 }))
  const opt = manuscriptExportSettings.parse({
    format: 'social',
    first: 1,
    last: 12,
    gray: true,
    artOnly: true,
    name: '示例.zip',
    print: defaultPrintSettings,
  })
  assert.equal(editionFilename(opt, '未公开'), '示例 · 通用长图 · 无字稿.zip')
})
test('无损拼接不切画面，白色间隔有准确像素，错误或中断保留原文件', async () => {
  const out = await dest()
  try {
    const book = make(2)
    for (const page of book.pages) {
      page.width = 320
      page.height = 480
    }
    const sheets = publicationPages(book)
    const first = await sharp({
      create: { width: 320, height: 480, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer()
    const last = await sharp({
      create: { width: 320, height: 480, channels: 3, background: '#888' },
    })
      .png()
      .toBuffer()
    const settings = { ...socialPreset(), width: 320, gap: 20 }
    await writeFile(out.path, 'prior')
    await assert.rejects(
      writeSocialBook({
        destination: out.path,
        sheets,
        settings: { ...settings, maxHeight: 700 },
        render: async (id) => {
          if (id === book.pages[1].id) {
            throw new Error('渲染中止')
          }
          return first
        },
      }),
      /中止/,
    )
    assert.equal(await readFile(out.path, 'utf8'), 'prior')
    assert.deepEqual(await readdir(out.folder), ['pages.zip'])
    await writeSocialBook({
      destination: out.path,
      sheets,
      settings,
      render: async (id) => (id === book.pages[0].id ? first : last),
    })
    const zip = unzipSync(await readFile(out.path))
    assert.deepEqual(Object.keys(zip), ['001_P1-P2.png'])
    const png = sharp(zip['001_P1-P2.png'])
    const meta = await png.metadata()
    assert.deepEqual([meta.width, meta.height, meta.channels], [320, 980, 1])
    const pixels = await png.greyscale().raw().toBuffer()
    assert(pixels.subarray(0, 320 * 480).every((v) => v === 0))
    assert(pixels.subarray(320 * 480, 320 * 500).every((v) => v === 255))
    assert(pixels.subarray(320 * 500).every((v) => v === 136))
  } finally {
    await out.clean()
  }
})
test('竖版补白、快看 RGB 灰稿和 WEBTOON 分片，支持渲染器数据 URL', async () => {
  const out = await dest()
  try {
    const sheets = publicationPages(make(1))
    const input = await sharp({
      create: { width: 1200, height: 1800, channels: 3, background: '#ff0000' },
    })
      .png()
      .toBuffer()
    const render = async () => 'data:image/png;base64,' + input.toString('base64')
    for (const mode of ['portrait', 'story', 'webtoon', 'kuaikan'] as const) {
      const s = socialPreset(mode)
      const plan = await writeSocialBook({
        destination: out.path,
        sheets,
        settings: s,
        render,
        isGray: mode !== 'portrait',
      })
      const file = Object.values(unzipSync(await readFile(out.path)))[0]
      const png = sharp(file)
      const m = await png.metadata()
      assert.equal(m.width, s.width)
      assert.equal(m.height, plan.images[0].height)
      const rgb = await png.toColourspace('srgb').raw().toBuffer()
      if (mode === 'portrait') {
        assert.deepEqual([...rgb.subarray(0, 3)], [255, 255, 255])
        assert.deepEqual([...rgb.subarray(60 * 3, 60 * 3 + 3)], [255, 0, 0])
        assert.deepEqual([...rgb.subarray(-3)], [255, 255, 255])
      }
      if (mode === 'kuaikan') {
        assert.deepEqual(
          [m.space, m.density, m.channels, rgb[0], rgb[1], rgb[2]],
          ['srgb', 300, 3, 54, 54, 54],
        )
      }
      if (mode === 'webtoon') {
        assert.deepEqual([m.width, m.height], [800, 1200])
      }
      if (mode === 'story') {
        assert.equal(m.height, 1920)
      }
    }
  } finally {
    await out.clean()
  }
})
