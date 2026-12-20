/** 按声音特征整理拟声效果预设，根据输入文字提供候选样式。 */
import type { SoundCurve } from '@/shared/schema/layer-effects'
import type { Layer } from '@/shared/schema/project'

import type { mangaFonts } from './manga-fonts'
import { defaultSoundCurve, fitSoundBounds, soundUnits } from './sound-lettering'

type Profile = {
  label: string
  sample: string
  hint: string
  family: (typeof mangaFonts)[number]['value']
  weight: NonNullable<Layer['fontWeight']>
  shape: Pick<SoundCurve, 'stretchX' | 'stretchY' | 'skew' | 'ink'>
  outline: number
  // 起伏、弧度和字距都以 em 为单位，独立于目标格尺寸。
  rise: number
  bow: number
  spacing: number
  end: number
  fade: number
  match: RegExp
}

export const soundPresets = {
  impact: {
    label: '重击',
    sample: '砰',
    hint: '宽而重，落在接触点旁。',
    family: 'shout-heavy',
    weight: 900,
    shape: { stretchX: 1.12, stretchY: 1.12, skew: -9, ink: 0.036 },
    outline: 3.5,
    rise: 0.05,
    bow: 0.1,
    spacing: 1.06,
    end: 1.14,
    fade: 1,
    match: /^(砰|嘭|咚|啪(?!嚓)|磅)/u,
  },
  crack: {
    label: '碎裂',
    sample: '喀嚓',
    hint: '起音窄，尾字陡然放大，顺着裂口排。',
    family: 'sfx-impact',
    weight: 900,
    shape: { stretchX: 0.77, stretchY: 1.24, skew: -16, ink: 0.018 },
    outline: 2.5,
    rise: 0.23,
    bow: 0.07,
    spacing: 1.12,
    end: 1.23,
    fade: 1,
    match: /^(喀|咔|啪嚓|咯嘣|咯吱)/u,
  },
  clang: {
    label: '金石',
    sample: '铛',
    hint: '硬边和高挑的收笔，适合清脆的磕碰。',
    family: 'narration-song',
    weight: 900,
    shape: { stretchX: 0.92, stretchY: 1.29, skew: -6, ink: 0.014 },
    outline: 2,
    rise: 0.08,
    bow: 0.11,
    spacing: 1.12,
    end: 0.81,
    fade: 0.92,
    match: /^(当|铛|锵|哐|磕|铿)/u,
  },
  slant: {
    label: '破风',
    sample: '唰',
    hint: '字身向前倾斜，平行于运动方向。',
    family: 'sfx-impact',
    weight: 900,
    shape: { stretchX: 1.48, stretchY: 0.78, skew: -27, ink: 0.009 },
    outline: 2,
    rise: 0.32,
    bow: 0,
    spacing: 1.05,
    end: 1.26,
    fade: 1,
    match: /^(唰|嗖|刷|咻(?![—～ー])|飕)/u,
  },
  step: {
    label: '脚步',
    sample: '踏踏',
    hint: '短扁的字身贴近地面，第二步稍轻。',
    family: 'dialogue-hei',
    weight: 700,
    shape: { stretchX: 1.04, stretchY: 0.78, skew: -4, ink: 0.013 },
    outline: 1.5,
    rise: 0,
    bow: 0.01,
    spacing: 1.36,
    end: 0.83,
    fade: 0.85,
    match: /^(踏|嗒|哒|蹬|噔)/u,
  },
  rumble: {
    label: '轰鸣',
    sample: '轰隆',
    hint: '压宽字面，重音向外扩散。',
    family: 'shout-heavy',
    weight: 700,
    shape: { stretchX: 1.34, stretchY: 1.03, skew: -5, ink: 0.011 },
    outline: 3,
    rise: -0.1,
    bow: 0.13,
    spacing: 1.06,
    end: 0.75,
    fade: 0.82,
    match: /^(轰|隆|轧)/u,
  },
  cloth: {
    label: '衣料',
    sample: '窸窣',
    hint: '细而斜，顺着衣褶和手的去向收小。',
    family: 'thought-kai',
    weight: 400,
    shape: { stretchX: 0.85, stretchY: 1.05, skew: -13 },
    outline: 1,
    rise: 0.11,
    bow: 0.12,
    spacing: 1.12,
    end: 0.79,
    fade: 0.8,
    match: /^(窸|簌|悉|窣|扑簌)/u,
  },
  rip: {
    label: '撕扯',
    sample: '嘶啦',
    hint: '窄长的起音拉出逐渐绷紧的尾音。',
    family: 'dialogue-hei',
    weight: 700,
    shape: { stretchX: 0.66, stretchY: 1.42, skew: -19, ink: 0.004 },
    outline: 1.8,
    rise: 0.27,
    bow: -0.12,
    spacing: 1.25,
    end: 1.19,
    fade: 1,
    match: /^(撕|刺啦|嘶啦|嗤|呲|嚓)/u,
  },
  ambient: {
    label: '细响',
    sample: '沙沙沙',
    hint: '重复声渐小渐轻，留在背景里。',
    family: 'narration-song',
    weight: 400,
    shape: { stretchX: 0.89, stretchY: 1, skew: -4 },
    outline: 1,
    rise: 0.05,
    bow: 0.2,
    spacing: 1.26,
    end: 0.58,
    fade: 0.48,
    match: /^(沙|莎|淅|飒|瑟)/u,
  },
  wind: {
    label: '长风',
    sample: '呼——',
    hint: '拉宽、压薄，让尾音随气流绕开人物。',
    family: 'narration-song',
    weight: 400,
    shape: { stretchX: 1.56, stretchY: 0.8, skew: -19 },
    outline: 1.2,
    rise: 0.11,
    bow: 0.11,
    spacing: 1.01,
    end: 0.76,
    fade: 0.52,
    match: /^(呼|呜|呦|咻)[—～ー]|^(呼呼|呜呜)/u,
  },
  breath: {
    label: '气息',
    sample: '哈…',
    hint: '轻细的口气，靠近嘴边就够了。',
    family: 'thought-kai',
    weight: 400,
    shape: { stretchX: 0.87, stretchY: 1.05, skew: -8 },
    outline: 0.8,
    rise: 0.12,
    bow: 0.16,
    spacing: 1.12,
    end: 0.72,
    fade: 0.58,
    match: /^(哈|呼|嘶|咳|咕|喘|哼)/u,
  },
  drop: {
    label: '水滴',
    sample: '滴答',
    hint: '圆而干净，后一滴低一点，留出静默。',
    family: 'soft-round',
    weight: 500,
    shape: { stretchX: 0.9, stretchY: 1.07, skew: 0 },
    outline: 1.3,
    rise: -0.23,
    bow: 0,
    spacing: 1.37,
    end: 0.76,
    fade: 0.81,
    match: /^(滴|答|嗵|噗通|淙|哗|潺|沥)/u,
  },
  bell: {
    label: '铃音',
    sample: '叮铃',
    hint: '细高的宋体留出字间回响，避免压黑铃口。',
    family: 'narration-song',
    weight: 400,
    shape: { stretchX: 0.8, stretchY: 1.23, skew: 4 },
    outline: 1.25,
    rise: 0.1,
    bow: 0.19,
    spacing: 1.56,
    end: 0.72,
    fade: 0.68,
    match: /^(叮|铃|丁零|啷)/u,
  },
  creak: {
    label: '摩擦',
    sample: '吱嘎',
    hint: '绷细字身，适合绳索、门轴、木头受力。',
    family: 'narration-song',
    weight: 700,
    shape: { stretchX: 0.6, stretchY: 1.32, skew: 11 },
    outline: 1.35,
    rise: 0.18,
    bow: -0.2,
    spacing: 1.24,
    end: 0.9,
    fade: 0.97,
    match: /^(嘎|咯|吱|咿|咂)/u,
  },
  echo: {
    label: '低鸣',
    sample: '嗡——',
    hint: '横向拖长，距声源越远，墨色越淡。',
    family: 'dialogue-hei',
    weight: 500,
    shape: { stretchX: 1.36, stretchY: 0.94, skew: 0 },
    outline: 1,
    rise: 0,
    bow: 0,
    spacing: 1.02,
    end: 0.67,
    fade: 0.35,
    match: /^(嗡|鸣|呜)/u,
  },
} satisfies Record<string, Profile>

