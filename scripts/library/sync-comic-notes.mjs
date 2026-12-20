/** 汇总本地漫画笔记，生成桌面进程和资料库脚本共用的静态索引。 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../../src/shared/comic-notes/', import.meta.url)
const notes = {}
for (const name of readdirSync(root)
  .filter((file) => file.endsWith('.md'))
  .sort()) {
  const text = readFileSync(new URL(name, root), 'utf8').replaceAll('\r\n', '\n').trim()
  if (!/^[a-z]+(?:-[a-z]+)*\.md$/u.test(name) || !/^# [^\n]+\n\n[^\n]+\n\n## /u.test(text)) {
    throw new Error(name + ' 需要英文短横线文件名、一级标题、单段简介和二级标题')
  }
  notes['note-' + name.slice(0, -3)] = text
}

// 在构建前整理静态数据，让主进程、渲染端和脚本在运行时共用同一份内容。
const output = new URL('../../src/shared/library/comic-notes.generated.json', import.meta.url)
const json = JSON.stringify(notes, null, 2) + '\n'
if (!existsSync(output) || readFileSync(output, 'utf8').replaceAll('\r\n', '\n') !== json) {
  writeFileSync(output, json)
}
console.log('已收录 ' + Object.keys(notes).length + ' 篇漫画技巧')
