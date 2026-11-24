import type { GenerationInput } from './model'

export const samplers = [
  'k_euler_ancestral',
  'k_euler',
  'k_dpmpp_2s_ancestral',
  'k_dpmpp_2m_sde',
  'k_dpmpp_2m',
  'k_dpmpp_sde',
] as const
export const samplerNames = [
  'Euler Ancestral',
  'Euler',
  'DPM++ 2S Ancestral',
  'DPM++ 2M SDE',
  'DPM++ 2M',
  'DPM++ SDE',
]
export const schedules = ['native', 'karras', 'exponential', 'polyexponential'] as const
export const formats = [
  ['竖幅', 832, 1216],
  ['横幅', 1216, 832],
  ['方形', 1024, 1024],
  ['大竖幅', 1024, 1536],
  ['大横幅', 1536, 1024],
  ['大方形', 1472, 1472],
  ['小竖幅', 512, 768],
  ['小横幅', 768, 512],
  ['小方形', 640, 640],
  ['竖幅壁纸', 1088, 1920],
  ['横幅壁纸', 1920, 1088],
] as const

export function naiSampling(
  input: Pick<
    GenerationInput,
    'sampler' | 'noiseSchedule' | 'cfgRescale' | 'provider' | 'sourceAssetId'
  >,
) {
  const host = input.provider !== 'nai-precise'
  let schedule = input.noiseSchedule ?? (host ? 'native' : 'karras')
  if (input.sourceAssetId && (host || schedule === 'native')) schedule = 'karras'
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
function join(left: string, right: string) {
  return [left.trim().replace(/,+$/, ''), right.trim()].filter(Boolean).join(', ')
}
export function naiPrompts(
  base: string,
  negative: string,
  version: 'v4.5' | 'v5',
  quality: boolean = false,
  uc: 'none' | 'light' | 'heavy' | 'human' = 'none',
) {
  if (quality) {
    const tags =
      version === 'v4.5'
        ? 'location, very aesthetic, masterpiece, no text'
        : 'very aesthetic, masterpiece, no text'
    const text = /(?:^|[,|.!?。！？\n])\s*(?=Text:(?!:))/i.exec(base)
    if (text) {
      const at = text.index + text[0].length
      base = join(join(base.slice(0, at), tags), base.slice(at))
    } else base = join(base, tags)
  }
  const presets = {
    none: '',
    light: light[version],
    heavy: commonHeavy,
    human: commonHeavy + ', @_@, mismatched pupils, glowing eyes, bad anatomy',
  }
  return { base, negative: uc === 'none' ? negative : join(negative, presets[uc]) }
}
