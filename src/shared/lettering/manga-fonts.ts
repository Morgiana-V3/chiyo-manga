/** 整理漫画排字的字体、字重和说话人风格，供文字编辑与输出共用。 */
import type { Layer, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { isLayerLocked } from '@/shared/layer/layers'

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

/**
 * 根据工程字体标识生成浏览器使用的字体族名。
 * @example fontFamily(id)
 */
export const fontFamily = (id?: string) => {
  const preset = mangaFonts.find((p) => p.value === id)
  if (preset) return preset.family
  if (!id) return '"Microsoft YaHei", sans-serif'
  // 工程内字体使用唯一编号，本机字体族名始终加引号以免误解为关键字。
  const name = /^[a-f\d-]{36}$/i.test(id) ? 'Chiyo-' + id : id
  return '"' + name.replace(/["\\]/g, '\\$&').replace(/[\r\n\f]/g, ' ') + '", sans-serif'
}

/**
 * 根据图层文字样式计算字重。
 * @example fontWeight(l)
 */
export const fontWeight = (l: Layer) => {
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
  'balanceDialogue',
  'compactPunctuation',
  'letterSpacing',
  'lineHeight',
] as const

/**
 * 从整个工程找出与来源气泡属于同一说话人的气泡。
 * @example speakerBalloons(project, source)
 */
export const speakerBalloons = (project: Project, source: Layer) => {
  return project.pages.flatMap((page) =>
    page.layers
      .filter(
        (l) =>
          l.kind === 'balloon' && l.speaker === source.speaker && !isLayerLocked(page.layers, l),
      )
      .map((layer) => ({ page, layer })),
  )
}

/**
 * 列出同步说话人样式时实际会变化的气泡。
 * @example speakerStyleChanges(project, source)
 */
export const speakerStyleChanges = (project: Project, source: Layer) => {
  return speakerBalloons(project, source).filter(({ layer }) =>
    styleKeys.some((k) => layer[k] !== source[k]),
  )
}

/**
 * 将来源气泡的说话人样式同步到同一角色的其他气泡。
 * @example syncSpeakerStyle(project, source)
 */
export const syncSpeakerStyle = (project: Project, source: Layer) => {
  if (source.kind !== 'balloon' || !source.speaker?.trim()) {
    throw new UserIssue('请先选择有说话人的气泡')
  }
  let count = 0
  for (const { layer } of speakerStyleChanges(project, source)) {
    for (const key of styleKeys) {
      if (source[key] === undefined) {
        delete layer[key]
      } else {
        Object.assign(layer, { [key]: source[key] })
      }
    }
    count++
  }
  return count
}

// 无框台词直接画在底图上，描边需与字色相反，同时兼容旧工程里的自定义颜色。
/**
 * 按文字颜色选择便于辨识的外描边颜色。
 * @example letteringHalo(ink)
 */
export const letteringHalo = (ink: string) => {
  if (ink === 'none') return
  const rgb = Number.parseInt(ink.slice(1), 16)
  const gray = (rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114
  return gray >= 128000 ? '#171717' : '#ffffff'
}

// 同一声线可以搭配不同气泡。预设只修改排字风格，保留尾巴、说话人、方向、内容和字号。
export const voiceTypes = ['speech', 'inner', 'caption', 'shout', 'whisper', 'broadcast'] as const
type VoiceType = (typeof voiceTypes)[number]
export const dialogueVoices: Record<
  VoiceType,
  {
    name: string
    sample: string
    hint: string
    family: (typeof mangaFonts)[number]['value']
    weight: 400 | 500 | 700 | 900
    tracking: number
  }
> = {
  speech: {
    name: '交谈',
    sample: '等一下',
    hint: '黑体，普通对话和同一个人接着说的话',
    family: 'dialogue-hei',
    weight: 400,
    tracking: 0,
  },
  inner: {
    name: '心声',
    sample: '难道',
    hint: '楷体，留给没说出口的念头',
    family: 'thought-kai',
    weight: 400,
    tracking: 0.015,
  },
  caption: {
    name: '旁白',
    sample: '翌日',
    hint: '宋体，叙述和时间提示',
    family: 'narration-song',
    weight: 400,
    tracking: 0.03,
  },
  shout: {
    name: '喊声',
    sample: '站住',
    hint: '特黑，短促的呼喊和打断',
    family: 'shout-heavy',
    weight: 900,
    tracking: 0,
  },
  whisper: {
    name: '低语',
    sample: '小声点',
    hint: '常规黑体略疏，适合压低声音',
    family: 'dialogue-hei',
    weight: 400,
    tracking: 0.075,
  },
  broadcast: {
    name: '播报',
    sample: '请注意',
    hint: '加重黑体，适合广播、设备提示或录音',
    family: 'dialogue-hei',
    weight: 700,
    tracking: 0.04,
  },
}

/**
 * 根据语气预设和字号生成气泡排字样式。
 * @example voiceStyle(voice, size)
 */
export const voiceStyle = (voice: VoiceType, size: number) => {
  const style = dialogueVoices[voice]
  return {
    fontFamily: style.family,
    fontWeight: style.weight,
    letterSpacing: Math.round(size * style.tracking * 10) / 10,
  }
}

/**
 * 根据现有图层属性查找匹配的语气预设。
 * @example currentVoice(layer)
 */
export const currentVoice = (layer: Layer) => {
  return voiceTypes.find((v) => {
    const style = voiceStyle(v, layer.fontSize)
    return (
      layer.fontFamily === style.fontFamily &&
      fontWeight(layer) === style.fontWeight &&
      Math.abs((layer.letterSpacing ?? 0) - style.letterSpacing) < 0.06
    )
  })
}
