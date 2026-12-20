/** 按资料库索引输出示例图审阅页，便于核对原图、裁片和说明。 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'

import { guideById, guideFile } from '@/shared/library/comic-guides'
import { featuredTechniques, guideStages } from '@/shared/library/library-curation'
import { techniqueById } from '@/shared/library/storyboard-techniques'
import { techniqueArt } from '@/shared/library/technique-art'

import { libraryOutput } from './library-output'

const entry = z.object({
  n: z.number().int().positive(),
  id: z.string().regex(/^[a-z0-9-]+$/u),
  term: z.string(),
  src: z.string().regex(/^无注释原图\/[^/\\]+\.(?:png|webp)$/u),
  scenes: z.array(z.string()),
  group: z.string(),
  comparison: z
    .object({
      question: z.string(),
      variants: z.array(
        z.object({
          label: z.string(),
          note: z.string(),
          rect: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        }),
      ),
    })
    .nullish(),
})
type Entry = z.infer<typeof entry>
const html = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const data = (input: string | Buffer) =>
  'data:image/webp;base64,' +
  (typeof input === 'string' ? readFileSync(input) : input).toString('base64')
const included = join('src', 'renderer', 'public', 'reference')
const levels = ['独立入库', '并入已有', '仅留图册', '精选', '按场景查', '专项参考']

const makeCard = async (atlas: string, r: Entry, columns: string[]) => {
  const [serial, title, level, where, reason] = columns
  const isNew = r.n > 111
  const isSelected = techniqueById.has(r.id)
  if (
    title !== r.term ||
    !levels.includes(level) ||
    isSelected !== (!isNew || level === '独立入库') ||
    featuredTechniques.includes(r.id) !== ['独立入库', '精选'].includes(level)
  ) {
    throw new Error('图册、应用和取舍表不一致，请核对第 ' + serial + ' 例')
  }
  // 嵌入目录只作为数据读取，禁止执行文档脚本或打开外部链接。
  let source = join(included, 'v5-' + r.id + '.webp')
  if (!isSelected) {
    source = realpathSync(join(atlas, r.src))
    const child = relative(atlas, source)
    if (isAbsolute(child) || child.startsWith('..')) {
      throw new Error('图片必须位于图册内')
    }
  }
  const renderer = sharp(source)
  const { width, height } = await renderer.metadata()
  if (!width || !height) {
    throw new Error(source)
  }
  const comparison = r.comparison
  // 对照图的裁切坐标依据原图像素，缩放整图会让选区错位。
  const src =
    comparison && isSelected
      ? data(source)
      : data(await renderer.removeAlpha().greyscale().webp({ quality: 88, effort: 4 }).toBuffer())
  const example = isSelected ? techniqueArt[r.id].compare : comparison
  const prompt = example?.question ?? r.scenes.slice(0, 2).join(' · ')
  const variants = (example?.variants ?? [])
    .map((v) => {
      const [l, t, x, y] = v.rect
      if (l < 0 || t < 0 || x > width || y > height || x <= l || y <= t) {
        throw new Error('裁区越界 ' + serial)
      }
      return (
        '<button type="button" data-bounds="' +
        v.rect.join(',') +
        '" data-note="' +
        html(v.note) +
        '">' +
        html(v.label) +
        '</button>'
      )
    })
    .join('')
  const target = isNew ? where : r.group
  const explanation = isNew ? reason : where
  return `<article id="case-${r.n}" data-chapter="${isNew ? 0 : 1}" data-level="${html(level)}" data-terms="${html([r.id, ...r.scenes].join(' '))}">
    <button class="image" type="button" aria-label="放大第 ${r.n} 例"><img alt="${html(title)}" width="${width}" height="${height}" loading="lazy" src="${src}"></button>
    <div class="copy">
      <small><b>${serial}</b> <span>${html(target)}</span></small>
      <h2>${html(title)}</h2>
      <p class="ask">${html(prompt)}</p>
      <p class="why">${html(explanation)}</p>
      <button class="read" type="button">${variants ? '对照版本' : '看原图'} <span aria-hidden="true">↗</span></button>
    </div><template>${variants}</template>
  </article>`
}

const practice = () => {
  return Object.entries(guideStages)
    .map(([stage, ids]) =>
      ids
        .map((id) => {
          const g = guideById.get(id)
          if (!g) {
            throw new Error(id)
          }
          const images = (['before', 'after'] as const)
            .map(
              (version) =>
                '<img loading="lazy" width="1040" height="676" alt="' +
                html(g[version]) +
                '" src="' +
                data(join(included, guideFile(g, version))) +
                '">',
            )
            .join('')
          return `<article id="${id}" data-chapter="2" data-level="${stage}" data-terms="${html(g.keywords)}">
    <button class="image pair" type="button" aria-label="放大前后对照">${images}</button>
    <div class="copy">
      <small><span>${g.group} · 修改前与修改后</span></small>
      <h2>${html(g.name)}</h2><p class="ask">${html(g.symptom)}</p>
      <p class="why">${html(g.check)}</p>
      <button class="read" type="button">切换对照 <span aria-hidden="true">↗</span></button>
    </div>
    <template><button type="button" data-stage="0" data-note="${html(g.before)}">修改前</button><button type="button" data-stage="1" data-note="${html(g.after)}">修改后</button></template>
    </article>`
        })
        .join('\n'),
    )
    .join('\n')
}

const main = async () => {
  if (!process.argv[2]) {
    throw new Error('请提供《漫画分镜技巧》目录')
  }
  const atlas = realpathSync(process.argv[2])
  const original = readFileSync(join(atlas, 'index.html'), 'utf8')
  const raw = original.match(
    /<script type="application\/json" id="catalog">([\s\S]+?)<\/script>/u,
  )?.[1]
  if (!raw) {
    throw new Error('原图册缺少案例索引')
  }
  const list = entry.array().parse(JSON.parse(raw))
  const notes = readFileSync('docs/reference-curation.md', 'utf8')
    .split(/\r?\n/u)
    .filter((line) => /^\| \d+ \|/u.test(line))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((x) => x.trim()),
    )
  if (
    notes.length !== list.length ||
    new Set(notes.map((row) => Number(row[0]))).size !== list.length
  ) {
    throw new Error('请先审阅新案例并更新取舍表')
  }
  const cards: string[] = []
  for (const row of notes) {
    const record = list.find((r) => r.n === Number(row[0]))
    if (!record) {
      throw new Error(row[0])
    }
    cards.push(await makeCard(atlas, record, row))
  }
  const template = readFileSync('scripts/library/reference-review.html', 'utf8').replaceAll(
    '\r\n',
    '\n',
  )
  const source = template.match(/<script>([\s\S]+?)<\/script>/u)?.[1]
  if (!source) {
    throw new Error('缺少图册查看脚本')
  }
  const result = template
    .replace('PROGRAM_HASH', createHash('sha256').update(source).digest('base64'))
    .replace('<!--cards-->', () => cards.join('\n') + practice())
  const dir = resolve(process.argv[3] || libraryOutput)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '分镜参考筛选.html'), result)
  console.log('分镜取舍', notes.length, '例，制作指南', guideById.size, '条')
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
