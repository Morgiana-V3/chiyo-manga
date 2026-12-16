import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { unzipSync, strFromU8 } from 'fflate'
import { projectSchema, validateProject } from '../shared/model'

export function checkArchiveSize(bytes: number) {
  if (bytes > 512 * 1024 * 1024) {
    throw new Error('工程文件不能超过 512 MB')
  }
}

export function readProjectArchive(path: string) {
  checkArchiveSize(statSync(path).size)
  let expanded = 0
  const files = unzipSync(readFileSync(path), {
    filter(entry) {
      expanded += entry.originalSize
      if (expanded > 1024 * 1024 * 1024) {
        throw new Error('工程解压大小超过 1 GB')
      }
      return (
        entry.name === 'project.json' ||
        /^fonts\/[0-9a-f-]{36}\.(ttf|otf|woff2)$/.test(entry.name) ||
        /^assets\/[0-9a-f-]{36}\.png$/.test(entry.name)
      )
    },
  })
  if (!files['project.json']) {
    throw new Error('不是有效的 Chiyo 工程')
  }
  const project = projectSchema.parse(JSON.parse(strFromU8(files['project.json'])))
  validateProject(project)
  for (const asset of project.assets) {
    const image = files[`assets/${asset.id}.png`]
    if (!image || createHash('sha256').update(image).digest('hex') !== asset.sha256) {
      throw new Error(`素材损坏或缺失：${asset.name}`)
    }
  }
  for (const font of project.fonts ?? []) {
    const bytes = files[font.path]
    if (!bytes || createHash('sha256').update(bytes).digest('hex') !== font.sha256)
      throw new Error('字体损坏或缺失：' + font.name)
  }
  return { project, files }
}
