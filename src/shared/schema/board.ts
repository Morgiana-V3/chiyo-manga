/** 校验画布节点、编组、关联端口及生图配方的保存结构。 */

import { z } from 'zod'

import { emptyBalloonSchema } from '@/shared/lettering/empty-balloon'
import { cameraSchema } from '@/shared/camera/shot-camera'
import { footingSchema, groundPlaneSchema } from '@/shared/asset/standing-guide'

import { pageAnnotationSchema } from './annotation'
import { blockingLinkSchema, blockingLayoutSchema } from './blocking'
import { cameraSetupSchema, lensSchema } from './camera'
import { pageReviewSchema, reviewPatchSchema } from './review'

const id = z.string().uuid()
const unit = z.number().min(0).max(1)
const resolution = z.number().int().min(64).max(2048).multipleOf(64)
export const naiV5ReferenceSchema = z.object({
  /** 作为参考图的素材版本。 */
  assetId: id,
  /** 参考图在画布上的来源节点。 */
  sourceCardId: id.optional(),
  /** 只采用素材中的指定细节，省略时使用整图。 */
  viewId: id.optional(),
  /** 参考图用于约束角色、服装或画风。 */
  role: z.enum(['character', 'outfit', 'style']),
  /** 参考图权重，默认 1。 */
  strength: z.number().min(0.01).max(5).default(1),
  /** 是否倾向于保留参考图中的服装。 */
  preferSameOutfit: z.boolean().optional(),
})
export const naiV5SubjectSchema = z.object({
  /** 单个角色的外形、动作等描述。 */
  prompt: z.string().trim().min(1).max(3000),
  /** 此角色的反向提示词，默认空字符串。 */
  negative: z.string().max(2000).default(''),
  /** 角色在画面中的归一化中心，顺序为横向、纵向。 */
  center: z.tuple([unit, unit]).optional(),
  /** 用脚点和身高确定人物的站位。 */
  footing: footingSchema.optional(),
})
export const naiV5RecipeSchema = z.object({
  /** NovelAI 模型标识，默认 nai-diffusion-5-full。 */
  model: z
    .enum(['nai-diffusion-5-full', 'nai-diffusion-5-curated'])
    .default('nai-diffusion-5-full'),
  /** 同系列画面共用的提示词。 */
  seriesPrompt: z.string().max(10000).optional(),
  /** 此画面的镜头语言和动作阶段。 */
  camera: cameraSchema.optional(),
  /** 人物站位参考的地平线和视点高度。 */
  plane: groundPlaneSchema.optional(),
  /** 希望预留的空白气泡类型与方位。 */
  emptyBalloon: emptyBalloonSchema.optional(),
  /** 全图正向提示词，默认使用黑白线稿和网点风格。 */
  prompt: z
    .string()
    .max(10000)
    .default('monochrome, greyscale, manga, clean lineart, screentone, '),
  /** 全图反向提示词，默认空字符串。 */
  negative: z.string().max(10000).default(''),
  /** 输出宽度，单位为像素，默认 832。 */
  width: resolution.default(832),
  /** 输出高度，单位为像素，默认 1216。 */
  height: resolution.default(1216),
  /** 采样步数，默认 28。 */
  steps: z.number().int().min(1).max(50).default(28),
  /** 提示词引导强度，默认 5。 */
  scale: z.number().min(0).max(10).default(5),
  /** 生成使用的无符号 32 位随机种子。 */
  seed: z.number().int().min(0).max(4294967295).optional(),
  /** 图生图的底图和重绘参数。 */
  img2img: z
    .object({
      /** 作为底图的素材版本。 */
      assetId: id,
      /** 提供底图的画布节点。 */
      sourceCardId: id.optional(),
      /** 从底图素材中选用的细节标识。 */
      viewId: id.optional(),
      /** 重绘强度，默认 0.7。 */
      strength: z.number().min(0.01).max(0.99).default(0.7),
      /** 额外加入的噪声比例，默认 0。 */
      noise: z.number().min(0).max(0.99).default(0),
    })
    .optional(),
  /** 参考图及各自的用途，默认空列表，最多六张。 */
  references: z.array(naiV5ReferenceSchema).max(6).default([]),
  /** 分角色提示词与构图位置，默认空列表，最多 22 人。 */
  subjects: z.array(naiV5SubjectSchema).max(22).default([]),
})
export type NaiV5Recipe = z.infer<typeof naiV5RecipeSchema>
export type NaiV5Reference = z.infer<typeof naiV5ReferenceSchema>
export type NaiV5Subject = z.infer<typeof naiV5SubjectSchema>
export const gptImageReferenceSchema = z.object({
  /** 提交给模型的参考素材版本。 */
  assetId: id,
  /** 参考素材中的局部视图，省略时采用整图。 */
  viewId: id.optional(),
  /** 引用素材的来源节点。 */
  sourceCardId: id.optional(),
})
const gptRecipeFields = {
  /** 需要切换到的生图模型。 */
  model: z.string().trim().min(1).max(120),
  /** 本次生成或修改的要求。 */
  prompt: z.string().max(10000),
  /** 指定输出尺寸，auto 由服务决定。 */
  size: z.enum(['auto', '1024x1024', '1024x1536', '1536x1024']),
  /** 按使用顺序指定参考图，最多 16 张。 */
  references: z.array(gptImageReferenceSchema).max(16),
}
export const gptImageRecipeSchema = z.object({
  /** 图像服务使用的模型标识，默认 image2.6。 */
  model: gptRecipeFields.model.default('image2.6'),
  /** 生成或改图的要求，默认空字符串。 */
  prompt: gptRecipeFields.prompt.default(''),
  /** 输出图像的像素尺寸，默认 auto 由服务决定。 */
  size: gptRecipeFields.size.default('auto'),
  /** 按提交顺序排列的参考图，默认空列表，最多 16 张。 */
  references: gptRecipeFields.references.default([]),
})
export type GptImageRecipe = z.infer<typeof gptImageRecipeSchema>
export type GptImageReference = z.infer<typeof gptImageReferenceSchema>
export const boardCoordinate = z.number().min(-50000).max(50000)
const size = z.number().min(80).max(8000)
const editable = {
  /** 是否锁定节点，省略时可编辑。 */
  locked: z.boolean().optional(),
  /** 节点左上角横坐标，单位为未缩放的画布像素。 */
  x: boardCoordinate,
  /** 节点左上角纵坐标，单位为未缩放的画布像素。 */
  y: boardCoordinate,
  /** 节点在画布上的宽度，单位为像素，与出图宽度独立。 */
  width: size,
  /** 节点在画布上的高度，单位为像素，与出图高度独立。 */
  height: size,
  /** 画布上的叠放顺序，创建节点时默认 0。 */
  z: z.number().int().min(0).max(100000),
  /** 节点标题，创建时可省略。 */
  title: z.string().max(200),
}
const common = {
  ...editable,
  /** 节点标识，用于连线、选中和跨节点引用。 */
  id,
  /** 节点的叠放次序，默认 0。 */
  z: editable.z.default(0),
  /** 节点标题，省略时沿用界面的默认名称。 */
  title: editable.title.optional(),
}
const boardText = z.string().max(4000)
// 备注正文用于选择、编辑、撤销和存档。按版本与图层编号锚定，防止更换正稿时挪走反馈。
export const boardNoteSchema = z.strictObject({
  /** 是否已处理这条备注，默认否。 */
  done: z.boolean().default(false),
  /** 备注所指向的画页版本或具体画格。 */
  target: z
    .strictObject({
      /** 备注对应的画页版本标识。 */
      pageId: id,
      /** 备注针对的画格，省略时针对整页。 */
      panelId: id.optional(),
    })
    .optional(),
})
export type BoardNote = z.infer<typeof boardNoteSchema>
export const boardPlacementSchema = z.object({
  ...common,
  /** 节点要放入的画布，省略时使用默认画布。 */
  boardId: id.optional(),
})
const annotations = z.array(pageAnnotationSchema).max(200).optional()
const targetPanel = z.object({
  /** 结果要放入的画页版本。 */
  pageId: id,
  /** 该页接收画稿的画格标识。 */
  panelId: id,
})
const runFields = {
  /** 站位或镜头连接，包含生图参考选项。 */
  blocking: blockingLinkSchema.optional(),
  /** 生成结果准备放入的画格。 */
  targetPanel: targetPanel.optional(),
  /** 针对当前节点图片的修稿批注。 */
  annotations,
  /** 此节点的历史结果素材标识，默认空列表，最多 50 项。 */
  runAssetIds: z.array(id).max(50).default([]),
  /** 当前展示的结果素材版本。 */
  displayedAssetId: id.optional(),
  /** 节点运行状态，默认为 idle 即空闲。 */
  status: z.enum(['idle', 'queued', 'running', 'failed']).default('idle'),
  /** 最近一次失败时向用户显示的说明。 */
  errorMessage: z.string().max(1000).optional(),
}
const portalTarget = z.object({
  /** 要跳转到的画布，省略时为默认画布。 */
  boardId: id.optional(),
  /** 跳转后要定位的节点，省略时只定位到画布。 */
  itemId: id.optional(),
})
// kind 区分各类节点，所有节点共用标识、画布位置和叠放顺序。
export const boardItemSchema = z.discriminatedUnion('kind', [
  z.object({
    ...common,
    kind: z.literal('camera'),
    /** 镜头预设的人物组合和站位。 */
    setup: cameraSetupSchema,
    /** 决定三维取景与投影的镜头参数。 */
    lens: lensSchema,
    /** 镜头连接的站位图或固定快照。 */
    blocking: blockingLinkSchema.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('blocking'),
    /** 人物、遮挡物和布景的平面布局。 */
    layout: blockingLayoutSchema,
    /** 用于接戏比较的前一场景。 */
    previous: blockingLinkSchema.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('review'),
    /** 验收页和各项检查的结果。 */
    review: pageReviewSchema,
  }),
  z.object({
    ...common,
    kind: z.literal('portal'),
    /** 传送门所指的画布或节点。 */
    target: portalTarget,
  }),
  z.object({
    ...common,
    kind: z.literal('page'),
    /** 此构图或分镜稿节点对应的画页版本。 */
    pageId: id,
  }),
  z.object({
    ...common,
    kind: z.literal('image'),
    /** 图片上的修稿批注。 */
    annotations,
    /** 图片节点引用的素材版本。 */
    assetId: id.optional(),
    /** 只展示某个参考细节时使用的视图标识。 */
    viewId: id.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('text'),
    /** 文本节点的正文，备注也使用此字段。 */
    text: boardText,
    /** 标为备注时的处理状态和关联位置。 */
    note: boardNoteSchema.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('nai-v5'),
    /** 此生图节点的参数，格式由节点类型决定。 */
    recipe: naiV5RecipeSchema,
    ...runFields,
  }),
  z.object({
    ...common,
    kind: z.literal('gpt-image'),
    /** 此生图节点的参数，格式由节点类型决定。 */
    recipe: gptImageRecipeSchema,
    ...runFields,
  }),
])
export const boardItemPatchSchema = z
  .strictObject({
    ...editable,
    /** 替换传送门的跳转目标。 */
    target: portalTarget,
    /** 更改镜头预设。 */
    setup: cameraSetupSchema,
    /** 更新镜头的完整取景参数。 */
    lens: lensSchema,
    /** 修改站位图中的人物、障碍或布景。 */
    layout: blockingLayoutSchema,
    /** 更新用于接戏的上一场景，null 表示断开。 */
    previous: blockingLinkSchema.nullable(),
    /** 更新站位或镜头来源，null 表示断开。 */
    blocking: blockingLinkSchema.nullable(),
    /** 替换 NovelAI 配方。 */
    recipe: naiV5RecipeSchema,
    /** 局部修改图像生成配方，省略的字段保持不变。 */
    gptRecipe: z.strictObject(gptRecipeFields).partial(),
    /** 修改生成结果的目标画格。 */
    targetPanel,
    /** 切换当前展示的结果版本。 */
    displayedAssetId: id,
    /** 更换图片节点的素材版本。 */
    assetId: id,
    /** 切换显示的参考细节。 */
    viewId: id,
    /** 替换文字或备注内容。 */
    text: boardText,
    /** 更新备注的状态和关联位置。 */
    note: boardNoteSchema,
    /** 更新验收页和检查项。 */
    review: reviewPatchSchema,
  })
  .partial()
