import { z } from 'zod'
import { validPanel } from './panel-geometry'
const id = z.string().uuid()
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const draftFrameSchema = z.object({
  left: z.number().int().min(0),
  top: z.number().int().min(0),
  width: z.number().int().min(8),
  height: z.number().int().min(8),
  vertices: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(32)
    .refine(validPanel, '分格轮廓不能交叉或凹陷'),
  imageId: id,
})
export const approvedDraftSchema = z.object({
  assetId: id,
  sha256: hash,
  styleId: id.optional(),
  toneLpi: z.number().int().min(20).max(100).optional(),
  confirmedAt: z.string().datetime(),
})
const editBrief = z.object({
  pageId: id,
  panelId: id,
  signature: z.string().max(4000),
  referenceIds: z.array(id).max(15),
  instruction: z.string().trim().min(1).max(2500),
})
export const panelEditSchema = z.union([
  editBrief.extend({
    source: z.undefined().optional(),
    draftId: id,
    referenceIds: z.array(id).min(1).max(15),
  }),
  editBrief.extend({ source: z.literal('canvas'), sourceHash: hash, signature: hash }),
])
export type PanelEdit = z.infer<typeof panelEditSchema>
export type DraftFrame = z.infer<typeof draftFrameSchema>
