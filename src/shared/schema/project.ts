/** 漫画工程的持久化结构。统一定义画页、图层、素材、生成记录及工程容量。 */

import { z } from 'zod'

import { samplers, schedules } from '@/shared/config/nai-sampling'
import {
  draftFrameSchema,
  panelEditSchema,
  approvedDraftSchema,
} from '@/shared/script/draft-schema'
import { matteSchema } from '@/shared/artwork/foreground'
import { inkBalloonIds } from '@/shared/lettering/ink-balloons'
import { screenPhotoSchema } from '@/shared/artwork/screen-photo'
import { stageModelSchema } from '@/shared/stage/stage-model'
import { surfaceTextSchema } from '@/shared/artwork/surface-text'

import { pageAnnotationSchema } from './annotation'
import { maxProjectBoards, maxBoardItems, boardSchema, namedBoardSchema } from './board'
import {
  continuitySchema,
  soundCurveSchema,
  motionSchema,
  standingFigureSchema,
} from './layer-effects'
import { regionSchema, maskSchema } from './region'

export const assetKinds = ['character', 'outfit', 'prop', 'scene', 'style', 'artwork'] as const
export const assetLabels: Record<(typeof assetKinds)[number], string> = {
  character: '人物',
  outfit: '服装',
  prop: '道具',
  scene: '场景',
  style: '画风',
  artwork: '画稿',
}
export const identifier = z.string().uuid()
const color = z.string().regex(/^(#[0-9a-fA-F]{6}|none)$/)
export const boundedText = z.string().max(10000)
const pixelOffset = z.number().int().min(-100000).max(100000)
const channelShift = z.number().int().min(-255).max(255)
export const sampleSchema = z.object({
  /** 采样贴合时是否参考目标色调。 */
  matchTone: z.boolean().optional(),
  /** 采样横向偏移，单位为原图像素。 */
  dx: pixelOffset,
  /** 采样纵向偏移，单位为原图像素。 */
  dy: pixelOffset,
  /** 红、绿、蓝三个通道的亮度增量，负数使该通道变暗。 */
  tone: z.tuple([channelShift, channelShift, channelShift]),
})
const point = z.tuple([z.number().min(-4).max(5), z.number().min(-4).max(5)])
export const layerSchema = z.object({
  /** 底稿中的取景范围和图像关联。 */
  draftFrame: draftFrameSchema.optional(),
  /** 分镜格绑定的三维镜头，传 null 解除绑定。 */
  storyboardShot: z
    .strictObject({
      /** 同一画布上的镜头节点标识。 */
      cameraId: identifier,
      /** 开启后仅显示人物，默认保留完整场景。 */
      subjectsOnly: z.boolean().optional(),
    })
    .nullish(),
  /** 此格采用的分镜技法和步骤。 */
  storyboardTechniques: z
    .array(
      z.object({
        /** 资料库中的技法标识。 */
        id: z.string().min(1).max(100),
        /** 采用的技法步骤，从 1 开始。 */
        step: z.number().int().min(1).max(6),
        /** 在分镜中显示的技法标题。 */
        title: z.string().min(1).max(200),
      }),
    )
    .max(64)
    .optional(),
  /** 本格下一轮修图要求和参考素材。 */
  editBrief: z
    .object({
      /** 本轮修图指令。 */
      instruction: z.string().max(2500),
      /** 此次修图额外使用的素材标识。 */
      referenceIds: z.array(identifier).max(15),
    })
    .optional(),
  /** 图层标识，供画格、分组和其他图层引用。 */
  id: identifier,
  /** 决定图层的渲染方式和可用动作。 */
  kind: z.enum(['panel', 'image', 'text', 'balloon', 'stroke', 'effect', 'group']),
  /** 图层列表中的名称。 */
  name: z.string().min(1).max(200),
  /** 前后画面的接戏比对记录。 */
  continuityReview: continuitySchema.nullish(),
  /** 图层未旋转时左上角的横坐标，单位为纸面像素。 */
  x: z.number().min(-10000).max(12000),
  /** 图层未旋转时左上角的纵坐标，单位为纸面像素。 */
  y: z.number().min(-10000).max(10000),
  /** 图层局部宽度，单位为纸面像素。 */
  width: z.number().min(8).max(12000),
  /** 图层局部高度，单位为纸面像素。 */
  height: z.number().min(8).max(10000),
  /** 绕中心旋转的角度，默认 0 度。 */
  rotation: z.number().min(-360).max(360).default(0),
  /** 图层自身是否显示，默认显示，还受所在组的可见性影响。 */
  visible: z.boolean().default(true),
  /** 是否作为草稿在正式出稿时排除。 */
  draft: z.boolean().optional(),
  /** 是否锁定编辑，默认不锁定。 */
  locked: z.boolean().default(false),
  /** 图层不透明度，默认 1 即完全不透明。 */
  opacity: z.number().min(0).max(1).default(1),
  /** 填充色，默认白色，none 表示无填充。 */
  fill: color.default('#ffffff'),
  /** 描边颜色，默认 #171717，none 表示无描边。 */
  stroke: color.default('#171717'),
  /** 描边宽度，单位为像素，默认 3，设为 0 可隐藏格框。 */
  strokeWidth: z.number().min(0).max(40).default(3),
  /** 文字或主气泡的正文，默认空字符串。 */
  text: boundedText.default(''),
  /** 拟声字的路径与沿线排版参数。 */
  soundCurve: soundCurveSchema.nullish(),
  /** 字号，单位为像素，默认 28。 */
  fontSize: z.number().min(8).max(300).default(28),
  /** 是否竖排文字，默认横排。 */
  vertical: z.boolean().default(false),
  /** 旧式气泡的尾尖偏移，单位为像素，默认 35。 */
  tail: z.number().min(-200).max(200).default(35),
  /** 框的几何形状，默认矩形。 */
  shape: z.enum(['rectangle', 'ellipse', 'slant', 'polygon']).default('rectangle'),
  /** 嵌入画面内屏幕的图像和透视参数。 */
  screenPhoto: screenPhotoSchema.nullish(),
  /** 贴合物体表面的文字及透视参数。 */
  surfaceText: surfaceTextSchema.nullish(),
  /** 采用同系列新画稿时是否跟随切换版本。 */
  followArtVersion: z.boolean().optional(),
  /** 场景图取景所用的素材、焦点和倍率。 */
  sceneCamera: z
    .object({
      /** 取景使用的场景素材版本。 */
      assetId: identifier,
      /** 原图中取景中心的归一化坐标。 */
      focus: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
      /** 相对基础取景的放大倍数，范围为 1 到 12。 */
      zoom: z.number().min(1).max(12),
    })
    .nullish(),
  /** 多边形格框相对自身宽高的顶点，坐标范围为 0 到 1。 */
  vertices: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(32)
    .optional(),
  /** 气泡样式，省略时兼容旧式气泡。 */
  balloonStyle: z
    .enum([
      'oval',
      'organic',
      'thought',
      'shout',
      'whisper',
      'caption',
      'burst',
      'radio',
      'tremble',
      'borderless',
    ])
    .optional(),
  /** 手绘气泡轮廓的素材编号，null 表示取消。 */
  balloonInk: z.enum(inkBalloonIds).nullable().optional(),
  /** 气泡局部坐标系内的八个形状控制点。 */
  outline: z.array(point).length(8).optional(),
  /** 自定义气泡尾巴，空数组表示不画尾巴。 */
  tails: z
    .array(
      z.object({
        /** 尾尖在气泡局部的相对坐标，允许伸出气泡。 */
        tip: point,
        /** 尾巴弯曲控制点的相对坐标。 */
        bend: point,
        /** 尾尖跟随的图片位置，省略时按气泡的局部坐标绘制。 */
        anchor: z
          .object({
            /** 尾尖跟随的图片图层标识。 */
            layerId: identifier,
            /** 设置落点时使用的素材版本。 */
            assetId: identifier,
            /** 尾尖在原素材上的像素坐标，含采样偏移。 */
            point: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
          })
          .optional(),
        /** 尾巴根部相对于气泡尺寸的宽度。 */
        width: z.number().min(0.02).max(0.6),
      }),
    )
    .max(4)
    .optional(),
  /** 与主气泡相连的副气泡及对白。 */
  lobes: z
    .array(
      z.object({
        /** 副气泡相对主气泡的横向位置。 */
        x: z.number().min(-2).max(2),
        /** 副气泡相对主气泡的纵向位置。 */
        y: z.number().min(-2).max(2),
        /** 自定义副气泡的局部轮廓。 */
        contour: z.array(point).min(3).max(192).optional(),
        /** 开启时此段对白排在主气泡之前。 */
        beforeBody: z.boolean().optional(),
        /** 副气泡宽度与主气泡宽度之比。 */
        width: z.number().min(0.2).max(2),
        /** 副气泡高度与主气泡高度之比。 */
        height: z.number().min(0.2).max(2),
        /** 副气泡中的对白。 */
        text: boundedText,
      }),
    )
    .max(3)
    .optional(),
  /** 文字与可排版区域边缘的距离，单位为像素，气泡默认 14。 */
  textPadding: z.number().min(0).max(100).optional(),
  /** 是否允许按文字内容调整气泡。 */
  autoFit: z.boolean().optional(),
  /** 特效类型，默认网点。 */
  effect: z.enum(['tone', 'speed', 'focus', 'action']).default('tone'),
  /** 是否允许内容越过所属画格。 */
  breakout: z.boolean().optional(),
  /** 允许越框的轮廓、边和遮挡关系。 */
  breakoutMask: z
    .object({
      /** 允许越框的归一化多边形集合。 */
      polygons: z
        .array(
          z
            .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
            .min(3)
            .max(128),
        )
        .min(1)
        .max(16),
      /** 越框内容可覆盖的其他画格标识。 */
      abovePanelIds: z.array(identifier).max(16).optional(),
      /** 允许越框的边索引，从 0 开始。 */
      edges: z.array(z.number().int().min(0).max(31)).max(32).optional(),
      /** 提供抠图轮廓的素材版本。 */
      matteAssetId: identifier.optional(),
    })
    .nullish(),
  /** 此格的构图、画稿与排字进度。 */
  panelStatus: z
    .object({
      /** 构图是否已确认。 */
      layout: z.boolean().optional(),
      /** 画稿是否已确认。 */
      art: z.boolean().optional(),
      /** 排字是否已确认。 */
      lettering: z.boolean().optional(),
      /** 有改动待重新核对的环节。 */
      pending: z
        .array(z.enum(['layout', 'art', 'lettering']))
        .max(3)
        .optional(),
    })
    .optional(),
  /** 内置字体名称或工程字体标识。 */
  fontFamily: z.string().trim().min(1).max(200).optional(),
  /** 字重，未指定时随字体选择。 */
  fontWeight: z.union([z.literal(400), z.literal(500), z.literal(700), z.literal(900)]).optional(),
  /** 字间距增量，单位为像素，默认 0。 */
  letterSpacing: z.number().min(-4).max(40).optional(),
  /** 行距相对字号的倍数，气泡样式默认 1.35，其余默认 1.4。 */
  lineHeight: z.number().min(1).max(2.4).optional(),
  /** 是否在竖排中合并横写短串。 */
  tateChuYoko: z.boolean().optional(),
  /** 竖排文字处理规则，默认 basic。 */
  verticalLanguage: z.enum(['basic', 'zh', 'ja']).optional(),
  /** 是否处理竖排注音。 */
  verticalRuby: z.boolean().optional(),
  /** 是否压缩标点所占空间。 */
  compactPunctuation: z.boolean().optional(),
  /** 是否均衡对白各行长度。 */
  balanceDialogue: z.boolean().optional(),
  /** 对白在排版框内的对齐方式。 */
  dialogueAlign: z.enum(['top', 'center', 'columns']).optional(),
  /** 效果线方向，默认 0 度。 */
  angle: z.number().min(-180).max(180).optional(),
  /** 效果线数量，集中线默认 50，其余默认 25。 */
  density: z.number().int().min(2).max(240).optional(),
  /** 效果线变化幅度，默认 0.35。 */
  variance: z.number().min(0).max(1).optional(),
  /** 效果线收尖程度，默认 1。 */
  taper: z.number().min(0).max(1).optional(),
  /** 集中线中心相对图层宽度的位置，缺省时沿用旧中心或 0.5。 */
  centerX: z.number().min(0).max(1).optional(),
  /** 集中线中心相对图层高度的位置，缺省时沿用旧中心或 0.5。 */
  centerY: z.number().min(0).max(1).optional(),
  /** 中心留白相对图层尺寸的半径，缺省时沿用旧半径或 0.22。 */
  innerRadius: z.number().min(0).max(0.49).optional(),
  /** 网点图案，默认圆点。 */
  pattern: z.enum(['dots', 'lines', 'sand']).optional(),
  /** 是否启用网点渐变。 */
  gradient: z.boolean().optional(),
  /** 网点渐变方向，单位为度。 */
  gradientAngle: z.number().min(-180).max(180).optional(),
  /** 渐变起点的强度比例，默认 1。 */
  gradientStart: z.number().min(0).max(1).optional(),
  /** 渐变终点的强度比例，默认 0。 */
  gradientEnd: z.number().min(0).max(1).optional(),
  /** 网点间距，单位为像素，默认 10。 */
  toneSpacing: z.number().min(2).max(80).optional(),
  /** 未指定覆盖率时使用的点半径，单位为像素，默认 2。 */
  toneRadius: z.number().min(0.25).max(32).optional(),
  /** 网点排列角度，默认 0 度。 */
  toneAngle: z.number().min(-180).max(180).optional(),
  /** 网点覆盖比例，未设置时直接使用点半径。 */
  toneDensity: z.number().min(0).max(0.78).nullish(),
  /** 限制网点生效区域的轮廓。 */
  toneMask: z
    .object({
      /** 网点作用范围的归一化轮廓。 */
      points: z
        .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
        .min(3)
        .max(512),
      /** 开启时对轮廓外部应用网点。 */
      inverted: z.boolean(),
    })
    .nullish(),
  /** 旧版集中线归一化中心，供未设置中心坐标的图层回退。 */
  focusCenter: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  /** 旧版集中线留白半径，供未设置内半径的图层回退。 */
  focusRadius: z.number().min(0).max(0.49).optional(),
  /** 格框延伸到纸边前的各边位置，再次操作时用于还原。 */
  bleedRestore: z
    .object({
      /** 延伸前上边的纸面纵坐标，单位为像素。 */
      top: z.number(),
      /** 延伸前下边的纸面纵坐标，单位为像素。 */
      bottom: z.number(),
      /** 延伸前左边的纸面横坐标，单位为像素。 */
      left: z.number(),
      /** 延伸前右边的纸面横坐标，单位为像素。 */
      right: z.number(),
    })
    .partial()
    .optional(),
  /** 动作线的落点、线尾和发散方式。 */
  motion: motionSchema.optional(),
  /** 此图层实际使用的素材版本。 */
  assetId: identifier.optional(),
  /** 原图上命名的局部编辑区域，最多 32 个。 */
  regions: z.array(regionSchema).max(32).optional(),
  /** 原图归一化裁切边界，依次为左、上、右、下。 */
  sourceCrop: z
    .tuple([
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
    ])
    .refine(([left, top, right, bottom]) => left < right && top < bottom)
    .optional(),
  /** 图层显示的原图范围及挖空区域。 */
  imageMask: maskSchema.optional(),
  /** 局部贴回时关联的原画稿图层标识。 */
  patchSourceId: identifier.optional(),
  /** 局部采样时的偏移与调色数据。 */
  sample: sampleSchema.optional(),
  /** 人物立绘的脚点、身高和地平面信息。 */
  standing: standingFigureSchema.nullish(),
  /** 调整画稿墨色的强度，范围为 0 到 1。 */
  inkDensity: z.number().min(0).max(1).optional(),
  /** 是否按灰度显示和出稿。 */
  grayscale: z.boolean().optional(),
  /** 画稿墨色的黑场阈值，范围为 0 到 220。 */
  inkBlackPoint: z.number().int().min(0).max(220).optional(),
  /** 局部明暗修正范围和强度。 */
  detailTone: z
    .object({
      /** 在原图中选取的归一化多边形顶点。 */
      points: maskSchema.shape.points.max(64),
      /** 明暗调整量，范围为负 100 到 100。 */
      amount: z.number().int().min(-100).max(100),
    })
    .nullish(),
  /** 此图层可切换的素材版本标识。 */
  imageVersions: z.array(identifier).max(50).optional(),
  /** 关联参考素材的标识，默认空列表。 */
  referenceIds: z.array(identifier).max(30).default([]),
  /** 所属画格标识，null 表示解除画格归属。 */
  parentId: identifier.nullable().optional(),
  /** 所在图层组的标识，null 表示移出分组。 */
  folderId: identifier.nullable().optional(),
  /** 笔画在图层内的像素坐标序列，默认空列表。 */
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .max(5000)
    .default([]),
  /** 对应笔画采样点的压感，范围为 0 到 1。 */
  inkPressure: z.array(z.number().min(0).max(1)).min(1).max(5000).nullish(),
  /** 这段对白的说话人名称。 */
  speaker: z.string().max(100).optional(),
  /** 说话人绑定的角色设定，null 表示解除关联。 */
  speakerDesignId: identifier.nullish(),
  /** 画格或对白的读序，从 1 开始，null 表示清除指定顺序。 */
  readingOrder: z.number().int().min(1).max(500).nullable().optional(),
  /** 与图层关联的生图提示词，默认空字符串。 */
  prompt: boundedText.default(''),
  /** 图层备注，默认空字符串。 */
  notes: boundedText.default(''),
})
export type Layer = z.infer<typeof layerSchema>
const pixelRectSchema = z.object({
  /** 裁切矩形左边距，单位为原图像素。 */
  left: z.number().int().nonnegative(),
  /** 裁切矩形上边距，单位为原图像素。 */
  top: z.number().int().nonnegative(),
  /** 裁切宽度，单位为原图像素。 */
  width: z.number().int().positive(),
  /** 裁切高度，单位为原图像素。 */
  height: z.number().int().positive(),
})
export const sampleViewSchema = z.enum(['sample-art', 'sample-final'])
export const sampleRequestSchema = z.object({
  /** 保存为素材时使用的名称。 */
  name: z.string().trim().min(1).max(200),
  /** 保存后归入的素材类别。 */
  kind: z.enum(assetKinds),
  /** 预览图上的像素取样区。 */
  rect: pixelRectSchema,
  /** 选区对应的预览摘要，防止提交过期取样。 */
  previewHash: z.string().regex(/^[a-f0-9]{64}$/),
})
export type SampleRequest = z.infer<typeof sampleRequestSchema>
export type SampleView = z.infer<typeof sampleViewSchema>
const panelSampleSchema = z.object({
  /** 取样来源的画页版本。 */
  pageId: identifier,
  /** 取样来源的画格图层标识。 */
  panelId: identifier,
  /** 取样时的画页名称。 */
  pageName: z.string(),
  /** 取样时的画格名称。 */
  panelName: z.string(),
  /** 来源预览图宽度，单位为像素。 */
  sourceWidth: z.number().int().positive(),
  /** 来源预览图高度，单位为像素。 */
  sourceHeight: z.number().int().positive(),
  /** 原始预览图上的像素选区。 */
  rect: pixelRectSchema,
  /** 取样使用画稿还是最终合成画面。 */
  view: sampleViewSchema,
  /** 取样像素摘要，供核对来源。 */
  pixelHash: z.string().regex(/^[a-f0-9]{64}$/),
})
export const referenceViewSchema = pixelRectSchema.extend({
  /** 使用此局部参考时需要遵守的要求。 */
  requirement: z.string().trim().min(1).max(240).optional(),
  /** 同一素材下可重复引用的细节标识。 */
  id: identifier,
  /** 细节在参考列表中的显示名称。 */
  name: z.string().trim().min(1).max(100),
})
export type ReferenceView = z.infer<typeof referenceViewSchema>
export type PixelRect = z.infer<typeof pixelRectSchema>
export const assetSchema = z.object({
  /** 素材创建时所在的画布标识。 */
  originBoardId: z.string().max(64).optional(),
  /** 产生这份候选图的批注来源。 */
  annotationResult: z
    .object({
      /** 被批注的画页版本。 */
      pageId: identifier,
      /** 生成此候选结果的批注标识。 */
      annotationId: identifier,
      /** 提交时使用的画面快照版本。 */
      sourceSnapshotAssetId: identifier.optional(),
    })
    .optional(),
  /** 是否已否决此底稿。 */
  draftRejected: z.boolean().optional(),
  /** 素材在图库中作为参考还是作品内容。 */
  libraryRole: z.enum(['reference', 'work']).optional(),
  /** 画格修订的来源和参考信息。 */
  panelEdit: panelEditSchema.optional(),
  /** 素材的具体版本标识。 */
  id: identifier,
  /** 素材的显示名称。 */
  name: z.string().min(1).max(200),
  /** 素材类别，用于筛选和引用。 */
  kind: z.enum(assetKinds),
  /** 素材备注，默认空字符串。 */
  notes: boundedText.default(''),
  /** 同一系列内的版本号，默认 1。 */
  version: z.number().int().positive().default(1),
  /** 同一素材的所有版本共用的系列标识。 */
  familyId: identifier,
  /** 此版本是否已被采用，默认否。 */
  adopted: z.boolean().default(false),
  /** 原图宽度，单位为像素。 */
  width: z.number().positive(),
  /** 原图高度，单位为像素。 */
  height: z.number().positive(),
  /** 素材文件内容的 SHA-256 摘要。 */
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  /** 来源文件名或生成时的名称。 */
  sourceName: z.string().max(500),
  /** 素材版本创建时间。 */
  createdAt: z.string(),
  /** 素材的来源说明，默认空字符串。 */
  provenance: boundedText.default(''),
  /** 从画格截取素材时保存的来源信息。 */
  panelSample: panelSampleSchema.optional(),
  /** 抠图所用的原图和前景背景标记。 */
  matte: matteSchema.optional(),
  /** 可单独指定的细节参考，最多 32 个。 */
  referenceViews: z.array(referenceViewSchema).max(32).optional(),
})
export type Asset = z.infer<typeof assetSchema>
const focusSchema = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
export const proofSchema = z.object({
  /** 一次设定核对的记录标识。 */
  id: identifier,
  /** 参与核对的参考素材版本。 */
  referenceId: identifier,
  /** 核对时的参考图摘要。 */
  referenceHash: z.string().regex(/^[a-f0-9]{64}$/),
  /** 核对时的页面摘要，用于判断结果是否过期。 */
  pageHash: z.string().regex(/^[a-f0-9]{64}$/),
  /** 在页面中核对的中心位置，两个分量均为 0 到 1。 */
  pageFocus: focusSchema,
  /** 参考图中对应的归一化中心位置。 */
  referenceFocus: focusSchema,
  /** 页面比对范围的像素跨度。 */
  pageSpan: z.number().int().min(32).max(1024),
  /** 参考图比对范围的像素跨度。 */
  referenceSpan: z.number().int().min(32).max(1024),
  /** 需要核对的局部特征和画格。 */
  feature: z
    .object({
      /** 已指定核对要求的参考图细节。 */
      view: referenceViewSchema.required({ requirement: true }),
      /** 所属画格，null 表示未指定单格。 */
      panelId: identifier.nullable(),
      /** 核对时的镜头摘要。 */
      shotHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .optional(),
  /** 核对结论，可标记一致、待改或不可见。 */
  verdict: z.enum(['match', 'revise', 'hidden']),
  /** 此次判断的依据或修改要求。 */
  note: z.string().trim().min(1).max(1000),
})
export type DesignProof = z.infer<typeof proofSchema>
const anchorSchema = z.object({
  /** 建立关联时原文在剧本中的起始偏移，从 0 开始。 */
  at: z.number().int().min(0).max(10000),
  /** 被关联的剧本文字。 */
  text: z.string().min(1).max(10000),
  /** 锚点前的上下文，最多 32 个 UTF-16 码元。 */
  before: z.string().max(32),
  /** 锚点后的上下文，最多 32 个 UTF-16 码元。 */
  after: z.string().max(32),
  /** 建立关联时这段文字在剧本中是否只出现一次。 */
  unique: z.boolean(),
})
export type StoryAnchor = z.infer<typeof anchorSchema>
export const storyLinkSchema = z.object({
  /** 剧本和画面之间的关联标识。 */
  id: z.string().uuid(),
  /** 原句及重新定位所需的上下文。 */
  anchor: anchorSchema,
  /** 原剧本记录的说话人。 */
  scriptSpeaker: z.string().max(100).optional(),
  /** 对应该句的目标图层标识。 */
  targetId: z.string().uuid(),
  /** 原文照录、改写或画面表现。 */
  mode: z.enum(['literal', 'adapt', 'visual']),
  /** 建立关联时的目标内容，用于发现后续变化。 */
  snapshot: z.string().max(250000),
  /** 改写或转为画面表达的说明。 */
  note: z.string().max(500),
})
export type StoryLink = z.infer<typeof storyLinkSchema>
export const scriptCorrection = z.discriminatedUnion('mode', [
  z.object({
    /** 要修正的剧本关联标识。 */
    id: identifier,
    /** 本次采用的照录、改写或解除关联操作。 */
    mode: z.enum(['literal', 'adapt']),
    /** 新原句在剧本中的起始偏移，从 0 开始。 */
    from: z.number().int().min(0).max(10000),
  }),
  z.object({
    /** 要修正的剧本关联标识。 */
    id: identifier,
    /** 本次采用的照录、改写或解除关联操作。 */
    mode: z.literal('unlink'),
  }),
])
export type ScriptCorrection = z.infer<typeof scriptCorrection>
export const pageFields = z.object({
  /** 是否作为分镜稿使用。 */
  storyboard: z.boolean().optional(),
  /** 封面标记或从本页开始的章节信息。 */
  chapter: z
    .union([
      z.literal('cover'),
      z.object({
        /** 章节起始页使用的标题。 */
        title: z.string().trim().min(1).max(60),
      }),
    ])
    .nullish(),
  /** 是否为跨页画面。 */
  spread: z.boolean().optional(),
  /** 同一页的正稿和备选版本共享的标识。 */
  variantGroupId: identifier.optional(),
  /** 当前版本是否选为正稿。 */
  adopted: z.boolean().optional(),
  /** 页面上的修稿批注，最多 200 条。 */
  annotations: z.array(pageAnnotationSchema).max(200).optional(),
  /** 作者已确认的底稿及其版本信息。 */
  approvedDraft: approvedDraftSchema.optional(),
  /** 画页版本标识，同页不同备选各有一个标识。 */
  id: identifier,
  /** 画页显示名称。 */
  name: z.string().min(1).max(200),
  /** 纸页宽度，单位为像素。 */
  width: z.number().int().min(256).max(12000),
  /** 纸页高度，单位为像素。 */
  height: z.number().int().min(256).max(6000),
  /** 纸页的印刷分辨率，单位为每英寸点数。 */
  dpi: z.number().int().min(72).max(1200),
  /** 纸页面内边距，单位为像素。 */
  margin: z.number().min(0).max(300),
  /** 印刷出图使用的渲染版本标记。 */
  printRenderer: z.literal('software-v1').optional(),
  /** 这一页的剧本文字。 */
  story: boundedText.optional(),
  /** 剧本原句和画面图层之间的关联。 */
  storyLinks: z.array(storyLinkSchema).max(2000).optional(),
  /** 对照角色或物品设定的核对记录。 */
  proofs: z.array(proofSchema).max(5000).optional(),
  /** 画页所含的图层及叠放次序，最多 500 层。 */
  layers: z.array(layerSchema).max(500),
})
export const pageSchema = pageFields.refine((page) => !!page.spread || page.width <= 6000, {
  path: ['width'],
  message: '单页宽度最多为 6000 px',
})
export type Page = z.infer<typeof pageSchema>
const gridCell = z.number().int().min(1).max(5)
const subjectSchema = z.object({
  /** 与此人物对应的角色设定标识。 */
  designId: identifier.optional(),
  /** 本镜中的动作和表演要求。 */
  action: z.string().trim().max(1500).optional(),
  /** 仅作用于此角色的提示词。 */
  prompt: z.string().trim().min(1).max(3000),
  /** 此角色的反向提示词，默认空字符串。 */
  negative: z.string().max(2000).default(''),
  /** 人物在五乘五网格中的位置，索引从 1 开始。 */
  position: z.tuple([gridCell, gridCell]).optional(),
  /** 角色在画幅中的归一化中心，依次为横向和纵向。 */
  center: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
})
export type GenerationSubject = z.infer<typeof subjectSchema>
export const generationInputSchema = z
  .object({
    /** 整页底稿任务的用途标记。 */
    purpose: z.literal('page-draft').optional(),
    /** 此记录对应的生图服务。 */
    provider: z.enum(['novelprompt', 'comfy-qwen', 'nai-precise']).optional(),
    /** 角色参考强度，范围为 0.01 到 1。 */
    characterStrength: z.number().min(0.01).max(1).optional(),
    /** 从参考素材截取的细节，最多两处。 */
    referenceCrops: z
      .array(
        referenceViewSchema.extend({
          /** 裁出该细节的原素材版本。 */
          assetId: identifier,
        }),
      )
      .max(2)
      .optional(),
    /** 各个角色的描述和位置，最多六人。 */
    subjects: z.array(subjectSchema).max(6).optional(),
    /** 沿用人物设定的来源镜头。 */
    castSource: z
      .object({
        /** 角色配置来源画页的标识。 */
        pageId: identifier,
        /** 来源画页中的图层标识。 */
        layerId: identifier,
        /** 沿用配置的生成记录标识。 */
        generationId: identifier,
        /** 界面中显示的来源说明。 */
        label: z.string().min(1).max(200),
      })
      .optional(),
    /** 画风参考强度，范围为 0.01 到 1。 */
    styleStrength: z.number().min(0.01).max(1).optional(),
    /** 参考图分辨率，像素数为 32 的倍数。 */
    referenceResolution: z.number().int().min(256).max(1024).multipleOf(32).optional(),
    /** 附加的画风提示词。 */
    artistPrompt: z.string().max(2000).optional(),
    /** 整幅画面的正向提示词。 */
    prompt: z.string().max(10000),
    /** 整幅画面的反向提示词，默认空字符串。 */
    negative: z.string().max(10000).default(''),
    /** 输出宽度，单位为像素，默认 832。 */
    width: z.number().int().min(64).max(2048).multipleOf(64).default(832),
    /** 输出高度，单位为像素，默认 1216。 */
    height: z.number().int().min(64).max(2048).multipleOf(64).default(1216),
    /** 生成模型版本，默认 v5。 */
    version: z.enum(['v5', 'v4.5']).default('v5'),
    /** 扩散采样器名称。 */
    sampler: z.enum(samplers).optional(),
    /** 采样时采用的噪声调度方式。 */
    noiseSchedule: z.enum(schedules).optional(),
    /** 提示词引导的重缩放系数，范围为 0 到 1。 */
    cfgRescale: z.number().min(0).max(1).optional(),
    /** 是否附加质量标签。 */
    qualityTags: z.boolean().optional(),
    /** 反向提示词预设。 */
    ucPreset: z.enum(['none', 'light', 'heavy', 'human']).optional(),
    /** 采样步数，默认 23。 */
    steps: z.number().int().min(1).max(50).default(23),
    /** 提示词引导强度，默认 5。 */
    scale: z.number().min(0).max(10).default(5),
    /** 随机种子，范围为无符号 32 位整数。 */
    seed: z.number().int().min(0).max(4294967295).optional(),
    /** 引用的素材版本标识，默认空列表。 */
    referenceIds: z.array(identifier).max(30).default([]),
    /** 是否已确认仅用文字生成，默认否。 */
    acknowledgeTextOnly: z.boolean().default(false),
    /** 预定接收结果的图层标识。 */
    targetLayerId: identifier.optional(),
    /** 图生图或局部重绘的来源素材版本。 */
    sourceAssetId: identifier.optional(),
    /** 原图上参与局部处理的蒙版。 */
    mask: maskSchema.optional(),
    /** 此次处理的已命名选区标识。 */
    regionId: identifier.optional(),
    /** 直接指定的像素矩形选区。 */
    rectangles: z
      .array(
        z.object({
          /** 矩形左上角横坐标，单位为像素。 */
          x: z.number().int().nonnegative(),
          /** 矩形左上角纵坐标，单位为像素。 */
          y: z.number().int().nonnegative(),
          /** 选区宽度，单位为像素。 */
          width: z.number().int().positive(),
          /** 选区高度，单位为像素。 */
          height: z.number().int().positive(),
        }),
      )
      .max(20)
      .default([]),
    /** 图生图的重绘强度，默认 0.6。 */
    strength: z.number().min(0.01).max(1).default(0.6),
    /** 引导图灰度值，范围为 0 到 255。 */
    guideGray: z.number().int().min(0).max(255).optional(),
    /** 作为构图参考的素材版本。 */
    compositionAssetId: identifier.optional(),
    /** 构图引导的噪声比例，范围为 0 到 1。 */
    compositionNoise: z.number().min(0).max(1).optional(),
  })
  .refine(
    (v) =>
      v.prompt.length > 0 ||
      (v.provider === 'nai-precise' && v.purpose === 'page-draft' && !!v.subjects?.length),
    { message: '请填写总提示词或出场角色', path: ['prompt'] },
  )
export type GenerationInput = z.infer<typeof generationInputSchema>
const generationSchema = z.object({
  /** 生成任务的唯一标识。 */
  id: identifier,
  /** 提交时保存的输入快照。 */
  input: generationInputSchema,
  /** 生成状态，unknown 表示未能确认服务端结果。 */
  status: z.enum(['running', 'succeeded', 'unknown', 'failed']),
  /** 任务创建时间。 */
  createdAt: z.string(),
  /** 提交生成时的工程版本号。 */
  sourceRevision: z.number().int(),
  /** 导入工程后的结果素材版本。 */
  resultAssetId: identifier.optional(),
  /** 服务返回的停止原因。 */
  stopReason: z.string().optional(),
  /** 服务侧返回的图像名称。 */
  providerImageName: z.string().optional(),
  /** 记录的生成结果路径。 */
  resultPath: z.string().optional(),
  /** 向用户说明任务结果的文字。 */
  message: z.string(),
  /** 供核对生成记录使用的回执。 */
  receipt: z.string(),
})
export const bindingSchema = z.object({
  /** 装订阅读方向，rtl 从右向左，ltr 从左向右。 */
  direction: z.enum(['rtl', 'ltr']),
  /** 是否将第一页单独成页。 */
  firstPageSingle: z.boolean(),
})
const legacyBindingSchema = z
  .object({
    /** 历史工程中保留的装订阅读方向。 */
    direction: bindingSchema.shape.direction,
    /** 历史工程中的首页单页标记，对应 firstPageSingle。 */
    firstSingle: z.boolean(),
  })
  .transform(({ direction, firstSingle: isFirstSingle }) => ({
    direction,
    firstPageSingle: isFirstSingle,
  }))
export const projectFontSchema = z
  .object({
    /** 工程内引用此字体的标识。 */
    id: identifier,
    /** 在字体列表中显示的名称。 */
    name: z.string().min(1).max(200),
    /** 归档字体的文件格式。 */
    format: z.enum(['ttf', 'otf', 'woff2']),
    /** 工程包内以字体标识命名的相对路径。 */
    path: z.string(),
    /** 用于校验字体文件的 SHA-256 摘要。 */
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .refine((f) => f.path === `fonts/${f.id}.${f.format}`, '字体归档路径无效')
export type ProjectFont = z.infer<typeof projectFontSchema>
// 为每个画布位置预留版本或源图容量，删除画布后仍须容纳保留画稿。
export const maxPageVersions = maxProjectBoards * maxBoardItems
export const maxProjectAssets = maxProjectBoards * maxBoardItems
export const maxBookPages = 100
export const projectSchema = z.object({
  /** 工程中可复用的三维布景模型。 */
  stageModels: z.array(stageModelSchema).optional(),
  /** 默认画布的数据。 */
  board: boardSchema.optional(),
  /** 额外的命名画布，数量上限不含默认画布。 */
  boards: z
    .array(namedBoardSchema)
    .max(maxProjectBoards - 1)
    .optional(),
  /** 工程文件格式版本，当前为 1。 */
  schema: z.literal(1),
  /** 作品标识，重新打开同一作品时保持不变。 */
  id: identifier,
  /** 工程显示名称。 */
  name: z.string().min(1).max(200),
  /** 工程修订号，提交变更时用于检测版本冲突。 */
  revision: z.number().int().nonnegative(),
  /** 当前编辑的画页版本标识。 */
  activePageId: identifier,
  /** 当前选中的图层标识，null 表示未选中。 */
  selectedId: identifier.nullable(),
  /** 画页及备选版本，至少保留一页。 */
  pages: z.array(pageSchema).min(1).max(maxPageVersions),
  /** 阅读方向和首页装订设置，兼容旧字段名。 */
  binding: z.union([bindingSchema, legacyBindingSchema]).optional(),
  /** 随工程归档的字体，最多 64 个。 */
  fonts: z.array(projectFontSchema).max(64).optional(),
  /** 工程内的素材版本及其来源信息。 */
  assets: z.array(assetSchema).max(maxProjectAssets),
  /** 生成记录，默认空列表，最多 500 条。 */
  generations: z.array(generationSchema).max(500).default([]),
  /** 工程最近一次修改的时间。 */
  updatedAt: z.string(),
})
export type Project = z.infer<typeof projectSchema>
