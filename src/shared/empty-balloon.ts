/** 定义空白气泡参考的形态与参数，将可选气泡要求转成生图说明。 */
import { z } from 'zod'

export const emptyBalloonTypes = {
  oval: [
    '对白',
    'a gently asymmetric vertical oval, with a short curved pointed tail toward the speaker',
  ],
  round: ['短答', 'a small nearly circular balloon with a thin ink contour'],
  whisper: ['耳语', 'a slim oval whisper bubble outlined in short, clearly separated black dashes'],
  cloud: [
    '心声',
    'a scalloped cloud thought bubble with three diminishing white circles leading to the temple',
  ],
  shout: [
    '喊声',
    'an explosive manga starburst with sharp varied ink spikes and ample room in the centre',
  ],
  shiver: ['发颤', 'a quivering vertical speech balloon outlined with tight trembling pen strokes'],
  double: [
    '连说两句',
    'two vertical stacked white ovals joined at a narrow waist with one short tail',
  ],
  broadcast: [
    '广播',
    'an angular electronic octagonal speech balloon with one lightning-bolt tail',
  ],
  black: [
    '黑底反白',
    'a solid black vertical balloon with a fine white outline and a short black tail',
  ],
  aside: ['旁白', 'a tall slender straight-edged white rectangular narrator caption with no tail'],
  flash: [
    '放射心声',
    'a white oval thought balloon edged by fine tapered radiating pen lines like a sea urchin',
  ],
  haze: [
    '不安',
    'an elongated ghostly white balloon with a loose undulating ink outline and a drifting tail',
  ],
} as const
type Kind = keyof typeof emptyBalloonTypes
export const emptyBalloonSchema = z.object({
  /** 需要在画面中预留的空白气泡样式。 */
  kind: z.enum(Object.keys(emptyBalloonTypes) as [Kind, ...Kind[]]),
  /** 气泡预留在画面左侧或右侧。 */
  side: z.enum(['left', 'right']),
})
export type EmptyBalloon = z.infer<typeof emptyBalloonSchema>

/**
 * 根据空白气泡要求生成提示词，未指定时返回空字符串。
 * @example emptyBalloonInstruction(spec)
 */
export const emptyBalloonInstruction = (spec?: EmptyBalloon) => {
  if (!spec) return ''
  const { kind, side } = spec
  const focus =
    kind === 'aside' ? 'empty caption box, rectangle, narration box' : '1.35::empty speech bubble::'
  return [
    focus +
      ', one single blank ' +
      (kind === 'aside' ? 'caption' : 'balloon') +
      ' on the ' +
      side +
      ' of this panel.',
    'Draw ' + emptyBalloonTypes[kind][1] + '.',
    'Keep the entire shape inside the frame, clear of faces, hands and important objects.',
    'Completely empty ' +
      (kind === 'black' ? 'black' : 'white') +
      ' interior reserved for the typesetter. No text, letters or punctuation.',
  ].join(' ')
}

// 只在提交时排除独立出现的冲突标签，保留草稿原文。
/**
 * 移除与空白气泡要求冲突的负面提示词，未指定时保留原文。
 * @example balloonNegative(negative, spec)
 */
export const balloonNegative = (negative: string, spec?: EmptyBalloon) => {
  if (!spec) return negative
  const exclude =
    spec.kind === 'aside'
      ? /^(?:captions?|narration box|caption box)$/i
      : /^(?:(?:empty|blank) )?(?:speech|thought)[ _](?:bubbles?|balloons?)$/i
  const tags = negative
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t && !exclude.test(t))
  return [
    ...new Set([
      ...tags,
      'text',
      'lettering',
      'ellipsis',
      ...(spec.kind === 'aside' ? ['speech bubble'] : []),
    ]),
  ].join(', ')
}
