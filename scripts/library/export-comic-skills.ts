/** 以稳定的技能编号导出写作工具可检索的 Markdown 文件，保留条目之间的链接。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  comicCategories,
  comicSkills,
  findComicSkills,
  relatedSkills,
  skillMarkdown,
  type ComicSkill,
} from '@/shared/library/comic-skills'

import { libraryOutput } from './library-output'

// 文件名取自固定编号，即使课程改名或移动也能继续引用。插图保留在应用内。
const output = join(libraryOutput, '漫画技巧')
const articles = join(output, 'articles')
mkdirSync(articles, { recursive: true })
const index = [
  '# 千代 · 漫画技巧',
  '共 ' +
    comicSkills.length +
    ' 条。选择下方主题里的文章阅读。图例附文字说明，查看原图和前后对照请打开千代资料库。',
]

const link = (item: ComicSkill, folder = '') => {
  return '- [' + item.name + '](' + folder + item.id + '.md)'
}
for (const category of comicCategories) {
  index.push('## ' + category.name)
  for (const topic of category.topics) {
    const entries = findComicSkills('', category.name, topic)
    index.push('### ' + topic, entries.map((item) => link(item, 'articles/')).join('\n'))
    for (const item of entries) {
      const related = relatedSkills(item)
      const text = [skillMarkdown(item)]
      if (related.length) {
        text.push('## 关联阅读', related.map((other) => link(other)).join('\n'))
      }
      writeFileSync(join(articles, item.id + '.md'), text.join('\n\n') + '\n')
    }
  }
}
const destination = join(output, '目录.md')
writeFileSync(destination, index.join('\n\n') + '\n')
console.log(destination, comicSkills.length + ' 条漫画技巧')
