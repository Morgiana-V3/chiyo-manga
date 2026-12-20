/** 约定底稿取景、已确认预演和局部编辑记录的持久化格式。 */
import { z } from 'zod'

import { validPanel } from '@/shared/polygon'

const id = z.string().uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const draftFrameSchema = z.object({
  /** 底稿格框左侧的像素坐标。 */
  left: z.number().int().min(0),
  /** 底稿格框顶部的像素坐标。 */
  top: z.number().int().min(0),
  /** 底稿格框宽度，单位为像素，至少 8。 */
  width: z.number().int().min(8),
  /** 底稿格框高度，单位为像素，至少 8。 */
  height: z.number().int().min(8),
  /** 格框包围盒内的归一化凸多边形顶点。 */
  vertices: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(32)
    .refine(validPanel, '分格轮廓不能交叉或凹陷'),
  /** 对应的画稿图片图层标识。 */
  imageId: id,
})
export const approvedDraftSchema = z.object({
  /** 已确认的整页底稿素材版本。 */
  assetId: id,
  /** 确认当时的底稿内容摘要。 */
  sha256: hash,
  /** 确认时选定的画风素材标识。 */
  styleId: id.optional(),
  /** 网线频率，单位为每英寸线数。 */
  toneLpi: z.number().int().min(20).max(100).optional(),
  /** 确认时间，采用 ISO 日期时间字符串。 */
  confirmedAt: z.string().datetime(),
})
const editBrief = z.object({
  /** 此次修稿针对的画页版本。 */
  pageId: id,
  /** 要修订的画格标识。 */
  panelId: id,
  /** 核对画面是否仍与提交时一致的标记。 */
  signature: z.string().max(4000),
  /** 本次修稿引用的素材版本，最多 15 个。 */
  referenceIds: z.array(id).max(15),
  /** 提交给模型的修稿要求。 */
  instruction: z.string().trim().min(1).max(2500),
})
export const panelEditSchema = z.union([
  editBrief.extend({
    /** canvas 表示来自当前画面，未设置时来自已确认的底稿。 */
    source: z.undefined().optional(),
    /** 作为修稿依据的底稿标识。 */
    draftId: id,
    /** 从底稿修订时指定的参考素材，至少一个。 */
    referenceIds: z.array(id).min(1).max(15),
  }),
  editBrief.extend({
    /** canvas 表示来自当前画面，未设置时来自已确认的底稿。 */
    source: z.literal('canvas'),
    /** 提交时画布来源图的内容摘要。 */
    sourceHash: hash,
    /** 用于识别此次画布修稿输入的摘要。 */
    signature: hash,
  }),
])
export type PanelEdit = z.infer<typeof panelEditSchema>
export type DraftFrame = z.infer<typeof draftFrameSchema>
