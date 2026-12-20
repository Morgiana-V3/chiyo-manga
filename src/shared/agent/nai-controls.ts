/** 把工程中的采样与提示词设置转换为 NovelAI 生成参数。 */
import { samplers } from '@/shared/config/nai-sampling'
import type { GenerationInput } from '@/shared/schema/project'

/**
 * 按生成服务和图生图状态整理采样及噪声调度参数。
 * @example naiSampling(input)
 */
export const naiSampling = (
  input: Pick<
    GenerationInput,
    'sampler' | 'noiseSchedule' | 'cfgRescale' | 'provider' | 'sourceAssetId'
  >,
) => {
  const isHost = input.provider !== 'nai-precise'
  let schedule = input.noiseSchedule ?? (isHost ? 'native' : 'karras')
  if (input.sourceAssetId && (isHost || schedule === 'native')) {
    schedule = 'karras'
  }
  return {
    sampler: input.sampler ?? samplers[0],
    noise_schedule: schedule,
    cfg_rescale: input.cfgRescale ?? 0,
  }
}
const commonHeavy =
  'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page'
const light = {
  'v4.5':
    'lowres, artistic error, scan artifacts, worst quality, bad quality, jpeg artifacts, multiple views, very displeasing, too many watermarks, negative space, blank page',
  v5: 'lowres, bad hands, bad anatomy, artistic error, sepia, white haze, worst quality, very displeasing, jpeg artifacts, 0::ai-generated::',
}
const join = (left: string, right: string) => {
  return [left.trim().replace(/,+$/, ''), right.trim()].filter(Boolean).join(', ')
}

/**
 * 根据版本、质量选项和负面预设生成 NovelAI 正负提示词。
 * @example naiPrompts({ base, negative, version, isQuality, uc })
 */
export const naiPrompts = ({
  base,
  negative,
  version,
  isQuality = false,
  uc = 'none',
}: {
  base: string
  negative: string
  version: 'v4.5' | 'v5'
  isQuality?: boolean
  uc?: 'none' | 'light' | 'heavy' | 'human'
}) => {
  if (isQuality) {
    const tags =
      version === 'v4.5'
        ? 'location, very aesthetic, masterpiece, no text'
        : 'very aesthetic, masterpiece, no text'
    const text = /(?:^|[,|.!?。！？\n])\s*(?=Text:(?!:))/i.exec(base)
    if (text) {
      const at = text.index + text[0].length
      base = join(join(base.slice(0, at), tags), base.slice(at))
    } else {
      base = join(base, tags)
    }
  }
  const presets = {
    none: '',
    light: light[version],
    heavy: commonHeavy,
    human: commonHeavy + ', @_@, mismatched pupils, glowing eyes, bad anatomy',
  }
  return { base, negative: uc === 'none' ? negative : join(negative, presets[uc]) }
}
