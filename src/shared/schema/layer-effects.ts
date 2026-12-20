/** 校验图层中的运动线、拟声曲线、立绘脚点和跨格动作标记。 */

import { z } from 'zod'

import { groundPlaneSchema, footingSchema } from '@/shared/asset/standing-guide'

const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
export const motionSchema = z
  .object({
    /** 点触或滑动的动作线样式。 */
    mode: z.enum(['tap', 'slide']),
    /** 动作落点在图层中的归一化位置。 */
    contact: point,
    /** 线尾在图层中的归一化位置，需与落点分离。 */
    end: point,
    /** 绘制的动作线条数，范围为 2 到 16。 */
    count: z.number().int().min(2).max(16),
    /** 控制点触扇面或滑动线束宽度的发散系数。 */
    spread: z.number().min(0.1).max(1.5),
    /** 落点附近留空长度与动作线长度之比。 */
    gap: z.number().min(0).max(0.75),
  })
  .refine(
    (s) => Math.hypot(s.end[0] - s.contact[0], s.end[1] - s.contact[1]) >= 0.005,
    '请拉开落点与线尾',
  )
export type MotionLines = z.infer<typeof motionSchema>
export type SoundPoint = [number, number]
const unit = z.number().min(0).max(1)
const pt = z.tuple([unit, unit])
export const soundCurveSchema = z.object({
  /** 二次曲线的起点、控制点和终点，使用图层内归一化坐标。 */
  points: z
    .tuple([pt, pt, pt])
    .refine(
      ([start, , end]) => Math.hypot(end[0] - start[0], end[1] - start[1]) > 0.015,
      '拟声字的起止点太近',
    ),
  /** 末字字号相对于起始字号的倍数。 */
  endSize: z.number().min(0.25).max(2.5),
  /** 末字的不透明度，范围为 0.1 到 1。 */
  endOpacity: z.number().min(0.1).max(1),
  /** 文字外描边宽度，单位为像素。 */
  outline: z.number().min(0).max(16),
  /** 外描边的十六进制颜色。 */
  border: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  /** 是否让字形随曲线切线方向旋转。 */
  tangent: z.boolean(),
  /** 字形采用黑体或宋体。 */
  face: z.enum(['hei', 'song']),
  // 字段可选，旧书稿沿用未变形的字体及原有描边。
  /** 字形的横向拉伸倍数，默认 1。 */
  stretchX: z.number().min(0.35).max(3).optional(),
  /** 字形的纵向拉伸倍数，默认 1。 */
  stretchY: z.number().min(0.35).max(3).optional(),
  /** 字形倾斜角，默认 0 度。 */
  skew: z.number().min(-40).max(40).optional(),
  // 笔画增量以 em 为单位。负值向字形内部收缩墨迹，即使关闭外描边也有效。
  /** 笔画粗细增量，单位为 em，默认 0。 */
  ink: z.number().min(-0.025).max(0.1).optional(),
  /** 是否按字形自动调整间距。 */
  autoSpace: z.boolean().optional(),
  // 更换示例文字或自定义字体时保留作者已经选定的间距。
  /** 更换文字或字体后保留的排布参数。 */
  flow: z
    .object({
      /** 控制文字沿路径上升或下落的系数。 */
      rise: z.number().min(-0.5).max(0.5),
      /** 控制路径拱起程度和方向的系数。 */
      bow: z.number().min(-0.25).max(0.25),
      /** 排列拟声字时采用的字距倍率。 */
      spacing: z.number().min(0.5).max(2),
    })
    .optional(),
})
export type SoundCurve = z.infer<typeof soundCurveSchema>
// 脚点相对于未裁切的原图。避免缓存纸面坐标，以免改变取景或切换版本后残留旧阴影。
const fraction = z.number().min(0).max(1)
export const standingFigureSchema = z.object({
  /** 标记人物时原图的内容摘要。 */
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/u),
  /** 人物站立所用的地平线和视点。 */
  plane: groundPlaneSchema,
  /** 人物实际身高，单位为厘米。 */
  heightCm: footingSchema.shape.heightCm,
  /** 双脚落点在未裁切原图上的归一化坐标。 */
  foot: z.tuple([fraction, fraction]),
  /** 人物有效高度与原图高度的比例。 */
  inkHeight: fraction,
  /** 是否根据落点绘制接地阴影。 */
  shadow: z.boolean(),
})
const position = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
const pair = z.tuple([position, position])
export const continuitySchema = z.object({
  /** 作为衔接依据的画页版本标识。 */
  sourcePageId: z.string().uuid(),
  /** 上一画面对应的图层标识。 */
  sourceId: z.string().uuid(),
  /** 来源画面的两个归一化标记点。 */
  sourcePoints: pair,
  /** 当前画面的两个对应标记点，使用归一化坐标。 */
  targetPoints: pair,
  /** 核对时来源画面的摘要。 */
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  /** 核对时当前画面的摘要。 */
  targetHash: z.string().regex(/^[a-f0-9]{64}$/),
  /** 核对画稿还是最终合成画面。 */
  view: z.enum(['sample-art', 'sample-final']),
  /** 关于前后画面衔接的核对说明。 */
  note: z.string().trim().min(1).max(1000),
})
export type ContinuityReview = z.infer<typeof continuitySchema>
