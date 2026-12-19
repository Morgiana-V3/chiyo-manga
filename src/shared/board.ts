import { emptyBalloonSchema, emptyBalloonInstruction } from './empty-balloon'
import { footingSchema, groundPlaneSchema } from './standing-guide'
import { cameraInstruction, cameraSchema } from './shot-camera'
import { pageReviewSchema, reviewPatchSchema } from './page-review'
import {
  blockingLayoutSchema,
  blockingLinkSchema,
  type BlockingLayout,
  type BlockingLink,
} from './scene-blocking'
import { cameraSetup, cameraSetupSchema, lensSchema, type CameraScene } from './camera-stage'
import { bindStage, unpackStage } from './stage-model'
import { pageAnnotationSchema } from './annotations'
import { z } from 'zod'
import type { Layer, Page, Project } from './model'

const id = z.string().uuid()
const unit = z.number().min(0).max(1)
const resolution = z.number().int().min(64).max(2048).multipleOf(64)
export const naiV5ReferenceSchema = z.object({
  assetId: id,
  sourceCardId: id.optional(),
  viewId: id.optional(),
  role: z.enum(['character', 'outfit', 'style']),
  strength: z.number().min(0.01).max(5).default(1),
  preferSameOutfit: z.boolean().optional(),
})
export const naiV5SubjectSchema = z.object({
  prompt: z.string().trim().min(1).max(3000),
  negative: z.string().max(2000).default(''),
  center: z.tuple([unit, unit]).optional(),
  footing: footingSchema.optional(),
})
export const naiV5RecipeSchema = z.object({
  model: z
    .enum(['nai-diffusion-5-full', 'nai-diffusion-5-curated'])
    .default('nai-diffusion-5-full'),
  seriesPrompt: z.string().max(10000).optional(),
  camera: cameraSchema.optional(),
  plane: groundPlaneSchema.optional(),
  emptyBalloon: emptyBalloonSchema.optional(),
  prompt: z
    .string()
    .max(10000)
    .default('monochrome, greyscale, manga, clean lineart, screentone, '),
  negative: z.string().max(10000).default(''),
  width: resolution.default(832),
  height: resolution.default(1216),
  steps: z.number().int().min(1).max(50).default(28),
  scale: z.number().min(0).max(10).default(5),
  seed: z.number().int().min(0).max(4294967295).optional(),
  img2img: z
    .object({
      assetId: id,
      sourceCardId: id.optional(),
      viewId: id.optional(),
      strength: z.number().min(0.01).max(0.99).default(0.7),
      noise: z.number().min(0).max(0.99).default(0),
    })
    .optional(),
  references: z.array(naiV5ReferenceSchema).max(6).default([]),
  subjects: z.array(naiV5SubjectSchema).max(22).default([]),
})
export type NaiV5Recipe = z.infer<typeof naiV5RecipeSchema>
export type NaiV5Reference = z.infer<typeof naiV5ReferenceSchema>

// Keep cast and style. Holding the actors' positions is opt-in for a matching shot.
export function nextShotRecipe(source: NaiV5Recipe, keepPositions = false) {
  const { model, negative, seriesPrompt, width, height, steps, scale, references, subjects } =
    source
  return naiV5RecipeSchema.parse({
    model,
    negative,
    seriesPrompt,
    width,
    height,
    steps,
    scale,
    references,
    subjects: keepPositions
      ? subjects
      : subjects.map(({ prompt, negative }) => ({ prompt, negative })),
    ...(keepPositions && source.plane ? { plane: source.plane } : {}),
    ...(keepPositions && source.camera ? { camera: source.camera } : {}),
    prompt: '',
  })
}

export const panelInkStyle =
  'monochrome, greyscale, manga, clean ink lineart, solid blacks, white paper, sparse screentone, single scene'

// Prepared panels intentionally start with only a style. Choosing Generate on
// an empty one should open its editor instead of submitting a paid request.
export function needsPanelDescription(recipe: NaiV5Recipe) {
  return (
    recipe.seriesPrompt?.trim() === panelInkStyle &&
    !recipe.prompt.trim() &&
    !recipe.img2img &&
    !recipe.subjects.some((actor) => actor.prompt.trim())
  )
}

export function shotPrompt({ seriesPrompt, prompt, camera, emptyBalloon }: NaiV5Recipe) {
  const direction = cameraInstruction(camera)
  if (!seriesPrompt?.trim() && !direction && !emptyBalloon) return prompt
  return [seriesPrompt, direction, prompt, emptyBalloonInstruction(emptyBalloon)]
    .filter((text) => text?.trim())
    .join('\n\n')
}
export type NaiV5Subject = z.infer<typeof naiV5SubjectSchema>

