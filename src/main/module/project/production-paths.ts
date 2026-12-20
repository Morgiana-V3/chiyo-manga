/** 根据作品名生成适合本机文件系统的默认路径，保留作者自行选择的保存位置。 */
import { mkdirSync } from 'node:fs'
import { extname, join } from 'node:path'

/**
 * 生成可用于文件系统的作品名称，清理后为空时使用“未命名漫画”。
 * @example productionName(name)
 */
export const productionName = (name: string) => {
  const cleaned = Array.from(name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim())
    .slice(0, 96)
    .join('')
    .replace(/[. ]+$/u, '')
  if (!cleaned) return '未命名漫画'
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(cleaned) ? '_' + cleaned : cleaned
}

// 这里只建议默认位置。作者明确选择的路径和原文件保存操作继续使用各自的目标。
/**
 * 按作品和交付分区生成默认保存路径。
 * @example productionPath({ desktop, title, file, section })
 */
export const productionPath = ({
  desktop,
  title,
  file,
  section,
}: {
  desktop: string
  title: string
  file?: string
  section?: '漫画原页' | '素材'
}) => {
  const name = productionName(title)
  const folder = join(desktop, '漫画产物', name, section ?? '')
  const suffix = file && /^\.[a-z0-9]{1,10}$/iu.test(extname(file)) ? extname(file) : ''
  const leaf = file
    ? productionName(file.slice(0, file.length - suffix.length)) + suffix
    : name + '.chiyo'
  try {
    mkdirSync(folder, { recursive: true })
    return join(folder, leaf)
  } catch {
    // 桌面无法写入时仍允许作者通过另存为选择其他位置。
    return join(desktop, leaf)
  }
}
