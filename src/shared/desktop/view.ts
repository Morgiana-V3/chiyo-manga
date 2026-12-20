/** 约束桌面画布和外部 Agent 共享的工具、侧栏、缩放与拖动输入。 */
import { z } from 'zod'

/** 省略的视图字段保留原值，缩放和工具不写入工程。 */
export const viewSchema = z.object({
  reviewAssetId: z
    .string()
    .uuid()
    .nullable()
    .describe('比较的候选素材 ID，传 null 关闭比较')
    .optional(),
  regionId: z
    .string()
    .uuid()
    .nullable()
    .describe('当前图层中的选区 ID，传 null 取消选择')
    .optional(),
  tool: z
    .enum([
      'select',
      'text',
      'balloon',
      'panel',
      'knife',
      'layout',
      'breakout',
      'nodes',
      'annotate',
      'tone-mask',
      'region',
      'region-erase',
    ])
    .describe('当前已打开构图的编辑工具，layout 仅适用于分镜稿')
    .optional(),
  leftTab: z
    .enum(['assets', 'layers', 'elements', 'library'])
    .describe('打开画布左栏中的素材、图层、元素或资料库')
    .optional(),
  rightTab: z.literal('properties').describe('右栏仅支持属性面板').optional(),
  zoom: z.number().min(0.05).max(4).describe('画布缩放倍数，1 表示 100%').optional(),
  fit: z.boolean().describe('为 true 时最后执行适合窗口，优先于 zoom').optional(),
  showGuides: z.boolean().describe('是否显示当前构图的辅助线').optional(),
})
export type ViewOptions = z.infer<typeof viewSchema>
export type CompositionTool = NonNullable<ViewOptions['tool']>
export type WorkspacePanel = NonNullable<ViewOptions['leftTab']>

const point = z.tuple([z.number().min(-20000).max(20000), z.number().min(-20000).max(20000)])
/** 画布拖动以页面像素为单位，同一操作标识只执行一次。 */
export const canvasDragSchema = z.object({
  from: point.describe('拖动起点，页面左上角为原点，单位为像素'),
  via: z.array(point).max(128).describe('依次经过的页面像素坐标，省略时直线拖动').optional(),
  to: point.describe('拖动终点，顺序为横坐标和纵坐标，单位为像素'),
  shift: z.boolean().describe('拖动期间按住 Shift，默认不按').default(false),
  alt: z
    .boolean()
    .describe('拖动期间按住 Alt，切分分镜格时让另一格继承镜头，默认不按')
    .default(false),
  step_delay_ms: z
    .number()
    .int()
    .min(20)
    .max(200)
    .describe('相邻鼠标移动之间的毫秒数，默认 40')
    .default(40),
  expected_revision: z.number().int().describe('开始拖动前读取的工程版本'),
  operation_id: z.string().uuid().describe('本次操作的唯一标识，同一请求重试时沿用原值'),
})
export type CanvasDrag = z.infer<typeof canvasDragSchema>