export const gptImageReferenceSchema = z.object({
  assetId: id,
  viewId: id.optional(),
  sourceCardId: id.optional(),
})
const gptRecipeFields = {
  model: z.string().trim().min(1).max(120),
  prompt: z.string().max(10000),
  size: z.enum(['auto', '1024x1024', '1024x1536', '1536x1024']),
  references: z.array(gptImageReferenceSchema).max(16),
}
export const gptImageRecipeSchema = z.object({
  model: gptRecipeFields.model.default('image2.6'),
  prompt: gptRecipeFields.prompt.default(''),
  size: gptRecipeFields.size.default('auto'),
  references: gptRecipeFields.references.default([]),
})
export type GptImageRecipe = z.infer<typeof gptImageRecipeSchema>
export type GptImageReference = z.infer<typeof gptImageReferenceSchema>

export const lensSize = { width: 384, height: 264 }
export const blockingSize = { width: 360, height: 360 }
export const boardCoordinate = z.number().min(-50000).max(50000)
const size = z.number().min(80).max(8000)
const editable = {
  locked: z.boolean().optional(),
  x: boardCoordinate,
  y: boardCoordinate,
  width: size,
  height: size,
  z: z.number().int().min(0).max(100000),
  title: z.string().max(200),
}
const common = { ...editable, id, z: editable.z.default(0), title: editable.title.optional() }
const boardText = z.string().max(4000)
// Notes retain a text body for selection, editing, undo and archival. Anchor by
// version and layer ID so changing the winning version never moves feedback.
export const boardNoteSchema = z.strictObject({
  done: z.boolean().default(false),
  target: z.strictObject({ pageId: id, panelId: id.optional() }).optional(),
})
export type BoardNote = z.infer<typeof boardNoteSchema>
export const boardPlacementSchema = z.object({ ...common, boardId: id.optional() })
const annotations = z.array(pageAnnotationSchema).max(200).optional()
const targetPanel = z.object({ pageId: id, panelId: id })
const runFields = {
  blocking: blockingLinkSchema.optional(),
  targetPanel: targetPanel.optional(),
  annotations,
  runAssetIds: z.array(id).max(50).default([]),
  displayedAssetId: id.optional(),
  status: z.enum(['idle', 'queued', 'running', 'failed']).default('idle'),
  errorMessage: z.string().max(1000).optional(),
}
const portalTarget = z.object({ boardId: id.optional(), itemId: id.optional() })
export const boardItemSchema = z.discriminatedUnion('kind', [
  z.object({
    ...common,
    kind: z.literal('camera'),
    setup: cameraSetupSchema,
    lens: lensSchema,
    blocking: blockingLinkSchema.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('blocking'),
    layout: blockingLayoutSchema,
    previous: blockingLinkSchema.optional(),
  }),
  z.object({ ...common, kind: z.literal('review'), review: pageReviewSchema }),
  z.object({ ...common, kind: z.literal('portal'), target: portalTarget }),
  z.object({ ...common, kind: z.literal('page'), pageId: id }),
  z.object({
    ...common,
    kind: z.literal('image'),
    annotations,
    assetId: id.optional(),
    viewId: id.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('text'),
    text: boardText,
    note: boardNoteSchema.optional(),
  }),
  z.object({
    ...common,
    kind: z.literal('nai-v5'),
    recipe: naiV5RecipeSchema,
    ...runFields,
  }),
  z.object({ ...common, kind: z.literal('gpt-image'), recipe: gptImageRecipeSchema, ...runFields }),
])
export const boardItemPatchSchema = z
  .strictObject({
    ...editable,
    target: portalTarget,
    setup: cameraSetupSchema,
    lens: lensSchema,
    layout: blockingLayoutSchema,
    previous: blockingLinkSchema.nullable(),
    blocking: blockingLinkSchema.nullable(),
    recipe: naiV5RecipeSchema,
    gptRecipe: z.strictObject(gptRecipeFields).partial(),
    targetPanel,
    displayedAssetId: id,
    assetId: id,
    viewId: id,
    text: boardText,
    note: boardNoteSchema,
    review: reviewPatchSchema,
  })
  .partial()
