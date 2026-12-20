/** 为当前工程加载和释放浏览器字体，丢弃切换工程前仍在等待的加载结果。 */
import { readonly, ref } from 'vue'

import type { ProjectFont } from '@/shared/model'

const loadedRevision = ref(0)
const faces = new Map<string, { hash: string; face: FontFace; ready: Promise<FontFace> }>()

/**
 * 按需加载并注册工程字体，同一字体复用已有的加载任务。
 * @example await fontLoader.ensureFont(font)
 */
const ensureFont = (font: ProjectFont) => {
  const current = faces.get(font.id)
  if (current?.hash === font.sha256) return current.ready
  if (current) {
    document.fonts.delete(current.face)
  }
  const face = new FontFace('Chiyo-' + font.id, `url("chiyo://font/${font.id}")`)
  document.fonts.add(face)
  const ready = face
    .load()
    .then((loaded) => {
      if (faces.get(font.id)?.face === face) {
        loadedRevision.value++
      }
      return loaded
    })
    .catch((e) => {
      // 同一编号可能已在另一个工程中重新载入，旧的失败回调不能删除替换后的字体。
      if (faces.get(font.id)?.face === face) {
        faces.delete(font.id)
      }
      document.fonts.delete(face)
      throw e
    })
  faces.set(font.id, { face, hash: font.sha256, ready })
  return ready
}

const fontRevision = readonly(loadedRevision)

/**
 * 释放不再使用的浏览器字体，保留工程中未变化的字体。
 * @example fontLoader.releaseUnusedFonts(fonts)
 */
const releaseUnusedFonts = (fonts: ProjectFont[]) => {
  const current = new Map(fonts.map((font) => [font.id, font.sha256]))
  for (const [id, entry] of faces) {
    if (current.get(id) === entry.hash) {
      continue
    }
    document.fonts.delete(entry.face)
    faces.delete(id)
  }
}

export { fontRevision }

/**
 * 按工程需要加载和释放本机字体。
 * @example await fontLoader.ensureFont(font)
 */
const fontLoader = { ensureFont, releaseUnusedFonts }

export { fontLoader }
