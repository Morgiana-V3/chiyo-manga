/** 定义 AI 设置的保存与公开字段，按可见层级判断纸面批注属于哪个画格。 */
import { z } from 'zod'

import type { Page } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import {
  agentModelId,
  effortSchema,
  chatProfileSchema,
  profileIdSchema,
} from '@/shared/agent/chat-profiles'
import { orderedLayers, visiblePrintLayers } from '@/shared/layer/layers'
import { localPoint, outsidePanel } from '@/shared/panel/panel-geometry'

export const aiSettingsSchema = z.object({
  /** 助手推理强度，默认 auto。 */
  reasoningEffort: effortSchema.default('auto'),
  /** 画布助手可切换的服务配置。 */
  agentProfiles: z.array(chatProfileSchema).optional(),
  /** 助手默认使用的服务配置标识。 */
  agentDefaultId: profileIdSchema.optional(),
  /** 按服务配置标识存放的本机凭据，不随公开配置返回。 */
  agentKeys: z.record(z.string().uuid(), z.string().trim()).optional(),
  /** 本机 NovelAI 凭据，默认空字符串。 */
  naiToken: z.string().trim().default(''),
  /** 兼容旧配置的助手模型名称。 */
  agentModel: agentModelId.optional(),
  /** 兼容旧配置的可选助手模型列表。 */
  agentModels: z.array(agentModelId).optional(),
  /** 图像生成服务的独立密钥，默认空字符串。 */
  gptImageApiKey: z.string().trim().default(''),
  /** Banana 修图服务的本机密钥。 */
  bananaApiKey: z.string().trim().max(4096).optional(),
  /** 图像生成接口根地址，默认使用 OpenAI 的 v1 接口。 */
  gptImageBaseUrl: z.string().default('https://api.openai.com/v1'),
  /** 图像生成模型名称，默认 image2.6。 */
  gptImageModel: z.string().trim().min(1).max(120).default('image2.6'),
  /** 批注修稿服务的本机密钥，默认空字符串。 */
  apiKey: z.string().trim().default(''),
  /** 批注修稿接口根地址，默认使用 OpenAI 的 v1 接口。 */
  baseUrl: z.string().default('https://api.openai.com/v1'),
  /** 批注修稿模型，默认 gpt-image-1.5。 */
  model: z.string().default('gpt-image-1.5'),
  /** 修稿质量档位，默认 high。 */
  quality: z.enum(['low', 'medium', 'high']).default('high'),
  /** 同时执行的修稿任务上限，默认 2。 */
  concurrency: z.number().int().min(1).max(3).default(2),
  /** 修稿通用指令，默认要求保持黑白墨稿特征与原有构图。 */
  systemPrompt: z
    .string()
    .default(
      '按作者批注修订高质量黑白漫画墨稿。保持人物识别特征、构图透视、线条粗细、留白和网点密度。局部修订限于蒙版透明区，整格修订保留原格取景。保留补白，不添加对白、文字或格框。',
    ),
})
export type AiSettings = z.infer<typeof aiSettingsSchema>
export type AiSettingsPublic = Omit<
  AiSettings,
  'apiKey' | 'naiToken' | 'gptImageApiKey' | 'agentKeys' | 'bananaApiKey'
> & {
  /** 本机是否有可用的 Banana 修稿密钥。 */
  hasBananaApiKey: boolean
  /** 本机是否有可用的 GPT 生图密钥。 */
  hasGptImageApiKey: boolean
  /** 本机是否有可用的基础服务密钥。 */
  hasApiKey: boolean
  /** 本机是否有可用的 NovelAI 令牌。 */
  hasNaiToken: boolean
}

/**
 * 按页面坐标或指定画格定位批注归属，显式传入 null 时跳过画格关联。
 * @example annotationHitPanel({ page, pageX, pageY, panelId })
 */
export const annotationHitPanel = ({
  page,
  pageX,
  pageY,
  panelId,
}: {
  page: Page
  pageX: number
  pageY: number
  panelId?: string | null
}) => {
  if (panelId === null) return null
  const point: Point = [pageX, pageY]
  // 即使中心被插格挡住，属性面板明确指定的目标也要使用自身的局部坐标。
  const candidates = panelId
    ? page.layers.filter((layer) => layer.id === panelId)
    : orderedLayers(visiblePrintLayers(page)).reverse()
  for (const panel of candidates) {
    if (panel.kind !== 'panel' || (!panelId && outsidePanel(panel, point, 1e-9))) {
      continue
    }
    const [x, y] = localPoint(panel, point)
    const local: Point = [
      Math.min(1, Math.max(0, x / panel.width)),
      Math.min(1, Math.max(0, y / panel.height)),
    ]
    return { panel, local }
  }
  return null
}

export {
  pageAnnotationSchema,
  type AnnotationReference,
  type AnnotationRegion,
  type PageAnnotation,
} from '@/shared/schema/annotation'