export const boardNameSchema = z.string().trim().min(1).max(100)
export const maxProjectBoards = 200
export const maxBoardItems = 300
export const groupBoundsSchema = z.object({
  x: z.number().min(-60000).max(60000),
  y: z.number().min(-60000).max(60000),
  width: z.number().min(80).max(120000),
  height: z.number().min(80).max(120000),
})
export const boardGroupSchema = groupBoundsSchema.extend({
  id,
  title: boardNameSchema,
  memberIds: z.array(id).max(maxBoardItems),
})
export type BoardGroup = z.infer<typeof boardGroupSchema>
export const boardSchema = z.object({
  homePageId: id.optional(),
  groups: z.array(boardGroupSchema).max(maxBoardItems).optional(),
  name: boardNameSchema.optional(),
  group: z.string().trim().min(1).max(60).optional(),
  items: z.array(boardItemSchema).max(maxBoardItems).default([]),
})
export const namedBoardSchema = boardSchema.extend({ id, name: boardNameSchema })
export type Board = z.infer<typeof boardSchema>
export type BoardElement = z.infer<typeof boardItemSchema>
export function boardRemovalPlan(items: BoardElement[], ids: string[]) {
  const selected = new Set(ids)
  const cards = items.filter((item) => selected.has(item.id))
  return {
    removable: cards.filter((item) => !item.locked),
    skipped: cards.filter((item) => item.locked).length,
  }
}

const groupNames = {
  page: '漫画页',
  image: '图片',
  'nai-v5': 'V5 生图',
  'gpt-image': 'GPT 生图',
  text: '文字',
  portal: '联动画布',
  blocking: '站位图',
  camera: '3D 镜头',
  review: '验收单',
} as const

export function groupBoardElements<T extends { kind: BoardElement['kind']; pageIndex?: number }>(
  items: T[],
) {
  return (Object.keys(groupNames) as (keyof typeof groupNames)[]).map((kind) => {
    const rows = items.filter((item) => item.kind === kind)
    if (kind === 'page') rows.sort((a, b) => (a.pageIndex ?? Infinity) - (b.pageIndex ?? Infinity))
    return { kind, label: groupNames[kind], rows }
  })
}
export type NaiV5Card = Extract<BoardElement, { kind: 'nai-v5' }>
export type BlockingCard = Extract<BoardElement, { kind: 'blocking' }>
export type CameraCard = Extract<BoardElement, { kind: 'camera' }>

export type GptImageCard = Extract<BoardElement, { kind: 'gpt-image' }>
export type GenerationCard = NaiV5Card | GptImageCard
export function isGenerationCard(item: BoardElement): item is GenerationCard {
  return item.kind === 'nai-v5' || item.kind === 'gpt-image'
}
export function isAnnotationCard(
  item: BoardElement,
): item is Extract<BoardElement, { kind: 'image' | 'nai-v5' | 'gpt-image' }> {
  return item.kind === 'image' || isGenerationCard(item)
}
export function outputAsset(item: BoardElement) {
  return isGenerationCard(item)
    ? (item.displayedAssetId ?? item.runAssetIds.at(-1))
    : cardImageId(item)
}
export function findTargetPanel(project: Project, target?: GenerationCard['targetPanel']) {
  if (!target) return
  const page = project.pages.find((entry) => entry.id === target.pageId)
  const panel = page?.layers.find((entry) => entry.id === target.panelId && entry.kind === 'panel')
  if (page && panel) return { page, panel }
}
export function cardImageId(item: BoardElement) {
  if (item.kind === 'image') return item.assetId
  if (isGenerationCard(item)) return item.displayedAssetId
}
export function annotationOwners(project: Project) {
  return [...project.pages, ...allBoardItems(project).filter(isAnnotationCard)]
}
export function ownerAnnotation(project: Project, ownerId: string, id: string) {
  return annotationOwners(project)
    .find((o) => o.id === ownerId)
    ?.annotations?.find((a) => a.id === id)
}
export function findGptImageCard(project: Project, id: string) {
  return allBoardItems(project).find(
    (item): item is GptImageCard => item.kind === 'gpt-image' && item.id === id,
  )
}
export function estimateNaiV5Anlas(recipe: NaiV5Recipe) {
  const referenceCount = recipe.references.length
  return { referenceCost: referenceCount * 5, referenceCount }
}

export function findCanvasBoard(project: Project, boardId?: string): Board | undefined {
  return boardId ? project.boards?.find((board) => board.id === boardId) : project.board
}

