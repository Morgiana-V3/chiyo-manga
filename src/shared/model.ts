import { stageModelSchema } from './stage-model'
import {
  boardSchema,
  namedBoardSchema,
  maxBoardItems,
  maxProjectBoards,
  boardNameSchema,
  boardPlacementSchema,
  boardItemSchema,
  boardItemPatchSchema,
  boardGroupSchema,
  groupBoundsSchema,
  validateBoard,
} from './board'
export * from './board'
import { pageAnnotationSchema, type AiSettingsPublic, type AiSettings } from './annotations'
export type {
  PageAnnotation,
  AnnotationReference,
  AnnotationRegion,
  AiSettingsPublic,
  AiSettings,
} from './annotations'
import { samplers, schedules } from './nai-controls'
import { z } from 'zod'
import { approvedDraftSchema, draftFrameSchema, panelEditSchema } from './draft-schema'
import { savedPanelTemplateSchema, templateIds } from './panel-templates'
import { motionSchema } from './motion-lines'
import type { PressBook, PrintSettings } from './print-edition'
import { continuitySchema } from './continuity'
import { soundCurveSchema, validSoundText } from './sound-lettering'
import { screenPhotoSchema } from './screen-photo'
import { surfaceTextSchema } from './surface-text'
import { matteSchema, type Matte } from './foreground'
import { regionSchema, maskSchema, validRegion, validToneArea } from './regions'
import { inkBalloonIds } from './ink-balloons'
import { standingFigureSchema, type StandingInk } from './standing-figure'
import { validPanel } from './panel-geometry'

