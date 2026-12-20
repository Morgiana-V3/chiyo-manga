/** 约定对话服务、模型和推理强度的配置格式，生成可读的选项标签。 */
import { z } from 'zod'

export const aiProviders = {
  openai: { label: 'OpenAI · GPT', baseUrl: 'https://api.openai.com/v1' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com' },
  anthropic: { label: 'Anthropic · Claude', baseUrl: 'https://api.anthropic.com/v1' },
  gemini: {
    label: 'Google · Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
  grok: { label: 'xAI · Grok', baseUrl: 'https://api.x.ai/v1' },
  qwen: {
    label: '通义千问 · 百炼（北京）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  },
  glm: { label: '智谱 · GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  kimi: { label: '月之暗面 · Kimi', baseUrl: 'https://api.moonshot.cn/v1' },
  hunyuan: { label: '腾讯混元 · HY', baseUrl: 'https://tokenhub.tencentmaas.com/v1' },
  'openai-compatible': { label: '自定义 · OpenAI 兼容', baseUrl: 'https://api.openai.com/v1' },
} as const
export type AiProvider = keyof typeof aiProviders

export const presets = {
  openai: [
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.2-astra',
    'gpt-5.5',
    'gpt-5.4',
    'gpt-5.4-mini',
    'gpt-4.1',
  ],
  deepseek: ['deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-chat', 'deepseek-reasoner'],
  gemini: [
    'gemini-3.1-pro-preview',
    'gemini-3-flash-preview',
    'gemini-2.5-pro',
    'gemini-2.5-flash',
  ],
  anthropic: ['claude-opus-4-7', 'claude-sonnet-4-6', 'claude-haiku-4-5'],
  grok: ['grok-4.3', 'grok-3-mini'],
  qwen: ['qwen4-max', 'qwen3-max', 'qwen-plus', 'qwen-flash'],
  glm: ['glm-5', 'glm-4.7', 'glm-4.6'],
  kimi: ['kimi-k3', 'kimi-k2.5'],
  hunyuan: ['hy3', 'hy4-flash', 'hy4'],
} satisfies Record<Exclude<AiProvider, 'openai-compatible'>, string[]>

const effortLabels = {
  auto: '自动',
  enabled: '开启',
  none: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高 (xhigh)',
  max: '最高 (max)',
  ultra: 'Ultra (ultra)',
} as const
type ReasoningEffort = keyof typeof effortLabels
export const effortSchema = z.enum(
  Object.keys(effortLabels) as [ReasoningEffort, ...ReasoningEffort[]],
)
export const providerSchema = z.enum(Object.keys(aiProviders) as [AiProvider, ...AiProvider[]])
export const profileIdSchema = z.union([z.literal('primary'), z.string().uuid()])
export const agentModelId = z.string().trim().min(1).max(150)
export const chatProfileSchema = z.object({
  /** 本机服务配置标识，关联对应的访问凭据。 */
  id: profileIdSchema,
  /** 供作者识别服务的显示名称。 */
  name: z.string().trim().max(80),
  /** 服务采用的对话接口类型。 */
  provider: providerSchema,
  /** 当前服务的接口根地址。 */
  baseUrl: z.string().trim().min(1),
  /** 该服务可选择的模型列表。 */
  models: z.array(agentModelId),
  /** 该服务当前选择的模型。 */
  model: agentModelId.optional(),
  /** 各模型分别保存的推理强度。 */
  efforts: z.record(agentModelId, effortSchema),
})
export type ChatProfile = z.infer<typeof chatProfileSchema>

/**
 * 根据服务地址匹配模型服务商，忽略地址末尾的斜线。
 * @example providerForUrl('https://api.openai.com/v1')
 */
export const providerForUrl = (raw: string): AiProvider => {
  return (
    (Object.keys(aiProviders) as AiProvider[]).find(
      (id) => aiProviders[id].baseUrl === raw.replace(/\/+$/, ''),
    ) ?? 'openai-compatible'
  )
}

/**
 * 将当前模型的推理强度转换为界面标签。
 * @example effortLabel(model, effort)
 */
export const effortLabel = (model: string, effort: ReasoningEffort) => {
  if (effort === 'max' && /(?:^|\/)gpt-6/i.test(model)) return 'Ultra (max)'
  return effortLabels[effort]
}
const standard: ReasoningEffort[] = ['low', 'medium', 'high']

/**
 * 列出指定服务商和模型支持的推理强度。
 * @example reasoningLevels(provider, model)
 */
export const reasoningLevels = (provider: AiProvider, model: string): ReasoningEffort[] => {
  const id = model.toLowerCase().split('/').at(-1) ?? ''
  const isCompatible = provider === 'openai-compatible'
  if ((provider === 'deepseek' || isCompatible) && /^deepseek-(flash|v4)/.test(id))
    return ['none', 'low', 'high', 'max']
  if (provider === 'hunyuan') {
    if (id === 'hy3') return ['none', 'low', 'high']
    if (/^hy4(?:-flash|-preview)?$/.test(id)) return ['none', 'high']
    if (/^glm-5\.3-flashx?$/.test(id)) return ['low', 'high', 'max']
  }
  if (provider === 'qwen' && /^qwen4-max/.test(id)) return ['none', 'low', 'high', 'xhigh']
  if ((provider === 'kimi' || isCompatible) && /^kimi-k3(?:\.1-pro)?(?:-|$)/.test(id))
    return ['low', 'high', 'max']
  if (
    (provider === 'glm' && /^glm-(?:5$|4\.[567](?:-|$))/.test(id)) ||
    (provider === 'kimi' && id === 'kimi-k2.5')
  )
    return ['none', 'enabled']
  if (provider === 'openai' || isCompatible) {
    if (/^gpt-6(?:\.\d+)?-(?:astra|sol|luna|terra)(?:-|$)/.test(id))
      return isCompatible ? [...standard, 'xhigh', 'max', 'ultra'] : [...standard, 'xhigh', 'max']
    if (/^gpt-5(-mini|-nano)?(?:-20\d\d-\d\d-\d\d)?$/.test(id)) return ['minimal', ...standard]
    if (/^gpt-5\.[245](?:-mini|-nano)?(?:-20\d\d-\d\d-\d\d)?$/.test(id))
      return ['none', ...standard, 'xhigh']
    if (/^gpt-5\.1(?:-20\d\d-\d\d-\d\d)?$/.test(id)) return ['none', ...standard]
    if (/^gpt-5\.6(?:-|$)/.test(id)) return standard
    if (/^(o1|o3|o4-mini)(?:-|$)/.test(id) && !/pro|preview|o1-mini/.test(id)) return standard
  }
  if (provider === 'gemini' || isCompatible) {
    if (/^gemini-2\.5-flash/.test(id)) return ['none', ...standard]
    if (/^gemini-4-(neon|hydrogen)/.test(id)) return [...standard, 'xhigh']
    if (/^gemini-3-pro/.test(id)) return ['low', 'high']
    if (/^gemini-(2\.5-pro|[34][.-])/.test(id)) return standard
  }
  if (provider === 'grok' || isCompatible) {
    if (/^grok-3-mini/.test(id)) return ['low', 'high']
    if (/^grok-4\.3/.test(id)) return ['none', ...standard]
    if (/^grok-4\.[567]/.test(id)) return standard
  }
  if (
    provider === 'anthropic' &&
    /^claude-(opus-4-[5-8]|sonnet-4-6|(?:opus|haiku|sonnet|fable|mythos)-5)/.test(id)
  )
    return standard
  if (isCompatible) return ['none', 'minimal', ...standard, 'xhigh', 'max', 'ultra']
  if (provider === 'deepseek' && id === 'deepseek-reasoner') return ['none', 'enabled']
  return []
}

/**
 * 将选定的推理强度转换为服务商接受的请求字段。
 * @example reasoningParams(provider, model, effort)
 */
export const reasoningParams = (provider: AiProvider, model: string, effort?: ReasoningEffort) => {
  if (!effort || !reasoningLevels(provider, model).includes(effort)) return {}
  if (provider === 'anthropic') return { output_config: { effort } }
  if (provider === 'glm' || (provider === 'kimi' && model.toLowerCase() === 'kimi-k2.5')) {
    return { thinking: { type: effort === 'none' ? 'disabled' : 'enabled' } }
  }
  if (provider === 'hunyuan' && effort === 'none') return { reasoning_effort: 'no_think' }
  if (provider === 'deepseek' || /(?:^|\/)deepseek-/i.test(model)) {
    return {
      thinking: { type: effort === 'none' ? 'disabled' : 'enabled' },
      ...(effort !== 'none' && effort !== 'enabled' && { reasoning_effort: effort }),
    }
  }
  return { reasoning_effort: effort }
}
