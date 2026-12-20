/** 定义镜头、取景角度和三维坐标的共同单位，供站位、场景模型与投影使用。 */

import { z } from 'zod'

export const cameraEdges = {
  bottom: { label: '下方', angle: 0 },
  left: { label: '左侧', angle: 90 },
  top: { label: '上方', angle: 180 },
  right: { label: '右侧', angle: 270 },
} as const
export const cameraSetups = {
  dialogue: '相向',
  single: '单人',
  parallel: '并肩',
  depth: '前后',
}
export const cameraSetupSchema = z.enum(['dialogue', 'single', 'parallel', 'depth'])
export type CameraSetup = z.infer<typeof cameraSetupSchema>
export const cameraRatios = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '3:4': 3 / 4, '9:16': 9 / 16 }
export const cameraScales = { full: '全身', medium: '半身', close: '近景' }
export const cameraAngles = [
  { label: '仰拍', pitch: -12 },
  { label: '平视', pitch: 0 },
  { label: '俯拍', pitch: 35 },
  { label: '顶拍', pitch: 90 },
]
export const lensSchema = z.strictObject({
  // 固定机位时偏航使用绝对角度，光心位置以世界坐标中的米为单位。
  /** 固定机位的光心世界坐标，省略时相对站位取景。 */
  fixed: z
    .strictObject({
      /** 光心的世界横坐标，单位为米。 */
      x: z.number().min(-10000).max(10000),
      /** 光心离地高度，单位为米。 */
      y: z.number().min(0.01).max(10000),
      /** 光心的世界纵深坐标，单位为米。 */
      z: z.number().min(-10000).max(10000),
    })
    .optional(),
  /** 是否仅渲染场景背景，默认否。 */
  backgroundOnly: z.boolean().optional(),
  /** 水平偏航角，单位为度，固定机位采用绝对角度。 */
  yaw: z.number().min(-180).max(180),
  /** 俯仰角，单位为度，俯拍为正、仰拍为负。 */
  pitch: z.number().min(-60).max(90),
  /** 画面滚转角，单位为度。 */
  roll: z.number().min(-45).max(45),
  /** 镜头焦距，单位为毫米。 */
  focalMm: z.number().int().min(16).max(120),
  /** 输出画幅的宽高比。 */
  ratio: z.enum(['16:9', '4:3', '1:1', '3:4', '9:16']),
  /** 镜头景别，可选全身、半身或近景。 */
  scale: z.enum(['full', 'medium', 'close']),
  /** 取景聚焦的角色槽位编号，从 1 开始。 */
  focus: z.number().int().min(1).max(22).optional(),
  /** 在基础取景上的缩放倍数。 */
  zoom: z.number().min(0.25).max(5),
  /** 取景中心相对画幅中心的横向偏移，单位为画幅宽度。 */
  panX: z.number().min(-0.75).max(0.75),
  /** 取景中心相对画幅中心的纵向偏移，单位为画幅高度。 */
  panY: z.number().min(-0.75).max(0.75),
})
export type Lens = z.infer<typeof lensSchema>
export type Vec3 = [number, number, number]
