import { mkdirSync } from 'node:fs'
import { extname, join } from 'node:path'

export function productionName(name: string) {
  const cleaned = Array.from(name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim())
    .slice(0, 96)
    .join('')
    .replace(/[. ]+$/u, '')
  if (!cleaned) return '未命名漫画'
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(cleaned) ? '_' + cleaned : cleaned
}

// Only proposes a destination. Explicit user choices and Ctrl+S keep their own path.
export function productionPath(
  desktop: string,
  title: string,
  file?: string,
  section?: '漫画原页' | '素材',
) {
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
    // Still offer Save As if the Desktop has been made read-only.
    return join(desktop, leaf)
  }
}
