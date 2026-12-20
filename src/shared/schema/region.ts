/** 校验图片区域的归一化轮廓、孔洞和反选标记。 */

import { z } from 'zod'

import { type Point, area } from '@/shared/polygon'

const coordinate = z.number().min(0).max(1)
const polygon = z
  .array(z.tuple([coordinate, coordinate]))
  .min(3)
  .max(512)
export const maskSchema = z.object({
  /** 蒙版最外圈的归一化多边形顶点。 */
  points: polygon,
  /** 外圈内需要挖空的轮廓，最多 20 个。 */
  holes: z.array(polygon).max(20).optional(),
  /** 是否反选蒙版区域，默认否。 */
  inverted: z.boolean().optional(),
})
export const regionSchema = maskSchema.extend({
  /** 供局部编辑动作引用的区域标识。 */
  id: z.string().uuid(),
  /** 区域的显示名称。 */
  name: z.string().min(1).max(200),
  /** 区域中的角色、道具、背景或其他对象。 */
  kind: z.enum(['character', 'prop', 'background', 'other']),
  /** 区域内对象的当前状态说明。 */
  state: z.string().max(1000),
  /** 局部处理和验收备注。 */
  notes: z.string().max(5000),
  /** 与此区域关联的参考素材版本，最多 30 个。 */
  referenceIds: z.array(z.string().uuid()).max(30),
})
export type Region = z.infer<typeof regionSchema>
export type ImageMask = z.infer<typeof maskSchema>

/**
 * 判断轮廓能否用作网点作用范围。
 * @example validToneArea(points)
 */
export const validToneArea = (points: Point[]): boolean => {
  return points.length >= 3 && area(points) > Number.EPSILON
}

/**
 * 检查图像选区是否为有效多边形。
 * @example validRegion(points)
 */
export const validRegion = (points: Point[]): boolean => {
  return points.length >= 3 && area(points) > 0.00001
}
