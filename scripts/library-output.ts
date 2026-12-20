/** 解析独立资料库的导出目录，隔离书稿文件和应用构建产物。 */
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// 离线资料独立存放，避免覆盖作品和应用构建产物。
export const libraryOutput = resolve(
  process.env.CHIYO_LIBRARY_DIR || join(homedir(), 'Documents', '千代资料库'),
)