export const assetKinds = ['character', 'outfit', 'prop', 'scene', 'style', 'artwork'] as const
export const assetLabels: Record<(typeof assetKinds)[number], string> = {
  character: '人物',
  outfit: '服装',
  prop: '道具',
  scene: '场景',
  style: '画风',
  artwork: '画稿',
}
const identifier = z.string().uuid()
const color = z.string().regex(/^(#[0-9a-fA-F]{6}|none)$/)
const boundedText = z.string().max(10000)
const pixelOffset = z.number().int().min(-100000).max(100000)
const channelShift = z.number().int().min(-255).max(255)
const sampleSchema = z.object({
  matchTone: z.boolean().optional(),
  dx: pixelOffset,
  dy: pixelOffset,
  tone: z.tuple([channelShift, channelShift, channelShift]),
})
const point = z.tuple([z.number().min(-4).max(5), z.number().min(-4).max(5)])
export const layerSchema = z.object({
  draftFrame: draftFrameSchema.optional(),
  storyboardShot: z
    .strictObject({ cameraId: identifier, subjectsOnly: z.boolean().optional() })
    .nullish(),
  storyboardTechniques: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        step: z.number().int().min(1).max(6),
        title: z.string().min(1).max(200),
      }),
    )
    .max(64)
    .optional(),
  editBrief: z
    .object({ instruction: z.string().max(2500), referenceIds: z.array(identifier).max(15) })
    .optional(),
  id: identifier,
  kind: z.enum(['panel', 'image', 'text', 'balloon', 'stroke', 'effect', 'group']),
  name: z.string().min(1).max(200),
  continuityReview: continuitySchema.nullish(),
  x: z.number().min(-10000).max(12000),
  y: z.number().min(-10000).max(10000),
  width: z.number().min(8).max(12000),
  height: z.number().min(8).max(10000),
  rotation: z.number().min(-360).max(360).default(0),
  visible: z.boolean().default(true),
  draft: z.boolean().optional(),
  locked: z.boolean().default(false),
  opacity: z.number().min(0).max(1).default(1),
  fill: color.default('#ffffff'),
  stroke: color.default('#171717'),
  strokeWidth: z.number().min(0).max(40).default(3),
  text: boundedText.default(''),
  soundCurve: soundCurveSchema.nullish(),
  fontSize: z.number().min(8).max(300).default(28),
  vertical: z.boolean().default(false),
  tail: z.number().min(-200).max(200).default(35),
  shape: z.enum(['rectangle', 'ellipse', 'slant', 'polygon']).default('rectangle'),
  screenPhoto: screenPhotoSchema.nullish(),
  surfaceText: surfaceTextSchema.nullish(),
  followArtVersion: z.boolean().optional(),
  sceneCamera: z
    .object({
      assetId: identifier,
      focus: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
      zoom: z.number().min(1).max(12),
    })
    .nullish(),
  vertices: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(32)
    .optional(),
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
  balloonInk: z.enum(inkBalloonIds).nullable().optional(),
  outline: z.array(point).length(8).optional(),
  tails: z
    .array(
      z.object({
        tip: point,
        bend: point,
        anchor: z
          .object({
            layerId: identifier,
            assetId: identifier,
            point: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
          })
          .optional(),
        width: z.number().min(0.02).max(0.6),
      }),
    )
    .max(4)
    .optional(),
  lobes: z
    .array(
      z.object({
        x: z.number().min(-2).max(2),
        y: z.number().min(-2).max(2),
        contour: z.array(point).min(3).max(192).optional(),
        beforeBody: z.boolean().optional(),
        width: z.number().min(0.2).max(2),
        height: z.number().min(0.2).max(2),
        text: boundedText,
      }),
    )
    .max(3)
    .optional(),
  textPadding: z.number().min(0).max(100).optional(),
  autoFit: z.boolean().optional(),
  effect: z.enum(['tone', 'speed', 'focus', 'action']).default('tone'),
  breakout: z.boolean().optional(),
  breakoutMask: z
    .object({
      polygons: z
        .array(
          z
            .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
            .min(3)
            .max(128),
        )
        .min(1)
        .max(16),
      abovePanelIds: z.array(identifier).max(16).optional(),
      edges: z.array(z.number().int().min(0).max(31)).max(32).optional(),
      matteAssetId: identifier.optional(),
    })
    .nullish(),
  panelStatus: z
    .object({
      layout: z.boolean().optional(),
      art: z.boolean().optional(),
      lettering: z.boolean().optional(),
      pending: z
        .array(z.enum(['layout', 'art', 'lettering']))
        .max(3)
        .optional(),
    })
    .optional(),
  fontFamily: z.string().trim().min(1).max(200).optional(),
  fontWeight: z.union([z.literal(400), z.literal(500), z.literal(700), z.literal(900)]).optional(),
  letterSpacing: z.number().min(-4).max(40).optional(),
  lineHeight: z.number().min(1).max(2.4).optional(),
  tateChuYoko: z.boolean().optional(),
  verticalLanguage: z.enum(['basic', 'zh', 'ja']).optional(),
  verticalRuby: z.boolean().optional(),
  compactPunctuation: z.boolean().optional(),
  balanceDialogue: z.boolean().optional(),
  dialogueAlign: z.enum(['top', 'center', 'columns']).optional(),
  angle: z.number().min(-180).max(180).optional(),
  density: z.number().int().min(2).max(240).optional(),
  variance: z.number().min(0).max(1).optional(),
  taper: z.number().min(0).max(1).optional(),
  centerX: z.number().min(0).max(1).optional(),
  centerY: z.number().min(0).max(1).optional(),
  innerRadius: z.number().min(0).max(0.49).optional(),
  pattern: z.enum(['dots', 'lines', 'sand']).optional(),
  gradient: z.boolean().optional(),
  gradientAngle: z.number().min(-180).max(180).optional(),
  gradientStart: z.number().min(0).max(1).optional(),
  gradientEnd: z.number().min(0).max(1).optional(),
  toneSpacing: z.number().min(2).max(80).optional(),
  toneRadius: z.number().min(0.25).max(32).optional(),
  toneAngle: z.number().min(-180).max(180).optional(),
  toneDensity: z.number().min(0).max(0.78).nullish(),
  toneMask: z
    .object({
      points: z
        .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
        .min(3)
        .max(512),
      inverted: z.boolean(),
    })
    .nullish(),
  focusCenter: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  focusRadius: z.number().min(0).max(0.49).optional(),
  bleedRestore: z
    .object({ top: z.number(), bottom: z.number(), left: z.number(), right: z.number() })
    .partial()
    .optional(),
  motion: motionSchema.optional(),
  assetId: identifier.optional(),
  regions: z.array(regionSchema).max(32).optional(),
  sourceCrop: z
    .tuple([
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
      z.number().min(0).max(1),
    ])
    .refine(([left, top, right, bottom]) => left < right && top < bottom)
    .optional(),
  imageMask: maskSchema.optional(),
  patchSourceId: identifier.optional(),
  sample: sampleSchema.optional(),
  standing: standingFigureSchema.nullish(),
  inkDensity: z.number().min(0).max(1).optional(),
  grayscale: z.boolean().optional(),
  inkBlackPoint: z.number().int().min(0).max(220).optional(),
  detailTone: z
    .object({
      points: maskSchema.shape.points.max(64),
      amount: z.number().int().min(-100).max(100),
    })
    .nullish(),
  imageVersions: z.array(identifier).max(50).optional(),
  referenceIds: z.array(identifier).max(30).default([]),
  parentId: identifier.nullable().optional(),
  folderId: identifier.nullable().optional(),
  points: z
    .array(z.tuple([z.number(), z.number()]))
    .max(5000)
    .default([]),
  inkPressure: z.array(z.number().min(0).max(1)).min(1).max(5000).nullish(),
  speaker: z.string().max(100).optional(),
  speakerDesignId: identifier.nullish(),
  readingOrder: z.number().int().min(1).max(500).nullable().optional(),
  prompt: boundedText.default(''),
  notes: boundedText.default(''),
})
export type Layer = z.infer<typeof layerSchema>
const pixelRectSchema = z.object({
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})
export const sampleViewSchema = z.enum(['sample-art', 'sample-final'])
export const sampleRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(assetKinds),
  rect: pixelRectSchema,
  previewHash: z.string().regex(/^[a-f0-9]{64}$/),
})
export type SampleRequest = z.infer<typeof sampleRequestSchema>
export type SampleView = z.infer<typeof sampleViewSchema>
const panelSampleSchema = z.object({
  pageId: identifier,
  panelId: identifier,
  pageName: z.string(),
  panelName: z.string(),
  sourceWidth: z.number().int().positive(),
  sourceHeight: z.number().int().positive(),
  rect: pixelRectSchema,
  view: sampleViewSchema,
  pixelHash: z.string().regex(/^[a-f0-9]{64}$/),
})
const referenceViewSchema = pixelRectSchema.extend({
  requirement: z.string().trim().min(1).max(240).optional(),
  id: identifier,
  name: z.string().trim().min(1).max(100),
})
export type ReferenceView = z.infer<typeof referenceViewSchema>
export type PixelRect = z.infer<typeof pixelRectSchema>
export function fitsImage(rect: PixelRect, image: { width: number; height: number }) {
  return rect.left + rect.width <= image.width && rect.top + rect.height <= image.height
}
export const assetSchema = z.object({
  originBoardId: z.string().max(64).optional(),
  annotationResult: z
    .object({
      pageId: identifier,
      annotationId: identifier,
      sourceSnapshotAssetId: identifier.optional(),
    })
    .optional(),
  draftRejected: z.boolean().optional(),
  libraryRole: z.enum(['reference', 'work']).optional(),
  panelEdit: panelEditSchema.optional(),
  id: identifier,
  name: z.string().min(1).max(200),
  kind: z.enum(assetKinds),
  notes: boundedText.default(''),
  version: z.number().int().positive().default(1),
  familyId: identifier,
  adopted: z.boolean().default(false),
  width: z.number().positive(),
  height: z.number().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sourceName: z.string().max(500),
  createdAt: z.string(),
  provenance: boundedText.default(''),
  panelSample: panelSampleSchema.optional(),
  matte: matteSchema.optional(),
  referenceViews: z.array(referenceViewSchema).max(32).optional(),
})
export type Asset = z.infer<typeof assetSchema>
const focusSchema = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
const proofSchema = z.object({
  id: identifier,
  referenceId: identifier,
  referenceHash: z.string().regex(/^[a-f0-9]{64}$/),
  pageHash: z.string().regex(/^[a-f0-9]{64}$/),
  pageFocus: focusSchema,
  referenceFocus: focusSchema,
  pageSpan: z.number().int().min(32).max(1024),
  referenceSpan: z.number().int().min(32).max(1024),
  feature: z
    .object({
      view: referenceViewSchema.required({ requirement: true }),
      panelId: identifier.nullable(),
      shotHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .optional(),
  verdict: z.enum(['match', 'revise', 'hidden']),
  note: z.string().trim().min(1).max(1000),
})
export type DesignProof = z.infer<typeof proofSchema>
const anchorSchema = z.object({
  at: z.number().int().min(0).max(10000),
  text: z.string().min(1).max(10000),
  before: z.string().max(32),
  after: z.string().max(32),
  unique: z.boolean(),
})
export type StoryAnchor = z.infer<typeof anchorSchema>
const storyLinkSchema = z.object({
  id: z.string().uuid(),
  anchor: anchorSchema,
  scriptSpeaker: z.string().max(100).optional(),
  targetId: z.string().uuid(),
  mode: z.enum(['literal', 'adapt', 'visual']),
  snapshot: z.string().max(250000),
  note: z.string().max(500),
})
export type StoryLink = z.infer<typeof storyLinkSchema>
const scriptCorrection = z.discriminatedUnion('mode', [
  z.object({
    id: identifier,
    mode: z.enum(['literal', 'adapt']),
    from: z.number().int().min(0).max(10000),
  }),
  z.object({ id: identifier, mode: z.literal('unlink') }),
])
export type ScriptCorrection = z.infer<typeof scriptCorrection>
const pageFields = z.object({
  storyboard: z.boolean().optional(),
  chapter: z
    .union([z.literal('cover'), z.object({ title: z.string().trim().min(1).max(60) })])
    .nullish(),
  spread: z.boolean().optional(),
  variantGroupId: identifier.optional(),
  adopted: z.boolean().optional(),
  annotations: z.array(pageAnnotationSchema).max(200).optional(),
  approvedDraft: approvedDraftSchema.optional(),
  id: identifier,
  name: z.string().min(1).max(200),
  width: z.number().int().min(256).max(12000),
  height: z.number().int().min(256).max(6000),
  dpi: z.number().int().min(72).max(1200),
  margin: z.number().min(0).max(300),
  printRenderer: z.literal('software-v1').optional(),
  story: boundedText.optional(),
  storyLinks: z.array(storyLinkSchema).max(2000).optional(),
  proofs: z.array(proofSchema).max(5000).optional(),
  layers: z.array(layerSchema).max(500),
})
export const pageSchema = pageFields.refine((page) => !!page.spread || page.width <= 6000, {
  path: ['width'],
  message: '单页宽度最多为 6000 px',
})
export type Page = z.infer<typeof pageSchema>
export function isAdoptedPage(page: Page): boolean {
  return page.adopted !== false
}

export function adoptedPages(project: Project): Page[] {
  return project.pages.filter(isAdoptedPage)
}

export function pageVariants(project: Project, page: Page): Page[] {
  return page.variantGroupId
    ? project.pages.filter((p) => p.variantGroupId === page.variantGroupId)
    : [page]
}

export function publicationPages(project: Project) {
  let next = 1
  return adoptedPages(project).map((page) => {
    const start = next
    next += page.spread ? 2 : 1
    return { page, start, end: next - 1 }
  })
}

export function manuscriptPageRows(project: Project) {
  const groups = publicationPages(project).flatMap(({ page, start, end }) => [
    { page, number: start, end },
    ...pageVariants(project, page)
      .filter((p) => p.id !== page.id)
      .map((page) => ({ page, number: start, end })),
  ])
  return [
    ...groups,
    ...project.pages
      .filter((p) => !p.variantGroupId && !isAdoptedPage(p))
      .map((page) => ({ page, number: 0, end: 0 })),
  ]
}

export function isBlankPage(page: Page): boolean {
  return (
    !page.annotations?.length &&
    !page.layers.length &&
    !page.story &&
    !page.storyLinks?.length &&
    !page.proofs?.length &&
    !page.approvedDraft
  )
}
const gridCell = z.number().int().min(1).max(5)
const subjectSchema = z.object({
  designId: identifier.optional(),
  action: z.string().trim().max(1500).optional(),
  prompt: z.string().trim().min(1).max(3000),
  negative: z.string().max(2000).default(''),
  position: z.tuple([gridCell, gridCell]).optional(),
  center: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
})
export type GenerationSubject = z.infer<typeof subjectSchema>
export const generationInputSchema = z
  .object({
    purpose: z.literal('page-draft').optional(),
    provider: z.enum(['novelprompt', 'comfy-qwen', 'nai-precise']).optional(),
    characterStrength: z.number().min(0.01).max(1).optional(),
    referenceCrops: z
      .array(referenceViewSchema.extend({ assetId: identifier }))
      .max(2)
      .optional(),
    subjects: z.array(subjectSchema).max(6).optional(),
    castSource: z
      .object({
        pageId: identifier,
        layerId: identifier,
        generationId: identifier,
        label: z.string().min(1).max(200),
      })
      .optional(),
    styleStrength: z.number().min(0.01).max(1).optional(),
    referenceResolution: z.number().int().min(256).max(1024).multipleOf(32).optional(),
    artistPrompt: z.string().max(2000).optional(),
    prompt: z.string().max(10000),
    negative: z.string().max(10000).default(''),
    width: z.number().int().min(64).max(2048).multipleOf(64).default(832),
    height: z.number().int().min(64).max(2048).multipleOf(64).default(1216),
    version: z.enum(['v5', 'v4.5']).default('v5'),
    sampler: z.enum(samplers).optional(),
    noiseSchedule: z.enum(schedules).optional(),
    cfgRescale: z.number().min(0).max(1).optional(),
    qualityTags: z.boolean().optional(),
    ucPreset: z.enum(['none', 'light', 'heavy', 'human']).optional(),
    steps: z.number().int().min(1).max(50).default(23),
    scale: z.number().min(0).max(10).default(5),
    seed: z.number().int().min(0).max(4294967295).optional(),
    referenceIds: z.array(identifier).max(30).default([]),
    acknowledgeTextOnly: z.boolean().default(false),
    targetLayerId: identifier.optional(),
    sourceAssetId: identifier.optional(),
    mask: maskSchema.optional(),
    regionId: identifier.optional(),
    rectangles: z
      .array(
        z.object({
          x: z.number().int().nonnegative(),
          y: z.number().int().nonnegative(),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
        }),
      )
      .max(20)
      .default([]),
    strength: z.number().min(0.01).max(1).default(0.6),
    guideGray: z.number().int().min(0).max(255).optional(),
    compositionAssetId: identifier.optional(),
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
  id: identifier,
  input: generationInputSchema,
  status: z.enum(['running', 'succeeded', 'unknown', 'failed']),
  createdAt: z.string(),
  sourceRevision: z.number().int(),
  resultAssetId: identifier.optional(),
  stopReason: z.string().optional(),
  providerImageName: z.string().optional(),
  resultPath: z.string().optional(),
  message: z.string(),
  receipt: z.string(),
})
const bindingSchema = z.object({ direction: z.enum(['rtl', 'ltr']), firstPageSingle: z.boolean() })
const legacyBindingSchema = z
  .object({ direction: bindingSchema.shape.direction, firstSingle: z.boolean() })
  .transform(({ direction, firstSingle }) => ({ direction, firstPageSingle: firstSingle }))
export const projectFontSchema = z
  .object({
    id: identifier,
    name: z.string().min(1).max(200),
    format: z.enum(['ttf', 'otf', 'woff2']),
    path: z.string(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .refine((f) => f.path === `fonts/${f.id}.${f.format}`, '字体归档路径无效')
export type ProjectFont = z.infer<typeof projectFontSchema>
// Leave space for a version or a source image at every possible board position.
// Removing a board must not reduce capacity or invalidate retained artwork.
export const maxPageVersions = maxProjectBoards * maxBoardItems
export const maxProjectAssets = maxProjectBoards * maxBoardItems
export const maxBookPages = 100
export const projectSchema = z.object({
  stageModels: z.array(stageModelSchema).optional(),
  board: boardSchema.optional(),
  boards: z
    .array(namedBoardSchema)
    .max(maxProjectBoards - 1)
    .optional(),
  schema: z.literal(1),
  id: identifier,
  name: z.string().min(1).max(200),
  revision: z.number().int().nonnegative(),
  activePageId: identifier,
  selectedId: identifier.nullable(),
  pages: z.array(pageSchema).min(1).max(maxPageVersions),
  binding: z.union([bindingSchema, legacyBindingSchema]).optional(),
  fonts: z.array(projectFontSchema).max(64).optional(),
  assets: z.array(assetSchema).max(maxProjectAssets),
  generations: z.array(generationSchema).max(500).default([]),
  updatedAt: z.string(),
})
export type Project = z.infer<typeof projectSchema>
// Creation defaults must never become writes in a partial update.
function patchObject<T extends z.ZodRawShape>(shape: T) {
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
const pageAnchor = z.object({ id: identifier, side: z.enum(['before', 'after']) })
const insertAnchor = pageAnchor.extend({ side: z.enum(['before', 'after', 'use-blank']) })
const letteringFields = z.object({
  parts: z.array(boundedText).min(1).max(4),
  speaker: z.string().max(100),
  design: identifier.nullish(),
  order: z.number().int().min(1).max(500).nullable(),
})
const letteringEdit = z.object({
  type: z.literal('lettering.edit'),
  pageId: identifier,
  id: identifier,
  before: letteringFields,
  after: letteringFields,
})
const scriptEdit = z.object({
  type: z.literal('story.edit'),
  pageId: identifier,
  name: z.string().max(200),
  before: boundedText,
  after: boundedText,
})
export type ScriptEdit = z.infer<typeof scriptEdit>
// The local recovery copy may contain a temporarily invalid reading number.
// The command schema still checks it before applying any edit.
export const textDraftSchema = z.object({
  projectId: identifier,
  scripts: z.array(scriptEdit).max(100),
  lettering: z
    .array(
      letteringEdit.extend({
        after: letteringFields.extend({ order: z.number().nullable() }),
      }),
    )
    .max(50000),
})
export type TextDrafts = z.infer<typeof textDraftSchema>
const storyLinkSet = z.object({
  type: z.literal('story.link.set'),
  pageId: identifier,
  link: storyLinkSchema,
})
const boardItemActions = [
  z.object({
    type: z.literal('board.item.add'),
    boardId: identifier.optional(),
    item: boardItemSchema,
  }),
  z.object({
    type: z.literal('board.item.update'),
    boardId: identifier.optional(),
    id: identifier,
    patch: boardItemPatchSchema,
  }),
  z.object({
    type: z.literal('board.item.remove'),
    boardId: identifier.optional(),
    id: identifier,
  }),
] as const
const compositionLayerActions = [
  z.object({
    type: z.literal('panel.split'),
    pageId: identifier.optional(),
    id: identifier,
    newPanelId: identifier,
    from: z.tuple([z.number().min(-20000).max(20000), z.number().min(-20000).max(20000)]),
    to: z.tuple([z.number().min(-20000).max(20000), z.number().min(-20000).max(20000)]),
    gap: z.number().min(0).max(100),
    childIds: z.record(identifier, identifier),
    keepLettering: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('panel.apply-template'),
    pageId: identifier,
    templateId: z.union([z.enum(templateIds), savedPanelTemplateSchema]),
    mode: z.enum(['overlay', 'remap']).optional(),
    gutterH: z.number().min(0).max(100).optional(),
    gutterV: z.number().min(0).max(100).optional(),
    newPanelIds: z.array(identifier).max(50).optional(),
    gap: z.number().min(0).max(100).optional(),
  }),
  z.object({
    type: z.literal('balloon.merge'),
    pageId: identifier,
    id: identifier,
    otherId: identifier,
  }),

  z.object({
    type: z.literal('layer.add'),
    pageId: identifier.optional(),
    layer: layerSchema,
    placeInPanel: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('layer.update'),
    pageId: identifier.optional(),
    id: identifier,
    patch: patchObject(layerSchema.omit({ id: true, kind: true, folderId: true }).shape),
  }),
  z.object({ type: z.literal('layer.remove'), pageId: identifier.optional(), id: identifier }),
] as const
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('board.scene.add'), model: stageModelSchema }),
  z.object({ type: z.literal('board.scene.remove'), modelId: stageModelSchema.shape.id }),
  z.object({
    type: z.literal('board.group'),
    boardId: identifier.optional(),
    edit: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('create'), group: boardGroupSchema }),
      z.object({ kind: z.literal('remove'), id: identifier }),
      z.object({ kind: z.literal('rename'), id: identifier, title: boardNameSchema }),
      z.object({ kind: z.literal('resize'), id: identifier, bounds: groupBoundsSchema }),
      z.object({ kind: z.literal('move'), id: identifier, dx: z.number(), dy: z.number() }),
    ]),
  }),
  z.object({ type: z.literal('dialogue.sync-speaker-style'), pageId: identifier, id: identifier }),
  z.object({
    type: z.literal('board.place-spread'),
    boardId: identifier.optional(),
    pageIds: z.tuple([identifier, identifier]),
    newItemIds: z.tuple([identifier, identifier]),
  }),
  z.object({ type: z.literal('board.remove'), boardId: identifier }),
  z.object({
    type: z.literal('board.organize-pages'),
    pageIds: z.array(identifier).min(1).max(maxBookPages).optional(),
  }),
  z.object({ type: z.literal('board.add'), id: identifier, name: boardNameSchema }),
  z.object({
    type: z.literal('board.rename'),
    group: boardSchema.shape.group.nullable(),
    boardId: identifier.optional(),
    name: boardNameSchema,
  }),
  z.object({
    type: z.literal('board.annotation.add'),
    cardId: identifier,
    annotation: pageAnnotationSchema,
  }),
  z.object({
    type: z.literal('board.annotation.adopt'),
    cardId: identifier,
    annotationId: identifier,
    assetId: identifier,
    switchDisplay: z.boolean(),
  }),
  ...boardItemActions,
  z.object({
    type: z.literal('layer.insert-card'),
    boardId: identifier.optional(),
    pageId: identifier,
    pageItemId: identifier,
    sourceId: identifier,
    assetId: identifier,
    viewId: identifier.optional(),
    targetId: identifier.nullable(),
    placement: z.enum(['above', 'below', 'inside']),
  }),
  z.object({
    type: z.literal('panel.order'),
    pageId: identifier,
    ids: z.array(identifier).min(1).max(500),
    automatic: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('layer.translate'),
    pageId: identifier,
    id: identifier,
    dx: z.number().finite(),
    dy: z.number().finite(),
    frameOnly: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('layer.transform'),
    pageId: identifier,
    id: identifier,
    box: layerSchema.pick({ x: true, y: true, width: true, height: true, rotation: true }),
  }),
  z.object({
    type: z.literal('board.edit'),
    boardId: identifier.optional(),
    actions: z
      .array(z.discriminatedUnion('type', [...boardItemActions, ...compositionLayerActions]))
      .min(1)
      .max(120),
  }),
  z.object({
    type: z.literal('annotation.add'),
    pageId: identifier.optional(),
    annotation: pageAnnotationSchema,
  }),
  z.object({
    type: z.literal('annotation.update'),
    pageId: identifier.optional(),
    id: identifier,
    patch: patchObject(pageAnnotationSchema.omit({ id: true, index: true, createdAt: true }).shape),
  }),
  z.object({ type: z.literal('annotation.remove'), pageId: identifier.optional(), id: identifier }),
  z.object({
    type: z.literal('annotation.adopt'),
    pageId: identifier.optional(),
    annotationId: identifier,
    assetId: identifier,
    newLayerId: identifier.optional(),
  }),
  z.object({
    type: z.literal('region.set'),
    pageId: identifier.optional(),
    id: identifier,
    region: regionSchema,
  }),
  z.object({
    type: z.literal('region.remove'),
    pageId: identifier.optional(),
    id: identifier,
    regionId: identifier,
  }),
  z.object({
    type: z.literal('layer.extract'),
    pageId: identifier.optional(),
    inkDensity: z.number().min(0).max(1).optional(),
    sample: sampleSchema.optional(),
    sourceAssetId: identifier.optional(),
    id: identifier,
    regionId: identifier,
    newLayerId: identifier,
  }),
  z.object({
    type: z.literal('region.to-panel'),
    pageId: identifier.optional(),
    id: identifier,
    sourceAssetId: identifier,
    regionId: identifier,
    panelId: identifier,
    newLayerId: identifier,
  }),
  z.object({
    type: z.literal('image.patch'),
    pageId: identifier.optional(),
    id: identifier,
    sourceAssetId: identifier,
    assetId: identifier,
    regionId: identifier,
    newLayerId: identifier,
  }),
  z.object({
    type: z.literal('image.replace'),
    pageId: identifier.optional(),
    useMatteOutline: z.literal(true).optional(),
    id: identifier,
    sourceAssetId: identifier,
    assetId: identifier,
  }),
  z.object({
    type: z.literal('panel.adjust-layout'),
    pageId: identifier,
    panelId: identifier,
    edge: z.number().int().min(0).max(31),
    handle: z.enum(['middle', 'start', 'end']),
    delta: z.tuple([z.number().finite(), z.number().finite()]),
    solo: z.boolean().default(false),
  }),
  z.object({
    type: z.literal('panel.adjust-gutter'),
    pageId: identifier,
    before: identifier,
    after: identifier,
    axis: z.enum(['x', 'y']),
    delta: z.number().finite(),
  }),
  ...compositionLayerActions,
  z.object({
    type: z.literal('layer.paste'),
    pageId: identifier.optional(),
    sourceProjectId: identifier,
    layers: z.array(layerSchema).min(1).max(500),
    selectedId: identifier,
  }),
  z.object({
    type: z.literal('layer.order'),
    pageId: identifier.optional(),
    id: identifier,
    direction: z.enum(['up', 'down']),
  }),
  z.object({
    type: z.literal('layer.move'),
    pageId: identifier.optional(),
    id: identifier,
    targetId: identifier.nullable(),
    placement: z.enum(['above', 'below', 'inside']),
  }),
  z.object({ type: z.literal('layer.ungroup'), pageId: identifier.optional(), id: identifier }),
  z.object({ type: z.literal('selection.set'), id: identifier.nullable() }),
  z.object({
    type: z.literal('page.add'),
    page: pageSchema,
    pageBoards: z.boolean().optional(),
    draftOf: z.union([identifier, z.literal('standalone')]).optional(),
    anchor: insertAnchor.optional(),
    boardPlacement: boardPlacementSchema.optional(),
    activate: z.boolean().optional(),
  }),
  z.object({ type: z.literal('page.move'), id: identifier, anchor: pageAnchor }),
  z.object({
    type: z.literal('page.duplicate-variant'),
    sourcePageId: identifier,
    sourceItemId: identifier.optional(),
    place: z.boolean().optional(),
    newPageId: identifier,
    name: pageSchema.shape.name.optional(),
  }),
  z.object({ type: z.literal('page.adopt-variant'), pageId: identifier }),
  z.object({ type: z.literal('page.assign'), pageId: identifier, slotId: identifier }),
  z.object({ type: z.literal('page.remove'), pageId: identifier }),
  z.object({ type: z.literal('page.withdraw'), pageId: identifier }),
  z.object({ type: z.literal('page.remove-variant'), pageId: identifier }),
  z.object({
    type: z.literal('pages.insert'),
    pageBoards: z.boolean().optional(),
    pages: z.array(pageSchema).min(1).max(100),
    anchor: insertAnchor,
  }),
  z.object({ type: z.literal('page.select'), id: identifier, layerId: identifier.optional() }),
  z.object({
    type: z.literal('continuity.set'),
    pageId: identifier,
    id: identifier,
    review: continuitySchema.nullable(),
  }),
  z.object({
    type: z.literal('panel.bind-design'),
    pageId: identifier,
    panelId: identifier,
    referenceId: identifier,
  }),
  z.object({
    type: z.literal('draft.confirm'),
    assetId: identifier,
    pageId: identifier,
    name: z.string().trim().min(1).max(200),
    width: z.number().int().min(256).max(6000),
    styleId: identifier.optional(),
    toneLpi: z.number().int().min(20).max(100).optional(),
    confirmedAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('draft.cut'),
    pageId: identifier.optional(),
    panelId: identifier,
    frame: draftFrameSchema,
  }),
  z.object({ type: z.literal('draft.adopt'), pageId: identifier.optional(), assetId: identifier }),
  storyLinkSet,
  z.object({
    type: z.literal('story.reconcile'),
    pageId: identifier,
    edits: z.array(scriptCorrection).min(1).max(2000),
  }),
  z.object({ type: z.literal('story.link.remove'), pageId: identifier, id: identifier }),
  z.object({ type: z.literal('proof.set'), pageId: identifier, proof: proofSchema }),
  z.object({ type: z.literal('proof.remove'), pageId: identifier, id: identifier }),
  z.object({
    type: z.literal('page.update'),
    pageId: identifier.optional(),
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
    edits: z
      .array(z.discriminatedUnion('type', [letteringEdit, scriptEdit]))
      .min(1)
      .max(50100),
  }),
  z.object({
    type: z.literal('story.place'),
    pageId: identifier,
    layer: layerSchema,
    link: storyLinkSchema,
  }),
  z.object({
    type: z.literal('story.place-batch'),
    pageId: identifier,
    entries: z
      .array(z.object({ layer: layerSchema, link: storyLinkSchema }))
      .min(1)
      .max(500),
  }),
  z.object({ type: z.literal('project.binding'), binding: bindingSchema }),
  z.object({ type: z.literal('project.rename'), name: z.string().min(1).max(200) }),
  z.object({ type: z.literal('asset.view.set'), id: identifier, view: referenceViewSchema }),
  z.object({ type: z.literal('asset.view.remove'), id: identifier, viewId: identifier }),
  z.object({
    type: z.literal('asset.update'),
    id: identifier,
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
export interface AiConnectionInput {
  profileId?: string
  provider?: import('./chat-profiles').AiProvider
  service: 'nai' | 'openai' | 'gpt-image'
  naiToken?: string
  apiKey?: string
  baseUrl?: string
  model?: string
  chatModel?: string
}

export interface AiConnectionResult {
  models?: string[]
  ok: boolean
  message: string
  latencyMs: number
}

export interface Activity {
  id: string
  time: string
  source: string
  message: string
  status: 'running' | 'done' | 'failed' | 'proposal'
  revision: number
}
export interface Proposal {
  id: string
  title: string
  reason: string
  revision: number
  actions: Action[]
  status: 'pending' | 'adopted' | 'rejected'
}
export interface HostState {
  documentSession?: number
  syncedFromSession?: number
  updatedBalloons?: number
  project: Project
  activities: Activity[]
  proposals: Proposal[]
  busy: boolean
  editing: boolean
  canUndo: boolean
  canRedo: boolean
  filePath: string | null
  dirty: boolean
  fileSha256?: string
  fileIssue?: { kind: 'review' | 'unavailable'; message: string }
  fileReview?: import('./file-review').FileReview
  pendingDrafts?: number
  runtime: { root: string; dataDirectory: string; mode: string; mcpConfig: string }
}
export interface CommandRequest {
  documentSession: number
  action: Action
  expectedRevision: number
  operationId: string
}
export interface PsdPreview {
  ticket: string
  name: string
  width: number
  height: number
  dpi: number
  layerCount: number
  canImportLayers: boolean
  warnings: { name: string; issues: string[] }[]
}

export interface ChiyoApi {
  decideFile(ticket: string, choice: import('./file-review').FileDecision): void
  previewPsd(): Promise<PsdPreview | null>
  importPsd(ticket: string, mode: 'layers' | 'merged'): Promise<HostState>
  boardRunGptImage(cardId: string): Promise<HostState>
  repairPreview(request: import('./ink-repair').InkRepair): Promise<string>
  repairApply(jobId: string): Promise<HostState>
  repairCancel(jobId: string): Promise<void>
  boardCancelGptImage(cardId?: string): Promise<HostState>
  boardRunNaiV5(cardId: string): Promise<HostState>
  boardCancelNaiV5(cardId?: string): Promise<HostState>
  fillBoardImage(itemId: string, boardId?: string, file?: File): Promise<HostState>
  importBoardImage(x: number, y: number, boardId?: string): Promise<HostState>
  importBoardTechnique(
    projectId: string,
    techniqueId: string,
    x: number,
    y: number,
    boardId?: string,
  ): Promise<HostState>
  importBoardFiles(files: File[], x: number, y: number, boardId?: string): Promise<HostState>
  pruneUnusedAssets(): Promise<{ removed: number; state: HostState }>
  aiSettingsSecrets(): Promise<
    Pick<AiSettings, 'naiToken' | 'apiKey' | 'gptImageApiKey' | 'agentKeys'>
  >
  aiSettingsModels(input: AiConnectionInput): Promise<AiConnectionResult>
  aiSettingsTest(input: AiConnectionInput): Promise<AiConnectionResult>
  aiSettingsGet(): Promise<AiSettingsPublic>
  aiSettingsSave(patch: Partial<AiSettings>): Promise<AiSettingsPublic>
  workspaceAgentSend(
    request: import('./workspace-agent').WorkspaceAgentRequest,
    onReply?: import('./workspace-agent').WorkspaceReplyListener,
  ): Promise<import('./workspace-agent').WorkspaceAgentReply>
  workspaceAgentCancel(id: string): Promise<void>
  workspaceSkillsList(): Promise<import('./workspace-skills').WorkspaceSkill[]>
  workspaceSkillsSave(
    input: import('./workspace-skills').WorkspaceSkillInput,
  ): Promise<import('./workspace-skills').WorkspaceSkill>
  workspaceSkillsDelete(id: string): Promise<import('./workspace-skills').WorkspaceSkill[]>
  workspaceSkillsImport(): Promise<{
    skills: import('./workspace-skills').WorkspaceSkill[]
    importedId?: string
  }>
  importFont(pageId: string, layerId: string, revision: number): Promise<HostState>
  importDraftPage(): Promise<HostState>
  annotationEnqueue(pageId: string, annotationIds: string[]): Promise<HostState>
  annotationCancel(annotationId?: string, pageId?: string): Promise<HostState>
  annotationExportPack(pageId: string, annotationId: string): Promise<string | null>
  annotationImportResult(pageId: string, annotationId: string): Promise<HostState>
  exportPanelPng(dataUrl: string, defaultName?: string): Promise<string | null>
  setEditing(editing: boolean): void
  setDraftsPending(projectId: string, session: number, count: number): void
  cacheDrafts(session: number, drafts: TextDrafts): Promise<void>
  state(): Promise<HostState & { recoveredDrafts?: TextDrafts }>
  execute(request: CommandRequest): Promise<HostState>
  file(
    command: 'new' | 'open' | 'save' | 'saveAs',
  ): Promise<HostState & { documentChanged?: boolean }>
  measureFigure(assetId: string): Promise<StandingInk>
  extractForeground(
    recipe: Matte,
    revision: number,
    pageId: string,
    layerId: string,
    partial?: boolean,
  ): Promise<{ assetId?: string }>
  foreground(
    recipe: Matte,
    revision: number,
    save: boolean,
  ): Promise<{ url?: string; assetId?: string }>
  importAssets(
    kind: Asset['kind'],
    familyId?: string,
    role?: Asset['libraryRole'],
    originBoardId?: string,
  ): Promise<HostState>
  exportMask(layerId: string, regionId: string): Promise<string | null>
  exportPng(dataUrl: string): Promise<string | null>
  captureComposition(
    pageId: string,
    revision: number,
    panelId?: string,
    view?: 'visible' | 'draft' | SampleView,
    sample?: SampleRequest,
  ): Promise<Asset>
  choosePressBook(projectId: string, revision: number): Promise<PressBook | null>
  exportPressPdf(
    projectId: string,
    revision: number,
    ticket: string,
    options: PrintSettings & { direction?: 'rtl' | 'ltr' },
  ): Promise<string | null>
  exportBook(): Promise<string | null>
  exportManuscript(
    projectId: string,
    revision: number,
    settings: import('./print-edition').ManuscriptExportSettings,
  ): Promise<string | null>
  exportReprint(
    id: string,
    revision: number,
  ): Promise<{ file: string; pages: ReprintPage[] } | null>
  exportGrayEdition(
    projectId: string,
    revision: number,
    pageId?: string,
    fromBook?: boolean,
  ): Promise<string | null>
  proposal(id: string, adopt: boolean): Promise<HostState>
  onState(listener: (state: HostState) => void): () => void
}

const balloonPreferencesSchema = z.object({
  vertical: layerSchema.shape.vertical.removeDefault().optional(),
  fontFamily: layerSchema.shape.fontFamily,
})
const balloonPreferencesKey = 'chiyo.balloon.preferences'

export function balloonPreferences(): z.infer<typeof balloonPreferencesSchema> {
  if (typeof window === 'undefined') {
    return {}
  }
  try {
    const value = JSON.parse(window.localStorage.getItem(balloonPreferencesKey) ?? '{}')
    return balloonPreferencesSchema.safeParse(value).data ?? {}
  } catch {
    return {}
  }
}

export function saveBalloonPreferences(preferences: z.infer<typeof balloonPreferencesSchema>) {
  window.localStorage.setItem(
    balloonPreferencesKey,
    JSON.stringify(balloonPreferencesSchema.parse(preferences)),
  )
}

export function makeLayer(kind: Layer['kind'], patch: Partial<Layer> = {}): Layer {
  const names = {
    panel: '漫画格',
    image: '画稿',
    text: '文字',
    balloon: '对白',
    stroke: '笔画',
    effect: '网点',
    group: '文件夹',
  }
  return layerSchema.parse({
    id: crypto.randomUUID(),
    kind,
    name: names[kind],
    x: 80,
    y: 80,
    width: 360,
    height: 260,
    ...(kind === 'balloon' ? balloonPreferences() : {}),
    ...patch,
  })
}

export function createProject(name = '未命名作品'): Project {
  const page: Page = {
    id: crypto.randomUUID(),
    name: '第 1 页',
    width: 1200,
    height: 1800,
    printRenderer: 'software-v1',
    dpi: 300,
    margin: 60,
    layers: [],
  }
  return {
    schema: 1,
    id: crypto.randomUUID(),
    name,
    revision: 0,
    activePageId: page.id,
    selectedId: null,
    pages: [page],
    assets: [],
    generations: [],
    updatedAt: new Date().toISOString(),
  }
}

export function activePage(project: Project): Page {
  const page = project.pages.find((entry) => entry.id === project.activePageId)
  if (!page) {
    throw new Error('当前页面不存在')
  }
  return page
}

export function validateProject(project: Project): void {
  projectSchema.parse(project)
  validateBoard(project)
  activePage(project)
  if (!adoptedPages(project).length) throw new Error('工程至少需要一个正式采用页')
  if (adoptedPages(project).length > maxBookPages) throw new Error('工程最多容纳 100 张正式页')
  const groups = new Map<string, number>()
  for (const page of project.pages) {
    if (page.variantGroupId)
      groups.set(
        page.variantGroupId,
        (groups.get(page.variantGroupId) ?? 0) + Number(isAdoptedPage(page)),
      )
  }
  if ([...groups.values()].some((count) => count !== 1))
    throw new Error('同一方案组必须恰好有一个正式采用页')
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  for (const asset of project.assets) {
    if (asset.matte) {
      const source = assets.get(asset.matte.sourceId)
      if (
        !source ||
        source.sha256 !== asset.matte.sourceHash ||
        source.matte ||
        source.width !== asset.width ||
        source.height !== asset.height
      )
        throw new Error('透明前景的原始画稿缺失或不匹配')
    }
    if (
      asset.panelSample &&
      (asset.width !== asset.panelSample.rect.width ||
        asset.height !== asset.panelSample.rect.height ||
        !fitsImage(asset.panelSample.rect, {
          width: asset.panelSample.sourceWidth,
          height: asset.panelSample.sourceHeight,
        }))
    )
      throw new Error('画格取样尺寸与素材不符')
    const views = asset.referenceViews ?? []
    if (
      new Set(views.map((v) => v.id)).size !== views.length ||
      views.some((v) => !fitsImage(v, asset))
    )
      throw new Error('参考取景重复或超出素材边界')
  }
  const ids = [
    ...project.pages,
    ...project.assets,
    ...(project.fonts ?? []),
    ...project.pages.flatMap((page) => page.layers),
  ].map((entry) => entry.id)
  if (new Set(ids).size !== ids.length) {
    throw new Error('工程中存在重复编号')
  }
  for (const page of project.pages) {
    if (page.approvedDraft) {
      const draft = assets.get(page.approvedDraft.assetId)
      if (!draft || draft.sha256 !== page.approvedDraft.sha256)
        throw new Error('已确认底稿缺失或校验不符')
      if (page.approvedDraft.styleId && !assets.has(page.approvedDraft.styleId))
        throw new Error('底稿画风母版缺失')
    }
    const annotations = page.annotations ?? []
    if (new Set(annotations.map((a) => a.id)).size !== annotations.length)
      throw new Error('批注编号重复')
    for (const a of annotations) {
      if (a.cardSource) throw new Error('卡片批注必须属于图片卡')
      if (a.panelId && !page.layers.some((l) => l.kind === 'panel' && l.id === a.panelId))
        throw new Error('批注画格不存在')
      for (const ref of a.references) {
        const asset = assets.get(ref.assetId)
        if (!asset || (ref.viewId && !asset.referenceViews?.some((v) => v.id === ref.viewId)))
          throw new Error('批注参考素材或局部取景不存在')
      }
      for (const id of [...a.candidateAssetIds, a.adoptedAssetId, a.sourceSnapshotAssetId]) {
        if (id && !assets.has(id)) throw new Error('批注候选素材不存在')
      }
    }
    const proofs = page.proofs ?? []
    if (new Set(proofs.map((proof) => proof.id)).size !== proofs.length)
      throw new Error('成页核对记录编号重复')
    if (proofs.some((proof) => !assets.has(proof.referenceId)))
      throw new Error('成页核对记录引用的设计稿不存在')
    if (page.margin * 2 >= Math.min(page.width, page.height)) {
      throw new Error('安全边距必须小于页面短边的一半')
    }
    for (const layer of page.layers) {
      if (
        layer.inkPressure &&
        (layer.kind !== 'stroke' || layer.inkPressure.length !== layer.points.length)
      )
        throw new Error('画笔压感需要逐点对应同一条笔画')
      for (const tail of layer.tails ?? [])
        if (tail.anchor) {
          const anchor = tail.anchor
          const image = page.layers.find((l) => l.id === anchor.layerId && l.kind === 'image')
          const asset = assets.get(anchor.assetId)
          if (
            layer.kind !== 'balloon' ||
            !image ||
            !asset ||
            anchor.point[0] > asset.width ||
            anchor.point[1] > asset.height
          )
            throw new Error('说话人落点需要同页画稿和有效的原图坐标')
        }
      if (
        layer.continuityReview &&
        (layer.kind !== 'panel' || layer.id === layer.continuityReview.sourceId)
      )
        throw new Error('接戏核对需要两个不同的画格')
      if (layer.soundCurve && (layer.kind !== 'text' || !validSoundText(layer.text)))
        throw new Error('拟声字需要 1 至 96 个单行字符')
      if (
        layer.screenPhoto &&
        (layer.kind !== 'image' || !layer.assetId || !assets.has(layer.screenPhoto.assetId))
      )
        throw new Error('屏内照片必须引用已有画稿和照片')
      if (
        layer.followArtVersion &&
        (layer.kind !== 'image' ||
          !layer.assetId ||
          layer.imageMask ||
          layer.sourceCrop ||
          layer.sample)
      )
        throw new Error('系列同步仅用于完整画稿')
      if (
        layer.detailTone &&
        (layer.kind !== 'image' ||
          !layer.assetId ||
          !layer.imageMask ||
          !layer.sourceCrop ||
          !validToneArea(layer.detailTone.points))
      ) {
        throw new Error('细节明暗需要带有取景和有效轮廓的贴片')
      }
      if (layer.sceneCamera && (layer.kind !== 'panel' || !assets.has(layer.sceneCamera.assetId)))
        throw new Error('场景机位必须绑定在画格上，并引用工程中的素材')
      if (layer.sample) {
        const a = layer.assetId && assets.get(layer.assetId)
        const { dx, dy } = layer.sample
        if (
          layer.kind !== 'image' ||
          !a ||
          !layer.imageMask ||
          layer.imageMask.inverted ||
          (!dx && !dy) ||
          layer.imageMask.points.some(
            ([x, y]) =>
              x * a.width + dx < 0 ||
              x * a.width + dx > a.width ||
              y * a.height + dy < 0 ||
              y * a.height + dy > a.height,
          )
        ) {
          throw new Error('取样轮廓超出原图或修补选区无效')
        }
      }
      if (
        layer.kind === 'panel' &&
        layer.shape === 'polygon' &&
        (!layer.vertices || !validPanel(layer.vertices))
      )
        throw new Error('格框顶点必须形成不交叉的凸多边形')
      if (
        (layer.regions?.length ||
          layer.imageMask ||
          layer.imageVersions?.length ||
          layer.sourceCrop) &&
        layer.kind !== 'image'
      ) {
        throw new Error('选区与图片版本只能属于画稿图层')
      }
      if (
        new Set((layer.regions ?? []).map((region) => region.id)).size !==
        (layer.regions?.length ?? 0)
      ) {
        throw new Error('画稿内选区编号重复')
      }
      for (const mask of [
        ...(layer.regions ?? []),
        ...(layer.imageMask ? [layer.imageMask] : []),
      ]) {
        if (!validRegion(mask.points)) throw new Error('选区面积太小')
      }
      const visited = new Set([layer.id])
      let folderId = layer.folderId
      while (folderId) {
        if (visited.has(folderId)) {
          throw new Error('文件夹不能包含自身或形成循环')
        }
        visited.add(folderId)
        if (visited.size > 9) {
          throw new Error('文件夹最多嵌套 8 层')
        }
        const folder = page.layers.find((entry) => entry.id === folderId && entry.kind === 'group')
        if (!folder) {
          throw new Error('所属文件夹必须存在于同一页面')
        }
        folderId = folder.folderId
      }
      for (const id of [
        ...(layer.breakoutMask?.matteAssetId ? [layer.breakoutMask.matteAssetId] : []),
        ...layer.referenceIds,
        ...(layer.speakerDesignId ? [layer.speakerDesignId] : []),
        ...(layer.assetId ? [layer.assetId] : []),
        ...(layer.imageVersions ?? []),
        ...(layer.regions ?? []).flatMap((region) => region.referenceIds),
      ]) {
        if (!assets.has(id)) {
          throw new Error('图层引用的素材不存在')
        }
      }
      if (
        layer.parentId &&
        !page.layers.some((parent) => parent.id === layer.parentId && parent.kind === 'panel')
      ) {
        throw new Error('裁切目标必须是同页漫画格')
      }
    }
  }
  if (
    project.selectedId &&
    !activePage(project).layers.some((layer) => layer.id === project.selectedId)
  ) {
    throw new Error('选中对象不存在')
  }
}

export type ReprintPage = {
  number: number
  name: string
  previous?: number
  result: 'retained' | 'changed' | 'new'
  differingPixels: number
}