export type SoundPreset = keyof typeof soundPresets
export const soundPresetIds = Object.keys(soundPresets) as [SoundPreset, ...SoundPreset[]]

/**
 * 根据拟声词内容推荐适合的音效样式。
 * @example suggestSound(text)
 */
export const suggestSound = (text: string): SoundPreset => {
  const word = text.trim()
  return soundPresetIds.find((id) => soundPresets[id].match.test(word)) ?? 'impact'
}

// 拟声词保存实际排版参数，避免日后修改示例时改变已有书稿。
/**
 * 将音效预设转换为文字样式，可沿用已有曲线。
 * @example soundType(id, original)
 */
export const soundType = (id: SoundPreset, original?: SoundCurve) => {
  const s: Profile = soundPresets[id]
  const curve = original ?? defaultSoundCurve()
  const soundCurve: SoundCurve = {
    ...curve,
    ...(!original ? { autoSpace: true } : {}),
    stretchX: 1,
    stretchY: 1,
    skew: 0,
    ink: 0,
    ...s.shape,
    flow: { rise: s.rise, bow: s.bow, spacing: s.spacing },
    face: s.family === 'narration-song' ? 'song' : 'hei',
    endSize: s.end,
    endOpacity: s.fade,
    outline: s.outline,
  }
  return { fontFamily: s.family, fontWeight: s.weight, soundCurve }
}

