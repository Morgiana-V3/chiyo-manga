/** 定义局部修稿的输入和可用服务，将归一化选区换算为原图像素范围。 */
import { z } from 'zod'

import type { Asset } from '@/shared/schema/project'
import type { Region } from '@/shared/schema/region'

const id = z.string().uuid()
export const repairProviders = {
  banana: 'Banana 3',
  gpt: 'GPT 生图',
  nai: 'NovelAI V5',
}
export const inkRepairSchema = z.object({
  /** 用于跟踪或取消修稿的任务标识。 */
  jobId: id,
  /** 发起修稿时的工程会话号，重开工程后不再适用。 */
  session: z.number().int().nonnegative(),
  /** 修稿所在的画页版本。 */
  pageId: id,
  /** 需要更新的画稿图层。 */
  layerId: id,
  /** 修稿依据的原素材版本。 */
  assetId: id,
  /** 指定局部修订范围的区域标识。 */
  regionId: id,
  /** 辅助修订所用的参考素材版本。 */
  referenceId: id.optional(),
  /** 执行局部修稿的图像服务。 */
  provider: z.enum(['banana', 'gpt', 'nai']),
  /** 针对选区的修改要求。 */
  instruction: z.string().trim().min(1).max(1500),
})
export type InkRepair = z.infer<typeof inkRepairSchema>
export type RepairProvider = InkRepair['provider']

// 编辑器与三个服务共用原图像素坐标中的同一正方形，狭长或紧贴画边的选区也要完整可见。
/**
 * 将局部修稿区域换算为原图像素裁切范围。
 * @example repairCrop(asset, region)
 */
export const repairCrop = (
  asset: Pick<Asset, 'width' | 'height'>,
  region: Pick<Region, 'points'>,
) => {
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
