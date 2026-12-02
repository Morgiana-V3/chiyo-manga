import type { Layer, Project } from './model'
import { isLayerLocked } from './layers'

export const mangaFonts = [
  {
    value: 'dialogue-hei',
    label: '常规对白 · 黑体',
    family: '"Source Han Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
  },
  {
    value: 'soft-round',
    label: '日常柔圆',
    family:
      '"GenSenRounded SC", "思源柔圆", "Gen Jyuu Gothic", "源柔ゴシック", "YouYuan", "Microsoft YaHei", sans-serif',
  },
  {
    value: 'narration-song',
    label: '旁白独白 · 宋体',
    family: '"Source Han Serif SC", "Noto Serif CJK SC", "SimSun", serif',
  },
  {
    value: 'thought-kai',
    label: '心声回忆 · 楷体',
    family: '"LXGW WenKai", "霞鹜文楷", "KaiTi", serif',
  },
  {
    value: 'shout-heavy',
    label: '喊叫强调 · 特黑',
    family: '"Source Han Sans SC Heavy", "Source Han Sans SC", "SimHei", sans-serif',
  },
  {
    value: 'sfx-impact',
    label: '冲击拟声',
    family: '"源暎ラテゴ", "GenEi LateGo", "Impact", "SimHei", sans-serif',
  },
] as const

export function fontFamily(id?: string) {
  const preset = mangaFonts.find((p) => p.value === id)
  if (preset) return preset.family
  if (!id) return '"Microsoft YaHei", sans-serif'
  // UUIDs are reserved for archived faces. Always quote local family names.
  const name = /^[a-f\d-]{36}$/i.test(id) ? 'Chiyo-' + id : id
  return '"' + name.replace(/["\\]/g, '\\$&').replace(/[\r\n\f]/g, ' ') + '", sans-serif'
}
export function fontWeight(l: Layer) {
  return (
    l.fontWeight ?? (l.fontFamily === 'shout-heavy' || l.fontFamily === 'sfx-impact' ? 900 : 400)
  )
}
const styleKeys = [
  'fontFamily',
  'fontWeight',
  'fontSize',
  'vertical',
  'tateChuYoko',
  'verticalLanguage',
  'verticalRuby',
  'letterSpacing',
  'lineHeight',
] as const

export function speakerBalloons(project: Project, source: Layer) {
  return project.pages.flatMap((page) =>
    page.layers
      .filter(
        (l) =>
          l.kind === 'balloon' && l.speaker === source.speaker && !isLayerLocked(page.layers, l),
      )
      .map((layer) => ({ page, layer })),
  )
}
export function speakerStyleChanges(project: Project, source: Layer) {
  return speakerBalloons(project, source).filter(({ layer }) =>
    styleKeys.some((k) => layer[k] !== source[k]),
  )
}
export function syncSpeakerStyle(project: Project, source: Layer) {
  if (source.kind !== 'balloon' || !source.speaker?.trim())
    throw new Error('请先选择有说话人的气泡')
  let count = 0
  for (const { layer } of speakerStyleChanges(project, source)) {
    for (const key of styleKeys) {
      if (source[key] === undefined) delete layer[key]
      else Object.assign(layer, { [key]: source[key] })
    }
    count++
  }
  return count
}
