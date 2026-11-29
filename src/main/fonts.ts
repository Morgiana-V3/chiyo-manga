import { readFileSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { projectFontSchema } from '../shared/model'

export function readFont(path: string) {
  if (statSync(path).size > 64 * 1024 * 1024) throw new Error('单个字体不能超过 64 MB')
  const bytes = readFileSync(path)
  const format = extname(path).slice(1).toLowerCase()
  const signature = bytes.toString('ascii', 0, 4)
  if (
    bytes.length < 12 ||
    !(
      (format === 'ttf' && bytes.readUInt32BE(0) === 0x10000) ||
      (format === 'otf' && signature === 'OTTO') ||
      (format === 'woff2' && signature === 'wOF2')
    )
  )
    throw new Error('字体格式与文件内容不匹配')
  const id = randomUUID()
  return {
    bytes,
    font: projectFontSchema.parse({
      id,
      name: basename(path, extname(path)).slice(0, 200),
      format,
      path: `fonts/${id}.${format}`,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    }),
  }
}
