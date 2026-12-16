import { libraryOutput } from './library-output'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { comicGuides, guideFile, guideGroups, type ComicGuide } from '../src/shared/comic-guides'

import { commonGuides, guideStages } from '../src/shared/library-curation'

// Use the same records and image files as the library. The exported file travels
// on its own. It never reads the user's current manuscript or contacts the AI.
const output = libraryOutput
const destination = join(output, '漫画制作指南.html')
const template = readFileSync(join('scripts', 'comic-guides.html'), 'utf8').replaceAll('\r\n', '\n')
const program = template.match(/<script>([\s\S]+?)<\/script>/u)?.[1]
if (!program) throw new Error('找不到离线指南脚本')
const html = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const entries = guideGroups.flatMap((g) => comicGuides.filter((c) => c.group === g))
if (entries.length !== comicGuides.length) throw new Error('存在未分类的制作指南')
function picture(guide: ComicGuide, stage: 'before' | 'after') {
  const label = stage === 'before' ? '修改前' : '修改后'
  const data = readFileSync(
    join('src', 'renderer', 'public', 'reference', guideFile(guide, stage)),
  ).toString('base64')
  return `<figure><button type="button" class="zoom" aria-label="${html(guide.name)}，放大${label}"><img loading="lazy" width="1040" height="676" alt="${html(guide[stage])}" src="data:image/webp;base64,${data}"></button>
 <figcaption><b>${label}</b>${html(guide[stage])}</figcaption></figure>`
}
function article(g: ComicGuide, i: number) {
  const stage = Object.keys(guideStages).find((key) => guideStages[key].includes(g.id))
  if (!stage) throw new Error('指南缺少检查环节 ' + g.id)
  const tags = [g.id, g.keywords, stage].join(' ')
  const audit = g.review + ' 先说明能从原稿看到什么，给出页码和格位。看不清的地方请标明。'
  return `<article id="${html(g.id)}" data-group="${html(g.group)}" data-stage-name="${html(stage)}" data-tags="${html(tags)}">
 <p class="meta">${String(i + 1).padStart(2, '0')} <span>/</span> ${html(g.group)} <span>/</span> ${html(stage)}</p>
 <h2><a href="#${html(g.id)}">${html(g.name)}</a></h2>
 <p class="question">${html(g.symptom)}</p>
 <section class="pair">${picture(g, 'before')}${picture(g, 'after')}</section>
 <div class="notes"><div><h3>可以这样改</h3>
 <ol>${g.steps.map((t) => '<li>' + html(t) + '</li>').join('')}</ol></div>
 <div><h3>改完再读</h3><p>${html(g.check)}</p>
 <details><summary>哪些情况可以例外</summary><p>${html(g.exception)}</p></details></div></div>
 <details class="review"><summary>给 AI 的审稿问题</summary><p>${html(audit)}</p><button class="copy" type="button">复制问题</button></details>
 </article>`
}
const stages = Object.entries(guideStages)
  .map(
    ([label, ids]) =>
      `<button type="button" aria-pressed="false" data-group="${html(label)}">${html(label)}<small>${ids.length}</small></button>`,
  )
  .join('')
const sections = guideGroups
  .map(
    (g) =>
      `<button type="button" aria-pressed="false" data-group="${html(g)}">${html(g)}<small>${entries.filter((x) => x.group === g).length}</small></button>`,
  )
  .join('')
const source = template
  .replace('PROGRAM_HASH', createHash('sha256').update(program).digest('base64'))
  .replaceAll('<!--count-->', String(entries.length))
  .replace('<!--groups-->', () => stages + sections)
  .replace('<!--default-group-->', () => html(commonGuides))
  .replace('<!--articles-->', () => entries.map(article).join('\n'))
mkdirSync(output, { recursive: true })
writeFileSync(destination, source)
console.log(destination, entries.length + ' 条指南，' + entries.length * 2 + ' 张图')
