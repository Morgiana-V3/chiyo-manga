import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { comicGuides } from '@/shared/library/comic-guides'
import { storyboardTechniques } from '@/shared/library/storyboard-techniques'
import {
  comicCategories,
  comicSkills,
  skillById,
  relatedSkills,
  skillMarkdown,
  findComicSkills,
} from '@/shared/library/comic-skills'
import { libraryReferenceName } from '@/shared/library/technique-reference'
import { parseBoardMarkdown } from '@/renderer/src/tool/board-markdown'
import { segmentRequest } from '@/renderer/src/service/agent'

const notesPath = join(process.cwd(), 'src/shared/comic-notes')
const files = readdirSync(notesPath).filter((file) => file.endsWith('.md'))

test('每个旧条目和 Markdown 只有一个主分类，关联阅读可双向抵达', () => {
  const ids = [...comicGuides, ...storyboardTechniques]
    .map(({ id }) => id)
    .concat(files.map((file) => 'note-' + file.slice(0, -3)))
  assert.deepEqual(comicSkills.map(({ id }) => id).sort(), ids.sort())
  assert.equal(skillById.size, ids.length)
  assert.equal(
    comicCategories.reduce((count, group) => count + group.count, 0),
    ids.length,
  )
  assert.deepEqual(
    comicCategories.map(({ name }) => name),
    ['分镜技法', '漫画格设计', '分镜连续性', '动作与表演', '对白与声音', '画面表现'],
  )
  for (const group of comicCategories) {
    assert.equal(findComicSkills('', group.name).length, group.count)
    assert.equal(new Set(group.topics).size, group.topics.length)
    for (const topic of group.topics) {
      assert.ok(findComicSkills('', group.name, topic).length, topic)
    }
  }
  for (const entry of comicSkills) {
    assert.equal(libraryReferenceName(entry.id), entry.name)
    assert.deepEqual(findComicSkills(entry.id), [entry])
    assert.ok(entry.summary.trim() && entry.body.trim(), entry.id)
    assert.equal(!!entry.thumbnail, entry.kind !== 'note', entry.id)
    assert.equal(new Set(entry.related).size, entry.related.length)
    for (const id of entry.related) {
      assert.notEqual(id, entry.id)
      assert.ok(skillById.has(id), id)
      assert.ok(relatedSkills(skillById.get(id)!).includes(entry))
    }
    const md = skillMarkdown(entry)
    assert.ok(md.startsWith('# ' + entry.name + '\n\n' + entry.summary))
    assert.doesNotMatch(md, /沉日之渊|死者请起立|阿穗|白灰原|游骸|小扬|undefined/)
    const blocks = parseBoardMarkdown(entry.body)
    assert.equal(blocks[0].type, 'heading', entry.id)
    assert.ok(blocks.length >= 3, entry.id)
  }
})

test('新文章与 Markdown 文件一致，复制和 AI 引用不丢标题、表格与正文', () => {
  for (const file of files) {
    const note = skillById.get('note-' + file.slice(0, -3))!
    const source = readFileSync(join(notesPath, file), 'utf8').replaceAll('\r\n', '\n').trim()
    assert.equal(note.kind, 'note')
    assert.equal(skillMarkdown(note), source, file + ' 已更改，请运行 npm run library:sync')
    assert.ok(!note.thumbnail)
  }
  const note = skillById.get('note-one-moment')!
  assert.ok(parseBoardMarkdown(note.body).some((b) => b.type === 'table' && b.rows.length === 3))
  const message = segmentRequest([{ type: 'technique', id: note.id, name: note.name }])
  assert.match(message, /审阅当前作品/)
  const comparison = skillMarkdown(skillById.get('guide-contact')!)
  assert.match(comparison, /修改前[\s\S]*修改后[\s\S]*审稿提示/)
  assert.match(
    skillMarkdown(skillById.get('wide-panel-placement')!),
    /逐格画法[\s\S]*图例[\s\S]*参考来源/,
  )
})

test('按问题检索跨图文资料，限定分类时结果不串类', () => {
  for (const [id, category] of [
    ['wide-panel-placement', '漫画格设计'],
    ['dialogue-angles', '分镜技法'],
    ['character-knowledge', '分镜连续性'],
    ['one-point-perspective', '画面表现'],
    ['guide-ground', '画面表现'],
    ['guide-release', '动作与表演'],
    ['guide-tone', '对白与声音'],
  ]) {
    assert.equal(skillById.get(id)?.category, category, id)
  }
  for (const [query, id] of [
    ['补格 试读', 'note-first-break'],
    ['动静 声源', 'note-perception'],
    ['跨格 衔接', 'note-first-break'],
    ['多人 位移', 'note-offscreen'],
    ['受力 支点', 'note-weight'],
    ['怎么补格', 'note-one-moment'],
    ['道具 交接', 'guide-exchange'],
    ['装订', 'guide-edge'],
    ['蛇形', 'serpentine'],
    ['拟声词', 'sound-graphic'],
    ['画外音', 'note-perception'],
    ['V5 气泡', 'guide-ink'],
    ['气泡 尾巴', 'guide-join'],
  ]) {
    assert.ok(
      findComicSkills(query).some((e) => e.id === id),
      query + ' 应能找到 ' + id,
    )
  }
  assert.deepEqual(findComicSkills('蛇形', '对白与声音'), [])
  assert.deepEqual(findComicSkills('guide-contact', '漫画格设计'), [])
  assert.deepEqual(
    findComicSkills('', '分镜连续性', '连读与补格').map((e) => e.id),
    ['note-first-break', 'note-one-moment', 'action-outcome', 'guide-contact', 'guide-block'],
  )
  assert.deepEqual(findComicSkills('../../secret'), [])
})
