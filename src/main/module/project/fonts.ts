/** 按文件签名和大小校验字体，为工程生成带摘要的字体记录和原始字节。 */
import { readFileSync, statSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

import { fileLimits, megabyte } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { projectFontSchema } from '@/shared/model'

/**
 * 读取并校验字体内容，拒绝格式不符和超过 64 MiB 的文件。
 * @example readFont(path)
 */
export const readFont = (path: string) => {
  if (statSync(path).size > fileLimits.fontBytes) {
    throw new UserIssue('单个字体不能超过 ' + fileLimits.fontBytes / megabyte + ' MB')
  }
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
  ) {
    throw new UserIssue('字体格式与文件内容不匹配', 'INVALID_INPUT')
  }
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