// Preserve the original workspace-agent contract. Editing and persistence use
// findCanvasBoard, which returns the live board with every supported node.
export type BoardItem = Extract<BoardElement, { kind: 'page' | 'image' | 'text' | 'nai-v5' }>
type LegacyItem =
  | Exclude<BoardItem, { kind: 'image' }>
  | (Extract<BoardItem, { kind: 'image' }> & { assetId: string })
type LegacyBoard = Omit<Board, 'items'> & { items: LegacyItem[] }
function isLegacyItem(item: BoardElement): item is LegacyItem {
  return (
    item.kind !== 'blocking' &&
    item.kind !== 'camera' &&
    item.kind !== 'review' &&
    item.kind !== 'portal' &&
    item.kind !== 'gpt-image' &&
    (item.kind !== 'image' || !!item.assetId)
  )
}
function supportsOriginalItems(board: Board): board is LegacyBoard {
  return board.items.every(isLegacyItem)
}
export function findBoard(project: Project, boardId?: string): LegacyBoard | undefined {
  const board = findCanvasBoard(project, boardId)
  if (!board || supportsOriginalItems(board)) {
    return board
  }
  return {
    ...board,
    items: board.items.filter(isLegacyItem),
  }
}

export function allBoards(project: Project): Board[] {
  return [...(project.board ? [project.board] : []), ...(project.boards ?? [])]
}

export function allBoardItems(project: Project): BoardElement[] {
  return allBoards(project).flatMap((board) => board.items)
}

export function cameraScene(
  project: Project,
  card: CameraCard,
  preview?: BlockingLayout,
): CameraScene {
  const link = card.blocking
  let layout = preview
  if (!layout && link) {
    if ('snapshot' in link) {
      layout = link.snapshot
    } else {
      const plan = allBoardItems(project).find((item) => item.id === link.sourceCardId)
      if (plan?.kind === 'blocking') {
        layout = plan.layout
      }
    }
  }
  return bindStage({ ...(layout ?? cameraSetup(card.setup)), lens: card.lens }, project)
}

export function resolveBlocking(project: Project, link?: BlockingLink): BlockingLayout | undefined {
  if (!link) {
    return
  }
  if ('snapshot' in link) {
    return bindStage(link.snapshot, project)
  }
  const source = allBoardItems(project).find((item) => item.id === link.sourceCardId)
  if (source?.kind === 'blocking') {
    return bindStage(source.layout, project)
  }
  if (source?.kind === 'camera') {
    return cameraScene(project, source)
  }
}

// Compare the rendered camera setup, not the card position or the ID of an
// equivalent camera. Stage geometry is already identified by its content hash.
export function storyboardView(project: Project, page: Page, layer: Layer) {
  const shot = layer.storyboardShot
  if (!page.storyboard || !shot) return
  return {
    subjectsOnly: !!shot.subjectsOnly,
    scene: resolveBlocking(project, { sourceCardId: shot.cameraId }),
  }
}

// Each plan owns its current layout. A link points back one shot and never
// rewrites the destination, even when several continuations share a source.
export function blockingCycle(
  plans: ReadonlyMap<string, BlockingCard>,
  id: string,
  sourceId: string,
) {
  const seen = new Set([id])
  let current: string | undefined = sourceId
  while (current) {
    if (seen.has(current)) {
      return true
    }
    seen.add(current)
    const link: BlockingLink | undefined = plans.get(current)?.previous
    current = link && 'sourceCardId' in link ? link.sourceCardId : undefined
  }
  return false
}

// Removing the floor plan must not silently change the next render of a shot.
export function freezeRemovedBlocking(project: Project, removed: BoardElement[]) {
  const layouts = new Map<string, BlockingLayout>(
    removed.filter((item) => item.kind === 'blocking').map((item) => [item.id, item.layout]),
  )
  // A board deletion can remove the camera and its input in a single action.
  for (const card of removed) {
    if (card.kind === 'camera') {
      const link = card.blocking
      const plan = link && 'sourceCardId' in link ? layouts.get(link.sourceCardId) : undefined
      layouts.set(card.id, cameraScene(project, card, plan))
    }
  }
  if (!layouts.size) {
    return
  }
  // A storyboard is a live camera binding. Removing the source leaves an
  // empty panel with its original outline, ready to connect another shot.
  for (const page of project.pages) {
    for (const layer of page.layers) {
      if (layer.storyboardShot && layouts.has(layer.storyboardShot.cameraId))
        delete layer.storyboardShot
    }
  }
  for (const item of allBoardItems(project)) {
    if (item.kind === 'blocking' && item.previous && 'sourceCardId' in item.previous) {
      const layout = layouts.get(item.previous.sourceCardId)
      if (layout) {
        item.previous = { snapshot: structuredClone(layout) }
      }
    }
    if (
      (isGenerationCard(item) || item.kind === 'camera') &&
      item.blocking &&
      'sourceCardId' in item.blocking
    ) {
      const layout = layouts.get(item.blocking.sourceCardId)
      if (layout) {
        const guide = item.blocking.sceneGuide
        item.blocking = {
          snapshot: structuredClone(layout),
          ...(guide ? { sceneGuide: guide } : {}),
        }
      }
    }
  }
}

