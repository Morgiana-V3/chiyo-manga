import { z } from 'zod'
import type { Asset } from './model'
import type { Region } from './regions'

const id = z.string().uuid()
export const repairProviders = {
  banana: 'Banana 3',
  gpt: 'GPT 生图',
  nai: 'NovelAI V5',
}
export const inkRepairSchema = z.object({
  jobId: id,
  session: z.number().int().nonnegative(),
  pageId: id,
  layerId: id,
  assetId: id,
  regionId: id,
  referenceId: id.optional(),
  provider: z.enum(['banana', 'gpt', 'nai']),
  instruction: z.string().trim().min(1).max(1500),
})
export type InkRepair = z.infer<typeof inkRepairSchema>
export type RepairProvider = InkRepair['provider']

// The editor and all three backends share this exact square, in original asset pixels.
// Keep the whole selection visible even for a narrow strip or an edge touching the page.
export function repairCrop(asset: Pick<Asset, 'width' | 'height'>, region: Pick<Region, 'points'>) {
  const { width, height } = asset
  const xs = region.points.map(([x]) => x * width)
  const ys = region.points.map(([, y]) => y * height)
  const x0 = Math.floor(Math.min(...xs))
  const y0 = Math.floor(Math.min(...ys))
  const x1 = Math.ceil(Math.max(...xs))
  const y1 = Math.ceil(Math.max(...ys))
  const span = Math.max(x1 - x0, y1 - y0)
  const side = Math.max(span, Math.min(width, height, Math.max(384, Math.ceil(2.25 * span))))
  const w = Math.min(side, width)
  const h = Math.min(side, height)
  const left = Math.max(0, Math.min(width - w, Math.floor((x0 + x1 - w) / 2)))
  const top = Math.max(0, Math.min(height - h, Math.floor((y0 + y1 - h) / 2)))
  const padX = Math.floor((side - w) / 2)
  const padY = Math.floor((side - h) / 2)
  const subject = {
    left: Math.round(((x0 - left + padX) / side) * 100),
    top: Math.round(((y0 - top + padY) / side) * 100),
    right: Math.round(((x1 - left + padX) / side) * 100),
    bottom: Math.round(((y1 - top + padY) / side) * 100),
  }
  return { rect: { left, top, width: w, height: h }, side, padX, padY, subject }
}
export type RepairCrop = ReturnType<typeof repairCrop>
