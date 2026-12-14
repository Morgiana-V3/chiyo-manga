import { z } from 'zod'
import { agentModelId, effortSchema, chatProfileSchema, profileIdSchema } from './chat-profiles'
import type { Page } from './model'
import { orderedLayers, visiblePrintLayers } from './layers'
import { localPoint, outsidePanel, type Point } from './panel-geometry'

const id = z.string().uuid()
const unit = z.number().min(0).max(1)
const extent = z.number().min(0.01).max(1)
const point = z.tuple([unit, unit])
const polygon = z.array(point).min(3).max(128)

export const annotationReferenceSchema = z.object({
  assetId: id,
  viewId: id.optional(),
  role: z.enum(['character', 'prop', 'scene', 'style', 'panel']),
  note: z.string().max(500).optional(),
})
export const annotationRegionSchema = z.object({
  shape: z.enum(['circle', 'rect', 'polygon']),
  center: point,
  radius: extent.optional(),
  rect: z.tuple([unit, unit, extent, extent]).optional(),
  points: polygon.optional(),
  holes: z.array(z.array(point)).max(16).optional(),
})
export const pageAnnotationSchema = z.object({
  id,
  index: z.number().int().min(1),
  panelId: id.nullable(),
  cardSource: z
    .object({
      assetId: id,
      view: z
        .object({
          id,
          name: z.string(),
          left: z.number().int().nonnegative(),
          top: z.number().int().nonnegative(),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
          requirement: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
  mode: z.enum(['local', 'whole-panel']),
  region: annotationRegionSchema,
  prompt: z.string().max(4000).default(''),
  preserve: z.string().max(2000).optional(),
  references: z.array(annotationReferenceSchema).max(12).default([]),
  sourceMode: z.enum(['canvas', 'draft']).default('canvas'),
  status: z.enum(['draft', 'queued', 'running', 'ready', 'adopted', 'failed']).default('draft'),
  sourceSnapshotAssetId: id.optional(),
  latestJobId: id.optional(),
  candidateAssetIds: z.array(id).max(30).default([]),
  adoptedAssetId: id.optional(),
  errorMessage: z.string().max(1000).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
})
export const aiSettingsSchema = z.object({
  reasoningEffort: effortSchema.default('auto'),
  agentProfiles: z.array(chatProfileSchema).optional(),
  agentDefaultId: profileIdSchema.optional(),
  agentKeys: z.record(z.string().uuid(), z.string().trim()).optional(),
  naiToken: z.string().trim().default(''),
  agentModel: agentModelId.optional(),
  agentModels: z.array(agentModelId).optional(),
  gptImageApiKey: z.string().trim().default(''),
  bananaApiKey: z.string().trim().max(4096).optional(),
  gptImageBaseUrl: z.string().default('https://api.openai.com/v1'),
  gptImageModel: z.string().trim().min(1).max(120).default('image2.6'),
  apiKey: z.string().trim().default(''),
  baseUrl: z.string().default('https://api.openai.com/v1'),
  model: z.string().default('gpt-image-1.5'),
  quality: z.enum(['low', 'medium', 'high']).default('high'),
  concurrency: z.number().int().min(1).max(3).default(2),
  systemPrompt: z
    .string()
    .default(
      '按作者批注修订高质量黑白漫画墨稿。保持人物识别特征、构图透视、线条粗细、留白和网点密度。局部修订限于蒙版透明区，整格修订保留原格取景。保留补白，不添加对白、文字或格框。',
    ),
})
export type AnnotationReference = z.infer<typeof annotationReferenceSchema>
export type AnnotationRegion = z.infer<typeof annotationRegionSchema>
export type PageAnnotation = z.infer<typeof pageAnnotationSchema>
export type AiSettings = z.infer<typeof aiSettingsSchema>
export type AiSettingsPublic = Omit<
  AiSettings,
  'apiKey' | 'naiToken' | 'gptImageApiKey' | 'agentKeys' | 'bananaApiKey'
> & {
  hasBananaApiKey: boolean
  hasGptImageApiKey: boolean
  hasApiKey: boolean
  hasNaiToken: boolean
}

export function annotationHitPanel(
  page: Page,
  pageX: number,
  pageY: number,
  panelId?: string | null,
) {
  if (panelId === null) return null
  const point: Point = [pageX, pageY]
  // An explicit target from the inspector uses its own local coordinates,
  // even when an inset panel covers its centre.
  const candidates = panelId
    ? page.layers.filter((layer) => layer.id === panelId)
    : orderedLayers(visiblePrintLayers(page)).reverse()
  for (const panel of candidates) {
    if (panel.kind !== 'panel' || (!panelId && outsidePanel(panel, point, 1e-9))) continue
    const [x, y] = localPoint(panel, point)
    const local: Point = [
      Math.min(1, Math.max(0, x / panel.width)),
      Math.min(1, Math.max(0, y / panel.height)),
    ]
    return { panel, local }
  }
  return null
}