export function findNaiV5Card(project: Project, id: string) {
  return allBoardItems(project).find(
    (item): item is NaiV5Card => item.id === id && item.kind === 'nai-v5',
  )
}

export function boardAssetIds(project: Project, boardId?: string) {
  const ids = new Set<string>()
  const add = (...values: (string | null | undefined)[]) => {
    for (const value of values) {
      if (value) {
        ids.add(value)
      }
    }
  }
  for (const item of findCanvasBoard(project, boardId)?.items ?? []) {
    if (item.kind === 'image') {
      add(item.assetId)
    }
    if (isGenerationCard(item)) {
      add(
        item.displayedAssetId,
        item.kind === 'nai-v5' ? item.recipe.img2img?.assetId : undefined,
        ...item.runAssetIds,
        ...item.recipe.references.map((ref) => ref.assetId),
      )
    }
    if (isAnnotationCard(item))
      for (const a of item.annotations ?? [])
        add(
          a.cardSource?.assetId,
          a.sourceSnapshotAssetId,
          a.adoptedAssetId,
          ...a.candidateAssetIds,
          ...a.references.map((r) => r.assetId),
        )
    if (item.kind === 'page') {
      const page = project.pages.find((page) => page.id === item.pageId)
      if (!page) {
        continue
      }
      add(page.approvedDraft?.assetId, page.approvedDraft?.styleId)
      for (const layer of page.layers) {
        add(
          layer.assetId,
          layer.sceneCamera?.assetId,
          layer.screenPhoto?.assetId,
          layer.speakerDesignId,
          ...layer.referenceIds,
          ...(layer.imageVersions ?? []),
          ...(layer.editBrief?.referenceIds ?? []),
        )
        for (const region of layer.regions ?? []) {
          add(...region.referenceIds)
        }
        for (const tail of layer.tails ?? []) {
          add(tail.anchor?.assetId)
        }
      }
      for (const proof of page.proofs ?? []) {
        add(proof.referenceId)
      }
      for (const annotation of page.annotations ?? []) {
        add(
          annotation.adoptedAssetId,
          ...annotation.candidateAssetIds,
          annotation.sourceSnapshotAssetId,
          ...annotation.references.map((ref) => ref.assetId),
        )
      }
    }
  }
  return ids
}