export const boardNameSchema = z.string().trim().min(1).max(100)
export const maxProjectBoards = 200
export const maxBoardItems = 300
export const groupBoundsSchema = z.object({
  /** 编组左上角的画布横坐标，单位为像素。 */
  x: z.number().min(-60000).max(60000),
  /** 编组左上角的画布纵坐标，单位为像素。 */
  y: z.number().min(-60000).max(60000),
  /** 编组边框的画布宽度，单位为像素。 */
  width: z.number().min(80).max(120000),
  /** 编组边框的画布高度，单位为像素。 */
  height: z.number().min(80).max(120000),
})
export const boardGroupSchema = groupBoundsSchema.extend({
  /** 当前编组标识。 */
  id,
  /** 编组边框上的标题。 */
  title: boardNameSchema,
  /** 编组中各节点的标识。 */
  memberIds: z.array(id).max(maxBoardItems),
})
export type BoardGroup = z.infer<typeof boardGroupSchema>
export const boardSchema = z.object({
  /** 画布所对应的主画页版本。 */
  homePageId: id.optional(),
  /** 此画布内的节点编组。 */
  groups: z.array(boardGroupSchema).max(maxBoardItems).optional(),
  /** 画布名称，默认画布可省略。 */
  name: boardNameSchema.optional(),
  /** 画布列表中用于归类的组名。 */
  group: z.string().trim().min(1).max(60).optional(),
  /** 画布上的全部节点，默认空列表。 */
  items: z.array(boardItemSchema).max(maxBoardItems).default([]),
})
export const namedBoardSchema = boardSchema.extend({
  /** 命名画布的唯一标识。 */
  id,
  /** 画布标签栏中的显示名称。 */
  name: boardNameSchema,
})
export type Board = z.infer<typeof boardSchema>
export type BoardElement = z.infer<typeof boardItemSchema>
export type NaiV5Card = Extract<BoardElement, { kind: 'nai-v5' }>
export type BlockingCard = Extract<BoardElement, { kind: 'blocking' }>
export type CameraCard = Extract<BoardElement, { kind: 'camera' }>
export type GptImageCard = Extract<BoardElement, { kind: 'gpt-image' }>
export type GenerationCard = NaiV5Card | GptImageCard
