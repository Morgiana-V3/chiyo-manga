/** 校验对外编辑动作、批量画布步骤和本地文字草稿，提供可推导的动作类型。 */
import { z } from 'zod'

import { stageModelSchema } from '@/shared/stage/stage-model'
import { draftFrameSchema } from '@/shared/script/draft-schema'
import { savedPanelTemplateSchema, templateIds } from '@/shared/panel/panel-templates'

import { pageAnnotationSchema } from './annotation'
import {
  boardSchema,
  boardNameSchema,
  boardPlacementSchema,
  boardItemSchema,
  boardItemPatchSchema,
  boardGroupSchema,
  groupBoundsSchema,
} from './board'
import { continuitySchema } from './layer-effects'
import {
  identifier,
  boundedText,
  storyLinkSchema,
  layerSchema,
  maxBookPages,
  sampleSchema,
  pageSchema,
  scriptCorrection,
  proofSchema,
  pageFields,
  bindingSchema,
  referenceViewSchema,
  assetSchema,
} from './project'
import { regionSchema } from './region'

// 部分更新时不得把创建时的默认值写入未指定字段。
const patchObject = <T extends z.ZodRawShape>(shape: T) => {
  type OptionalShape = {
    [K in keyof T]: z.ZodOptional<T[K] extends z.ZodDefault<infer Inner> ? Inner : T[K]>
  }
  return z.object(
    Object.fromEntries(
      Object.entries(shape).map(([key, value]) => [
        key,
        z.optional(value instanceof z.ZodDefault ? value.removeDefault() : value),
      ]),
    ) as OptionalShape,
  )
}
const pageAnchor = z.object({
  /** 作为定位基准的画页版本。 */
  id: identifier,
  /** 放在基准页之前或之后。 */
  side: z.enum(['before', 'after']),
})
const insertAnchor = pageAnchor.extend({
  /** 插入位置，use-blank 表示使用空白页。 */
  side: z.enum(['before', 'after', 'use-blank']),
})
const letteringFields = z.object({
  /** 按连体气泡实际读序排列的各段对白。 */
  parts: z.array(boundedText).min(1).max(4),
  /** 说话人名称。 */
  speaker: z.string().max(100),
  /** 角色设定标识，传 null 解除关联。 */
  design: identifier.nullish(),
  /** 对白读序，从 1 开始，null 表示自动排序。 */
  order: z.number().int().min(1).max(500).nullable(),
})
const letteringEdit = z.object({
  type: z.literal('lettering.edit'),
  /** 提交对白时需要核对的画页版本。 */
  pageId: identifier,
  /** 要修改的对白图层标识。 */
  id: identifier,
  /** 开始编辑时的对白，提交时核对是否被其他操作修改。 */
  before: letteringFields,
  /** 作者编辑后的完整对白。 */
  after: letteringFields,
})
const scriptEdit = z.object({
  type: z.literal('story.edit'),
  /** 此次改写剧本的画页版本。 */
  pageId: identifier,
  /** 编辑时的画页名称。 */
  name: z.string().max(200),
  /** 编辑前的剧本原文，用于检查冲突。 */
  before: boundedText,
  /** 编辑后的完整剧本。 */
  after: boundedText,
})
export type ScriptEdit = z.infer<typeof scriptEdit>
// 本地恢复副本可以包含编辑中暂时无效的读序号。正式提交仍要经过动作校验。
export const textDraftSchema = z.object({
  /** 本地文字草稿所属的工程。 */
  projectId: identifier,
  /** 尚未提交的逐页剧本修改。 */
  scripts: z.array(scriptEdit).max(100),
  /** 尚未提交的逐条对白修改。 */
  lettering: z
    .array(
      letteringEdit.extend({
        /** 恢复时还原的对白输入，允许保留尚未校验的读序。 */
        after: letteringFields.extend({
          /** 输入中的读序号，尚未填写时为 null。 */
          order: z.number().nullable(),
        }),
      }),
    )
    .max(50000),
})
export type TextDrafts = z.infer<typeof textDraftSchema>
const storyLinkSet = z.object({
  type: z.literal('story.link.set'),
  /** 关联原句与画面的目标画页。 */
  pageId: identifier,
  /** 建立或更新的剧本与画面关联。 */
  link: storyLinkSchema,
})
const boardItemActions = [
  z.strictObject({
    type: z.literal('board.storyboard.add'),
    /** 分镜稿所在的画布，单独调用时默认使用默认画布。 */
    boardId: identifier.optional(),
    id: identifier.describe('新建分镜稿节点 ID'),
    /** 为这张分镜稿创建的画页版本标识。 */
    newPageId: identifier,
    /** 分镜稿的显示名称。 */
    name: z.string().trim().min(1).max(200).optional(),
    /** 节点左上角横坐标，单位为画布像素。 */
    x: boardPlacementSchema.shape.x,
    /** 节点左上角纵坐标，单位为画布像素。 */
    y: boardPlacementSchema.shape.y,
    /** 节点叠放次序，默认 0。 */
    z: boardPlacementSchema.shape.z,
    sourceCardId: identifier.optional().describe('可选，同画布构图节点 ID，仅沿用格框'),
    newPanelIds: z
      .array(identifier)
      .max(500)
      .default([])
      .describe('每个复制的可印刷画格使用一个新 ID，空白分镜稿可省略'),
  }),
  z.object({
    type: z.literal('board.item.add'),
    /** 接收新节点的画布，单独调用时默认使用默认画布。 */
    boardId: identifier.optional(),
    /** 要放入画布的新节点及其初始内容。 */
    item: boardItemSchema,
  }),
  z.object({
    type: z.literal('board.item.update'),
    /** 限定节点所在画布，单独调用时省略可按节点标识查找所属画布。 */
    boardId: identifier.optional(),
    /** 要修改的画布节点标识。 */
    id: identifier,
    /** 仅包含需要更改的节点属性。 */
    patch: boardItemPatchSchema,
  }),
  z.object({
    type: z.literal('board.item.remove'),
    /** 限定节点所在画布，单独调用时省略可按节点标识查找所属画布。 */
    boardId: identifier.optional(),
    /** 要从画布移除的节点标识。 */
    id: identifier,
  }),
] as const
const compositionLayerActions = [
  z.object({
    type: z.literal('panel.split'),
    /** 被切画格所在的画页，单独调用时默认当前页，画布批量步骤中必填。 */
    pageId: identifier.optional(),
    /** 被切开的画格标识。 */
    id: identifier,
    /** 分割后新增画格的标识，原格沿用原标识。 */
    newPanelId: identifier,
    /** 切线起点的纸面像素坐标。 */
    from: z.tuple([z.number().min(-20000).max(20000), z.number().min(-20000).max(20000)]),
    /** 切线终点的纸面像素坐标。 */
    to: z.tuple([z.number().min(-20000).max(20000), z.number().min(-20000).max(20000)]),
    /** 分割带宽度，单位为纸面像素，0 表示无间距。 */
    gap: z.number().min(0).max(100),
    /** 需复制的子图层原标识到新标识的映射。 */
    childIds: z.record(identifier, identifier),
    /** 开启时保留对白归属并维护读序。 */
    keepLettering: z.boolean().optional(),
    /** 指定唯一继承镜头的原格或新增格，省略时按面积和读序决定。 */
    shotTarget: z.enum(['original', 'new']).optional(),
  }),
  z.object({
    type: z.literal('panel.apply-template'),
    /** 套用模板的画页版本。 */
    pageId: identifier,
    /** 内置模板名称或完整的自定义模板。 */
    templateId: z.union([z.enum(templateIds), savedPanelTemplateSchema]),
    /** 默认叠加格框，remap 将原格内容映射到新布局。 */
    mode: z.enum(['overlay', 'remap']).optional(),
    /** 水平间距，单位为像素，优先于通用格距。 */
    gutterH: z.number().min(0).max(100).optional(),
    /** 垂直间距，单位为像素，优先于通用格距。 */
    gutterV: z.number().min(0).max(100).optional(),
    /** 仅为实际新增的画格预分配标识，顺序与创建次序一致。 */
    newPanelIds: z.array(identifier).max(50).optional(),
    /** 通用格距，单位为像素，未指定时按模板布局计算。 */
    gap: z.number().min(0).max(100).optional(),
  }),
  z.object({
    type: z.literal('balloon.merge'),
    /** 两个待合并气泡所在的画页。 */
    pageId: identifier,
    /** 合并后保留的主体气泡标识。 */
    id: identifier,
    /** 要并入主体的另一气泡图层标识。 */
    otherId: identifier,
  }),

  z.object({
    type: z.literal('layer.add'),
    /** 接收新图层的画页，单独调用时默认当前页，画布批量步骤中必填。 */
    pageId: identifier.optional(),
    /** 新图层的完整初始属性。 */
    layer: layerSchema,
    /** 是否按指定父画格放置新图层。 */
    placeInPanel: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('layer.update'),
    /** 要修改的画页，单独调用时默认当前页，画布批量步骤中必填。 */
    pageId: identifier.optional(),
    /** 属性待修改的图层标识。 */
    id: identifier,
    /** 只应用显式传入的字段，保留其余图层属性。 */
    patch: patchObject(layerSchema.omit({ id: true, kind: true, folderId: true }).shape),
  }),
  z.object({
    type: z.literal('layer.remove'),
    /** 要修改的画页，单独调用时默认当前页，画布批量步骤中必填。 */
    pageId: identifier.optional(),
    /** 要移除的图层标识。 */
    id: identifier,
  }),
] as const
export const boardEditStepSchema = z.discriminatedUnion('type', [
  ...boardItemActions,
  ...compositionLayerActions,
])
export const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('board.scene.add'),
    /** 导入工程并可由多个镜头共用的静态布景网格。 */
    model: stageModelSchema,
  }),
  z.object({
    type: z.literal('board.scene.remove'),
    /** 要从工程移除的布景模型摘要。 */
    modelId: stageModelSchema.shape.id,
  }),
  z.object({
    type: z.literal('board.group'),
    /** 编组所在的画布，省略时为默认画布。 */
    boardId: identifier.optional(),
    /** 编组操作及其对应的参数。 */
    edit: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('create'),
        /** 新建编组的边界、标题和成员。 */
        group: boardGroupSchema,
      }),
      z.object({
        kind: z.literal('remove'),
        /** 当前操作针对的编组标识。 */
        id: identifier,
      }),
      z.object({
        kind: z.literal('rename'),
        /** 当前操作针对的编组标识。 */
        id: identifier,
        /** 修改后的组名。 */
        title: boardNameSchema,
      }),
      z.object({
        kind: z.literal('resize'),
        /** 当前操作针对的编组标识。 */
        id: identifier,
        /** 重新设置的编组边界，单位为画布像素。 */
        bounds: groupBoundsSchema,
      }),
      z.object({
        kind: z.literal('move'),
        /** 当前操作针对的编组标识。 */
        id: identifier,
        /** 编组的横向位移，单位为画布像素。 */
        dx: z.number(),
        /** 编组的纵向位移，单位为画布像素。 */
        dy: z.number(),
      }),
    ]),
  }),
  z.object({
    type: z.literal('dialogue.sync-speaker-style'),
    /** 样式来源对白所在的画页。 */
    pageId: identifier,
    /** 提供说话人样式的对白图层。 */
    id: identifier,
  }),
  z.object({
    type: z.literal('board.place-spread'),
    /** 放置对开两页的画布，省略时为默认画布。 */
    boardId: identifier.optional(),
    /** 将并排放置的两个画页版本。 */
    pageIds: z.tuple([identifier, identifier]),
    /** 与两个画页一一对应的新节点标识。 */
    newItemIds: z.tuple([identifier, identifier]),
  }),
  z.object({
    type: z.literal('board.remove'),
    /** 要移除的命名画布，不能移除默认画布。 */
    boardId: identifier,
  }),
  z.object({
    type: z.literal('board.organize-pages'),
    /** 限制需要整理到独立画布的画页范围。 */
    pageIds: z.array(identifier).min(1).max(maxBookPages).optional(),
  }),
  z.object({
    type: z.literal('board.add'),
    /** 新建命名画布的标识。 */
    id: identifier,
    /** 新画布的显示名称。 */
    name: boardNameSchema,
  }),
  z.object({
    type: z.literal('board.rename'),
    /** 所在的画布分组名称，null 表示移出分组。 */
    group: boardSchema.shape.group.nullable(),
    /** 要改名的画布，省略时为默认画布。 */
    boardId: identifier.optional(),
    /** 修改后的画布名称。 */
    name: boardNameSchema,
  }),
  z.object({
    type: z.literal('board.annotation.add'),
    /** 被标注的图片或生图节点。 */
    cardId: identifier,
    /** 要添加到节点的修稿批注。 */
    annotation: pageAnnotationSchema,
  }),
  z.object({
    type: z.literal('board.annotation.edit-draft'),
    /** 批注所在的画布节点。 */
    cardId: identifier,
    /** 要修改的批注草稿标识。 */
    annotationId: identifier,
    /** 本次提交的修稿方式、区域、提示词和参考图。 */
    patch: pageAnnotationSchema
      .pick({ mode: true, region: true, prompt: true, references: true })
      .strict(),
  }),
  z.object({
    type: z.literal('board.annotation.remove-draft'),
    /** 批注所在的画布节点。 */
    cardId: identifier,
    /** 要移除的批注草稿标识。 */
    annotationId: identifier,
  }),
  z.object({
    type: z.literal('board.annotation.adopt'),
    /** 接收采用结果的节点。 */
    cardId: identifier,
    /** 生成候选图的批注标识。 */
    annotationId: identifier,
    /** 选中的候选图素材版本。 */
    assetId: identifier,
    /** 采用后是否立即将节点展示切换到该结果。 */
    switchDisplay: z.boolean(),
  }),
  ...boardItemActions,
  z.object({
    type: z.literal('layer.insert-card'),
    /** 提供来源和目标节点的画布，省略时为默认画布。 */
    boardId: identifier.optional(),
    /** 目标画页版本，须与目标节点引用的页面匹配。 */
    pageId: identifier,
    /** 接收画稿的画页节点。 */
    pageItemId: identifier,
    /** 提供图片的来源节点。 */
    sourceId: identifier,
    /** 拖入时指定的素材版本。 */
    assetId: identifier,
    /** 拖入素材中的局部视图，省略时采用整图。 */
    viewId: identifier.optional(),
    /** 指定放置位置的目标图层，null 表示未指定图层。 */
    targetId: identifier.nullable(),
    /** 插在目标上方、下方或放入目标内部。 */
    placement: z.enum(['above', 'below', 'inside']),
  }),
  z.object({
    type: z.literal('panel.order'),
    /** 调整画格阅读顺序的画页版本。 */
    pageId: identifier,
    /** 依次排列的画格标识。 */
    ids: z.array(identifier).min(1).max(500),
    /** 开启时清除手工读序，恢复根据布局推算。 */
    automatic: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('layer.translate'),
    /** 位移作用的画页版本。 */
    pageId: identifier,
    /** 移动的目标图层，选中组时一并移动组内图层。 */
    id: identifier,
    /** 水平位移，单位为纸面像素。 */
    dx: z.number().finite(),
    /** 垂直位移，单位为纸面像素。 */
    dy: z.number().finite(),
    /** 是否只移动格框，默认随格带动内容。 */
    frameOnly: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('layer.transform'),
    /** 变换作用的画页版本。 */
    pageId: identifier,
    /** 需要更新包围盒的图层标识。 */
    id: identifier,
    /** 变换后的纸面位置、尺寸及旋转角。 */
    box: layerSchema.pick({ x: true, y: true, width: true, height: true, rotation: true }),
  }),
  z.object({
    type: z.literal('board.edit'),
    /** 整批操作的目标画布，省略时为默认画布，各步骤沿用此值。 */
    boardId: identifier.optional(),
    /** 同一次画布编辑中顺序执行的步骤，最多 120 个。 */
    actions: z.array(boardEditStepSchema).min(1).max(120),
  }),
  z.object({
    type: z.literal('annotation.add'),
    /** 承载新批注的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 加到画页上的完整修稿批注。 */
    annotation: pageAnnotationSchema,
  }),
  z.object({
    type: z.literal('annotation.update'),
    /** 批注所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 要编辑的页面批注标识。 */
    id: identifier,
    /** 需要修改的批注字段，保留原标识和批注序号。 */
    patch: patchObject(pageAnnotationSchema.omit({ id: true, index: true, createdAt: true }).shape),
  }),
  z.object({
    type: z.literal('annotation.remove'),
    /** 批注所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 要移除的页面批注标识。 */
    id: identifier,
  }),
  z.object({
    type: z.literal('annotation.adopt'),
    /** 采用修订结果的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 产生候选图的画页批注。 */
    annotationId: identifier,
    /** 选作修订稿的素材版本。 */
    assetId: identifier,
    /** 需要新建结果图层时使用的标识。 */
    newLayerId: identifier.optional(),
  }),
  z.object({
    type: z.literal('region.set'),
    /** 区域所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 承载区域标记的图片图层标识。 */
    id: identifier,
    /** 新增或更新的命名选区，包含轮廓及参考信息。 */
    region: regionSchema,
  }),
  z.object({
    type: z.literal('region.remove'),
    /** 区域所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 承载区域标记的图片图层标识。 */
    id: identifier,
    /** 要从画稿移除的选区标识。 */
    regionId: identifier,
  }),
  z.object({
    type: z.literal('layer.extract'),
    /** 提取操作所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 提取区域使用的墨色强度，范围为 0 到 1。 */
    inkDensity: z.number().min(0).max(1).optional(),
    /** 改用其他位置取样时的偏移和调色参数。 */
    sample: sampleSchema.optional(),
    /** 核对原图版本所用的素材标识。 */
    sourceAssetId: identifier.optional(),
    /** 提供选区的原图片图层标识。 */
    id: identifier,
    /** 从原图中提取的选区标识。 */
    regionId: identifier,
    /** 提取后创建的图片图层标识。 */
    newLayerId: identifier,
  }),
  z.object({
    type: z.literal('region.to-panel'),
    /** 选区与目标画格所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 提供选区的图片图层标识。 */
    id: identifier,
    /** 用于提取内容的原图版本。 */
    sourceAssetId: identifier,
    /** 要复制的局部区域。 */
    regionId: identifier,
    /** 接收区域图像的目标画格。 */
    panelId: identifier,
    /** 在目标画格中新建的图层标识。 */
    newLayerId: identifier,
  }),
  z.object({
    type: z.literal('image.patch'),
    /** 局部修补所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 被修补的原图片图层标识。 */
    id: identifier,
    /** 被修补的原素材版本。 */
    sourceAssetId: identifier,
    /** 贴回选区的修订素材版本。 */
    assetId: identifier,
    /** 限定修补范围的选区标识。 */
    regionId: identifier,
    /** 新增局部修补图层的标识。 */
    newLayerId: identifier,
  }),
  z.object({
    type: z.literal('image.replace'),
    /** 更换素材的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 开启时采用抠图结果的轮廓。 */
    useMatteOutline: z.literal(true).optional(),
    /** 要切换素材版本的图层标识。 */
    id: identifier,
    /** 替换前应匹配的原素材版本。 */
    sourceAssetId: identifier,
    /** 要换入的素材版本。 */
    assetId: identifier,
  }),
  z.object({
    type: z.literal('panel.adjust-layout'),
    /** 调整格框及相邻画格的画页版本。 */
    pageId: identifier,
    /** 开始拖动的画格标识。 */
    panelId: identifier,
    /** 被拖动的轮廓边索引，从 0 开始。 */
    edge: z.number().int().min(0).max(31),
    /** 拖动整条边的中点或单独调整起止端点。 */
    handle: z.enum(['middle', 'start', 'end']),
    /** 横向和纵向位移，单位为纸面像素。 */
    delta: z.tuple([z.number().finite(), z.number().finite()]),
    /** 默认联动相邻格，开启后只调指定画格。 */
    solo: z.boolean().default(false),
  }),
  z.object({
    type: z.literal('panel.adjust-gutter'),
    /** 两个相邻画格所在的画页版本。 */
    pageId: identifier,
    /** 格缝一侧的画格标识。 */
    before: identifier,
    /** 格缝另一侧的画格标识。 */
    after: identifier,
    /** 调整方向，x 为水平，y 为垂直。 */
    axis: z.enum(['x', 'y']),
    /** 沿指定轴移动的距离，单位为纸面像素。 */
    delta: z.number().finite(),
  }),
  ...compositionLayerActions,
  z.object({
    type: z.literal('layer.paste'),
    /** 接收所复制图层的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 复制图层时的来源工程标识。 */
    sourceProjectId: identifier,
    /** 剪贴板中待粘贴的图层集合。 */
    layers: z.array(layerSchema).min(1).max(500),
    /** 复制时作为主选对象的图层标识。 */
    selectedId: identifier,
  }),
  z.object({
    type: z.literal('layer.order'),
    /** 要调整叠放次序的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 要上移或下移的图层标识。 */
    id: identifier,
    /** 在图层叠放次序中上移或下移。 */
    direction: z.enum(['up', 'down']),
  }),
  z.object({
    type: z.literal('layer.move'),
    /** 调整层级的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 要改变层级或归属的图层标识。 */
    id: identifier,
    /** 相对放置的目标图层，null 表示未指定图层。 */
    targetId: identifier.nullable(),
    /** 插到目标前后或移入目标内部。 */
    placement: z.enum(['above', 'below', 'inside']),
  }),
  z.object({
    type: z.literal('layer.ungroup'),
    /** 解散图层组的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 要解散的图层组标识。 */
    id: identifier,
  }),
  z.object({
    type: z.literal('selection.set'),
    /** 要选中的图层标识，null 表示取消选择。 */
    id: identifier.nullable(),
  }),
  z.object({
    type: z.literal('page.add'),
    /** 要加入工程的画页初始内容。 */
    page: pageSchema,
    /** 是否同时按画页整理画布。 */
    pageBoards: z.boolean().optional(),
    /** 作为指定页的备选，standalone 表示独立备选。 */
    draftOf: z.union([identifier, z.literal('standalone')]).optional(),
    /** 指定新增页的插入位置。 */
    anchor: insertAnchor.optional(),
    /** 新页在画布上的节点位置和大小。 */
    boardPlacement: boardPlacementSchema.optional(),
    /** 加入后是否激活新页，默认是。 */
    activate: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('page.move'),
    /** 要移动的画页版本。 */
    id: identifier,
    /** 移动目的地的参照页及前后关系。 */
    anchor: pageAnchor,
  }),
  z.object({
    type: z.literal('page.duplicate-variant'),
    /** 要复制为备选的原画页版本。 */
    sourcePageId: identifier,
    /** 作为备选放置参照的来源节点，指定后在画布放置副本。 */
    sourceItemId: identifier.optional(),
    /** 是否同时在画布中放置备选节点。 */
    place: z.boolean().optional(),
    /** 新的备选版本标识。 */
    newPageId: identifier,
    /** 备选版本的显示名称。 */
    name: pageSchema.shape.name.optional(),
  }),
  z.object({
    type: z.literal('page.adopt-variant'),
    /** 选为当前页正稿的版本标识。 */
    pageId: identifier,
  }),
  z.object({
    type: z.literal('page.assign'),
    /** 要分配到指定页位的版本标识。 */
    pageId: identifier,
    /** 备选要归入的目标页位标识。 */
    slotId: identifier,
  }),
  z.object({
    type: z.literal('page.remove'),
    /** 从工程中移除的画页版本。 */
    pageId: identifier,
  }),
  z.object({
    type: z.literal('page.withdraw'),
    /** 从正稿转回备选的画页版本。 */
    pageId: identifier,
  }),
  z.object({
    type: z.literal('page.remove-variant'),
    /** 要删除的非采用版本，不能指向正稿。 */
    pageId: identifier,
  }),
  z.object({
    type: z.literal('pages.insert'),
    /** 是否将插入的页面按页整理为画布。 */
    pageBoards: z.boolean().optional(),
    /** 依次插入的画页，单批最多 100 页。 */
    pages: z.array(pageSchema).min(1).max(100),
    /** 批量插入所用的参照画页和位置。 */
    anchor: insertAnchor,
  }),
  z.object({
    type: z.literal('page.select'),
    /** 要激活的画页版本。 */
    id: identifier,
    /** 切页后需要选中的图层标识。 */
    layerId: identifier.optional(),
  }),
  z.object({
    type: z.literal('continuity.set'),
    /** 衔接核对结果存放的画页版本。 */
    pageId: identifier,
    /** 保存核对记录的目标画格标识。 */
    id: identifier,
    /** 前后画面的接戏核对记录，null 表示清除。 */
    review: continuitySchema.nullable(),
  }),
  z.object({
    type: z.literal('panel.bind-design'),
    /** 关联角色或物件设定的画页版本。 */
    pageId: identifier,
    /** 接收设定引用的画格。 */
    panelId: identifier,
    /** 作为画格设定依据的素材版本。 */
    referenceId: identifier,
  }),
  z.object({
    type: z.literal('draft.confirm'),
    /** 作者确认的整页底稿版本。 */
    assetId: identifier,
    /** 非空白页确认底稿时分配给新页的标识，空白页复用原标识。 */
    pageId: identifier,
    /** 新画页的显示名称。 */
    name: z.string().trim().min(1).max(200),
    /** 目标纸页宽度，单位为像素。 */
    width: z.number().int().min(256).max(6000),
    /** 用于精制的画风参考版本。 */
    styleId: identifier.optional(),
    /** 网线频率，单位为每英寸线数。 */
    toneLpi: z.number().int().min(20).max(100).optional(),
    /** 作者确认的时间，采用 ISO 日期时间字符串。 */
    confirmedAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('draft.cut'),
    /** 已确认底稿所在的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 要从底稿裁出的画格标识。 */
    panelId: identifier,
    /** 底稿上的矩形范围、实际轮廓及图片图层标识。 */
    frame: draftFrameSchema,
  }),
  z.object({
    type: z.literal('draft.adopt'),
    /** 采用单格修订的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 采用为单格修订结果的素材版本。 */
    assetId: identifier,
  }),
  storyLinkSet,
  z.object({
    type: z.literal('story.reconcile'),
    /** 要重新核对剧本关联的画页版本。 */
    pageId: identifier,
    /** 需要重新定位、调整或解除的剧本关联。 */
    edits: z.array(scriptCorrection).min(1).max(2000),
  }),
  z.object({
    type: z.literal('story.link.remove'),
    /** 解除剧本关联的画页版本。 */
    pageId: identifier,
    /** 要解除的剧本关联标识。 */
    id: identifier,
  }),
  z.object({
    type: z.literal('proof.set'),
    /** 开始核对时的画页标识，提交时须仍为当前页。 */
    pageId: identifier,
    /** 保存的设定核对记录及结论。 */
    proof: proofSchema,
  }),
  z.object({
    type: z.literal('proof.remove'),
    /** 核对记录所在的画页标识，删除时须仍为当前页。 */
    pageId: identifier,
    /** 要删除的核对记录标识。 */
    id: identifier,
  }),
  z.object({
    type: z.literal('page.update'),
    /** 编辑页面属性的画页，默认当前页。 */
    pageId: identifier.optional(),
    /** 仅包含允许直接调整的画页属性。 */
    patch: pageFields
      .omit({
        variantGroupId: true,
        adopted: true,
        id: true,
        layers: true,
        proofs: true,
        storyLinks: true,
        approvedDraft: true,
        annotations: true,
      })
      .partial(),
  }),
  letteringEdit,
  z.object({
    type: z.literal('lettering.batch'),
    /** 按编辑顺序提交的对白和剧本改动。 */
    edits: z
      .array(z.discriminatedUnion('type', [letteringEdit, scriptEdit]))
      .min(1)
      .max(50100),
  }),
  z.object({
    type: z.literal('story.place'),
    /** 要放入剧本内容的画页版本。 */
    pageId: identifier,
    /** 要放入页面的图层。 */
    layer: layerSchema,
    /** 与该图层一起建立的剧本关联。 */
    link: storyLinkSchema,
  }),
  z.object({
    type: z.literal('story.place-batch'),
    /** 同一批剧本内容的目标画页版本。 */
    pageId: identifier,
    /** 同时放入页面的图层与剧本关联对。 */
    entries: z
      .array(
        z.object({
          /** 由剧本生成的画面图层。 */
          layer: layerSchema,
          /** 指向同一图层的剧本关联。 */
          link: storyLinkSchema,
        }),
      )
      .min(1)
      .max(500),
  }),
  z.object({
    type: z.literal('project.binding'),
    /** 更新整册的阅读方向和首页装订方式。 */
    binding: bindingSchema,
  }),
  z.object({
    type: z.literal('project.rename'),
    /** 修改后的工程显示名称。 */
    name: z.string().min(1).max(200),
  }),
  z.object({
    type: z.literal('asset.view.set'),
    /** 所属的素材版本。 */
    id: identifier,
    /** 需要添加或更新的局部参考视图。 */
    view: referenceViewSchema,
  }),
  z.object({
    type: z.literal('asset.view.remove'),
    /** 所属的素材版本。 */
    id: identifier,
    /** 要移除的局部参考视图标识。 */
    viewId: identifier,
  }),
  z.object({
    type: z.literal('asset.update'),
    /** 需要修改的素材版本。 */
    id: identifier,
    /** 本次修改的素材属性，省略字段维持原值。 */
    patch: patchObject(
      assetSchema.pick({
        name: true,
        kind: true,
        notes: true,
        adopted: true,
        libraryRole: true,
        originBoardId: true,
        draftRejected: true,
      }).shape,
    ),
  }),
  z.object({ type: z.literal('history.undo') }),
  z.object({ type: z.literal('history.redo') }),
])
export type Action = z.infer<typeof actionSchema>