export function validateBoard(project: Project) {
  const models = new Set<string>()
  for (const model of project.stageModels ?? []) {
    if (models.has(model.id)) throw new Error('工程中存在重复的 3D 场景')
    unpackStage(model)
    models.add(model.id)
  }
  for (const board of allBoards(project)) {
    if (!board.groups?.length) continue
    const available = new Set(board.items.map((item) => item.id))
    const ids = new Set<string>()
    for (const group of board.groups) {
      if (ids.has(group.id) || board.items.some((item) => item.id === group.id))
        throw new Error('分组编号重复')
      ids.add(group.id)
      for (const member of group.memberIds) {
        if (!available.delete(member)) throw new Error('画布分组成员不存在或重复')
      }
    }
  }
  const boards = project.boards ?? []
  if (new Set(boards.map((board) => board.id)).size !== boards.length) {
    throw new Error('画布编号重复')
  }
  const items = allBoardItems(project)
  const plans = new Map(
    items.filter((item) => item.kind === 'blocking').map((item) => [item.id, item]),
  )
  const cameras = new Set(items.filter((item) => item.kind === 'camera').map((item) => item.id))
  for (const page of project.pages) {
    for (const layer of page.layers) {
      if (!layer.storyboardShot) continue
      if (layer.kind !== 'panel') throw new Error('只有画格可以绑定分镜镜头')
      if (!cameras.has(layer.storyboardShot.cameraId)) throw new Error('画格绑定的 3D 镜头不存在')
    }
  }
  const ids = new Set<string>()
  const pageIds = new Set(project.pages.map((page) => page.id))
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  function checkAsset(id: string, viewId?: string) {
    const asset = assets.get(id)
    if (!asset || (viewId && !asset.referenceViews?.some((view) => view.id === viewId))) {
      throw new Error('工作板引用的素材或局部取景不存在')
    }
  }
  for (const item of items) {
    if (ids.has(item.id)) {
      throw new Error('工作板卡片编号重复')
    }
    ids.add(item.id)
    const plan = item.kind === 'blocking' ? item.previous : undefined
    const link = 'blocking' in item ? item.blocking : plan
    const snapshot = link && 'snapshot' in link ? link.snapshot : undefined
    for (const placement of [item.kind === 'blocking' && item.layout.stage, snapshot?.stage]) {
      if (placement && !models.has(placement.modelId))
        throw new Error('站位图或固定快照仍在引用此 3D 场景')
    }
    const input = item.kind === 'camera' ? item.blocking : plan
    if (input && 'snapshot' in input && input.snapshot.lens) {
      throw new Error('站位图输入不能包含 3D 镜头')
    }
    if (
      item.kind === 'camera' &&
      item.blocking &&
      'sourceCardId' in item.blocking &&
      !plans.has(item.blocking.sourceCardId)
    ) {
      throw new Error('3D 镜头需要连接已有的站位图')
    }
    if (item.kind === 'blocking' && item.previous && 'sourceCardId' in item.previous) {
      const source = item.previous.sourceCardId
      if (!plans.has(source)) {
        throw new Error('上一格站位图不存在')
      }
      if (blockingCycle(plans, item.id, source)) {
        throw new Error('站位图不能循环连接')
      }
    }
    if (isAnnotationCard(item) && item.annotations?.length) {
      if (
        pageIds.has(item.id) ||
        new Set(item.annotations.map((a) => a.id)).size !== item.annotations.length
      )
        throw new Error('批注目标编号重复')
      for (const a of item.annotations) {
        if (!a.cardSource || a.panelId) throw new Error('卡片批注缺少原图')
        checkAsset(a.cardSource.assetId)
        for (const r of a.references) checkAsset(r.assetId, r.viewId)
        for (const id of [...a.candidateAssetIds, a.sourceSnapshotAssetId, a.adoptedAssetId])
          if (id) checkAsset(id)
      }
    }
    if (item.kind === 'page' && !pageIds.has(item.pageId)) {
      throw new Error('工作板引用的页面不存在')
    }
    if (item.kind === 'image') {
      if (item.assetId) {
        checkAsset(item.assetId, item.viewId)
      } else if (item.viewId) {
        throw new Error('空图片容器不能引用局部取景')
      }
    }
    if (isGenerationCard(item)) {
      if (
        item.blocking &&
        'sourceCardId' in item.blocking &&
        !plans.has(item.blocking.sourceCardId) &&
        !cameras.has(item.blocking.sourceCardId)
      ) {
        throw new Error('生图节点引用的站位图不存在')
      }
      if (item.kind === 'nai-v5' && item.recipe.img2img) {
        checkAsset(item.recipe.img2img.assetId, item.recipe.img2img.viewId)
      }
      for (const ref of item.recipe.references) {
        checkAsset(ref.assetId, ref.viewId)
      }
      for (const id of item.runAssetIds) {
        checkAsset(id)
      }
      if (item.displayedAssetId) {
        checkAsset(item.displayedAssetId)
        if (item.kind === 'gpt-image' && !item.runAssetIds.includes(item.displayedAssetId)) {
          throw new Error('显示的图片不属于此节点的生成版本')
        }
      }
    }
  }
}

export function boardImageFillPatch(
  item: Extract<BoardElement, { kind: 'image' }>,
  asset: { id: string; name: string; width: number; height: number },
) {
  return {
    assetId: asset.id,
    title: !item.title || item.title === '图片' ? asset.name : item.title,
    height: generatedCardHeight(item.width, asset),
  }
}

export function generatedCardHeight(width: number, image: { width: number; height: number }) {
  return Math.min(8000, Math.max(80, Math.round((width * image.height) / image.width)))
}

export function fitAspect(
  bounds: Pick<BoardElement, 'x' | 'y' | 'width' | 'height'>,
  ratio?: number,
) {
  if (!ratio) {
    return bounds
  }
  const width = Math.min(bounds.width, bounds.height * ratio)
  return { x: bounds.x, y: bounds.y, width, height: width / ratio }
}