/**
 * 查找与当前图层匹配的音效预设，未匹配时返回 undefined。
 * @example currentSound(layer)
 */
export const currentSound = (layer: Layer) => {
  const curve = layer.soundCurve
  if (!curve) return
  return soundPresetIds.find((id) => {
    const s = soundType(id)
    return (
      layer.fontFamily === s.fontFamily &&
      layer.fontWeight === s.fontWeight &&
      (['stretchX', 'stretchY', 'skew', 'ink', 'outline', 'endSize', 'endOpacity'] as const).every(
        (k) => s.soundCurve[k] === curve[k],
      )
    )
  })
}

// 只在新建或主动重排时调整位置。更改样式保留手绘路径，由 fitSoundBounds 重新归一化三个手柄。
/**
 * 根据预设曲线重新安排音效字。
 * @example arrangeSound(layer, id)
 */
export const arrangeSound = (
  layer: Layer,
  id = currentSound(layer) ?? suggestSound(layer.text),
): Layer => {
  const curve = layer.soundCurve
  if (!curve) return layer
  const s = curve.flow ?? soundPresets[id]
  const n = Math.max(1, soundUnits(layer.text).length)
  // 窄而倾斜的字形仍要给相邻字形的顶部留出空间。
  const slant = Math.abs(Math.tan(((curve.skew ?? 0) * Math.PI) / 180))
  const emWidth = (curve.stretchX ?? 1) + 0.38 * slant * (curve.stretchY ?? 1)
  const advance = ((emWidth * (1 + curve.endSize)) / 2) * s.spacing
  const spanEm = n === 1 ? 0.5 : (n - 1) * advance
  // 超长字符串适配时需要计算完整字形，不能只看各字中心。
  const roomEm = Math.max(
    2,
    (emWidth + (1 + slant) * (curve.stretchY ?? 1)) * Math.max(1, curve.endSize) * 1.1,
  )
  const em = Math.max(
    8,
    Math.min(layer.fontSize, Math.floor((10000 - 2 * curve.outline) / (spanEm + roomEm))),
  )
  const span = spanEm * em
  const rise = s.rise * em * (n === 1 ? 0.3 : Math.min(4, n - 1))
  const width = span + 2 * em
  const height = 3 * em
  const x = layer.x + (layer.width - width) / 2
  const y = layer.y + (layer.height - height) / 2
  if (width > 10000 || Math.abs(x) > 10000 || Math.abs(y) > 10000) return layer
  const inset = em / width
  // 只有两个字时，拱形过高会使两个字相对倾倒。
  let bow = s.bow
  if (n === 1) {
    bow = 0
  }
  if (n === 2) {
    bow *= 0.14
  }
  const points: SoundCurve['points'] = [
    [inset, 0.5 + rise / height / 2],
    [0.5, 0.5 - (bow * em * 2) / height],
    [1 - inset, 0.5 - rise / height / 2],
  ]
  const fitted = fitSoundBounds({
    ...layer,
    x,
    y,
    width,
    height,
    fontSize: em,
    soundCurve: { ...curve, points },
  })
  const left = layer.x + (layer.width - fitted.width) / 2
  const top = layer.y + (layer.height - fitted.height) / 2
  if (Math.abs(left) > 10000 || Math.abs(top) > 10000) return layer
  return { ...fitted, x: left, y: top }
}

/**
 * 在指定图层范围内调整音效字的布局和尺寸。
 * @example soundInBox(layer, id)
 */
export const soundInBox = (layer: Layer, id: SoundPreset) => {
  const initial = { ...layer, ...soundType(id), vertical: false, strokeWidth: 0 }
  let result = arrangeSound(initial, id)
  for (let i = 0; i < 3; i++) {
    const ratio = Math.min(initial.width / result.width, initial.height / result.height)
    if (ratio >= 1 || result.fontSize <= 8) {
      break
    }
    result = arrangeSound(
      { ...initial, fontSize: Math.max(8, Math.floor(result.fontSize * ratio)) },
      id,
    )
  }
  return result
}

/**
 * 合并音效字属性修改并重新计算排布。
 * @example soundEdit(layer, patch)
 */
export const soundEdit = (layer: Layer, patch: Partial<Layer>): Partial<Layer> => {
  const changed = { ...layer, ...patch }
  if (!changed.soundCurve?.autoSpace) return patch
  const { x, y, width, height, fontSize, soundCurve } = arrangeSound(changed)
  return { ...patch, x, y, width, height, fontSize, soundCurve }
}
