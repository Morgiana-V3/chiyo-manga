/** 校验画页和画布共用的批注区域、参考素材和返图记录。 */

import { z } from 'zod'

const id = z.string().uuid()
const unit = z.number().min(0).max(1)
const extent = z.number().min(0.01).max(1)
const point = z.tuple([unit, unit])
const polygon = z.array(point).min(3).max(128)
export const annotationReferenceSchema = z.object({
  /** 这条批注提交的参考素材版本。 */
  assetId: id,
  /** 参考素材中需要单独核对的细节。 */
  viewId: id.optional(),
  /** 参考图在本次修稿中的作用。 */
  role: z.enum(['character', 'prop', 'scene', 'style', 'panel']),
  /** 本张参考图的附加要求。 */
  note: z.string().max(500).optional(),
})
export const annotationRegionSchema = z.object({
  /** 批注修稿区域的几何类型。 */
  shape: z.enum(['circle', 'rect', 'polygon']),
  /** 批注中心在目标画面中的归一化坐标。 */
  center: point,
  /** 圆形选区半径相对画面短边的比例。 */
  radius: extent.optional(),
  /** 依次为左上角横纵坐标、宽度和高度，均为归一化值。 */
  rect: z.tuple([unit, unit, extent, extent]).optional(),
  /** 多边形选区的归一化顶点。 */
  points: polygon.optional(),
  /** 从选区中排除的内部轮廓，最多 16 个。 */
  holes: z.array(z.array(point)).max(16).optional(),
})
export const pageAnnotationSchema = z.object({
  /** 修稿批注的唯一标识。 */
  id,
  /** 界面上的批注序号，从 1 开始。 */
  index: z.number().int().min(1),
  /** 所属画格标识，null 表示未绑定画格。 */
  panelId: id.nullable(),
  /** 在画布节点上标注时的素材及局部视图。 */
  cardSource: z
    .object({
      /** 批注时节点展示的素材版本。 */
      assetId: id,
      /** 在局部视图上批注时保存的取景快照。 */
      view: z
        .object({
          /** 局部参考视图标识。 */
          id,
          /** 参考视图名称。 */
          name: z.string(),
          /** 取景左边距，单位为原图像素。 */
          left: z.number().int().nonnegative(),
          /** 取景上边距，单位为原图像素。 */
          top: z.number().int().nonnegative(),
          /** 取景宽度，单位为原图像素。 */
          width: z.number().int().positive(),
          /** 取景高度，单位为原图像素。 */
          height: z.number().int().positive(),
          /** 建立批注时的细节参考要求。 */
          requirement: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
  /** 局部重绘或整格修订。 */
  mode: z.enum(['local', 'whole-panel']),
  /** 批注在目标画面上的位置和选区。 */
  region: annotationRegionSchema,
  /** 修改要求，默认空字符串。 */
  prompt: z.string().max(4000).default(''),
  /** 修稿时需要保留的画面内容。 */
  preserve: z.string().max(2000).optional(),
  /** 要随此批注提交的参考图，默认空列表，最多 12 张。 */
  references: z.array(annotationReferenceSchema).max(12).default([]),
  /** 修订使用的画面来源，默认使用画布画面。 */
  sourceMode: z.enum(['canvas', 'draft']).default('canvas'),
  /** 修稿进度，默认处于草稿状态。 */
  status: z.enum(['draft', 'queued', 'running', 'ready', 'adopted', 'failed']).default('draft'),
  /** 提交修稿时留存的画面快照。 */
  sourceSnapshotAssetId: id.optional(),
  /** 最近一次提交的修稿任务标识。 */
  latestJobId: id.optional(),
  /** 待选结果的素材版本，默认空列表，最多 30 张。 */
  candidateAssetIds: z.array(id).max(30).default([]),
  /** 最终采用的候选素材版本。 */
  adoptedAssetId: id.optional(),
  /** 任务失败时显示的说明。 */
  errorMessage: z.string().max(1000).optional(),
  /** 批注创建时间。 */
  createdAt: z.string(),
  /** 批注最近一次修改时间。 */
  updatedAt: z.string(),
})
export type AnnotationReference = z.infer<typeof annotationReferenceSchema>
export type AnnotationRegion = z.infer<typeof annotationRegionSchema>
export type PageAnnotation = z.infer<typeof pageAnnotationSchema>
