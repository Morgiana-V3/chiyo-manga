/** 从参考素材原文件生成尺寸索引，保证缩略图在异步解码前已经占好位置。 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import sharp from 'sharp'
import { format } from 'prettier'

import { atomicFile } from '@/main/lib/atomic-file'

const directory = resolve('src/renderer/public/reference')
const destination = resolve('src/renderer/src/service/library/reference-sizes.generated.json')
const collectSizes = async () => {
  const sizes: Record<string, { width: number; height: number }> = {}
  const names = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile() && /\.(png|jpe?g|webp|avif)$/i.test(file.name))
    .map((file) => relative(directory, join(file.parentPath, file.name)).replaceAll('\\', '/'))
    .sort()
  for (const name of names) {
    const { width, height } = await sharp(join(directory, name)).metadata()
    if (!width || !height) {
      throw new Error('无法读取参考图尺寸 ' + name)
    }
    sizes[name] = { width, height }
  }
  const json = await format(JSON.stringify(sizes), { parser: 'json', printWidth: 100 })
  if (
    !existsSync(destination) ||
    readFileSync(destination, 'utf8').replaceAll('\r\n', '\n') !== json
  ) {
    atomicFile.replace(destination, json)
  }
  console.log('已核对 ' + names.length + ' 张参考图的原始尺寸')
}
collectSizes().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
