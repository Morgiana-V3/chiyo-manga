/** 列出配方中可接受的 NovelAI 采样器和噪声调度标识及其显示名称。 */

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
