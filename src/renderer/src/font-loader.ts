import { ref } from 'vue'
import type { ProjectFont } from '../../shared/model'
export const fontRevision = ref(0)
const faces = new Map<string, { hash: string; face: FontFace; ready: Promise<FontFace> }>()
export function ensureFont(font: ProjectFont) {
  const current = faces.get(font.id)
  if (current?.hash === font.sha256) return current.ready
  if (current) document.fonts.delete(current.face)
  const face = new FontFace('Chiyo-' + font.id, `url("chiyo://font/${font.id}")`)
  document.fonts.add(face)
  const ready = face
    .load()
    .then((loaded) => {
      fontRevision.value++
      return loaded
    })
    .catch((e) => {
      faces.delete(font.id)
      document.fonts.delete(face)
      throw e
    })
  faces.set(font.id, { face, hash: font.sha256, ready })
  return ready
}
