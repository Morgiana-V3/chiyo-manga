import { z } from 'zod'
import type { Project } from './model'

const id = z.string().uuid()
const unit = z.number().min(0).max(1)
const resolution = z.number().int().min(64).max(2048).multipleOf(64)
export const naiV5ReferenceSchema = z.object({
  assetId: id,
  viewId: id.optional(),
  role: z.enum(['character', 'outfit', 'style']),
  strength: z.number().min(0.01).max(5).default(1),
  preferSameOutfit: z.boolean().optional(),
})
export const naiV5SubjectSchema = z.object({
  prompt: z.string().trim().min(1).max(3000),
  negative: z.string().max(2000).default(''),
  center: z.tuple([unit, unit]).optional(),
})
export const naiV5RecipeSchema = z.object({
  model: z
    .enum(['nai-diffusion-5-full', 'nai-diffusion-5-curated'])
    .default('nai-diffusion-5-full'),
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
  references: z.array(naiV5ReferenceSchema).max(6).default([]),
  subjects: z.array(naiV5SubjectSchema).max(22).default([]),
})
export type NaiV5Recipe = z.infer<typeof naiV5RecipeSchema>
export type NaiV5Reference = z.infer<typeof naiV5ReferenceSchema>
export type NaiV5Subject = z.infer<typeof naiV5SubjectSchema>

export const boardCoordinate = z.number().min(-50000).max(50000)
const size = z.number().min(80).max(8000)
const editable = {
  x: boardCoordinate,
  y: boardCoordinate,
  width: size,
  height: size,
  z: z.number().int().min(0).max(100000),
  title: z.string().max(200),
}
const common = { ...editable, id, z: editable.z.default(0), title: editable.title.optional() }
const boardText = z.string().max(4000)
export const boardPlacementSchema = z.object({ ...common, boardId: id.optional() })
export const boardItemSchema = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('page'), pageId: id }),
  z.object({ ...common, kind: z.literal('image'), assetId: id, viewId: id.optional() }),
  z.object({ ...common, kind: z.literal('text'), text: boardText }),
  z.object({
    ...common,
    kind: z.literal('nai-v5'),
    recipe: naiV5RecipeSchema,
    runAssetIds: z.array(id).max(50).default([]),
    displayedAssetId: id.optional(),
    status: z.enum(['idle', 'queued', 'running', 'failed']).default('idle'),
    errorMessage: z.string().max(1000).optional(),
  }),
])
export const boardItemPatchSchema = z
  .strictObject({
    ...editable,
    recipe: naiV5RecipeSchema,
    displayedAssetId: id,
    viewId: id,
    text: boardText,
  })
  .partial()
export const boardNameSchema = z.string().trim().min(1).max(100)
export const boardSchema = z.object({
  name: boardNameSchema.optional(),
  items: z.array(boardItemSchema).max(300).default([]),
})
export const namedBoardSchema = boardSchema.extend({ id, name: boardNameSchema })
export type Board = z.infer<typeof boardSchema>
export type BoardItem = z.infer<typeof boardItemSchema>
export type NaiV5Card = Extract<BoardItem, { kind: 'nai-v5' }>

export function estimateNaiV5Anlas(recipe: NaiV5Recipe) {
  const referenceCount = recipe.references.length
  return { referenceCost: referenceCount * 5, referenceCount }
}

export function findBoard(project: Project, boardId?: string): Board | undefined {
  return boardId ? project.boards?.find((board) => board.id === boardId) : project.board
}

export function allBoards(project: Project): Board[] {
  return [...(project.board ? [project.board] : []), ...(project.boards ?? [])]
}

export function allBoardItems(project: Project): BoardItem[] {
  return allBoards(project).flatMap((board) => board.items)
}

export function findNaiV5Card(project: Project, id: string) {
  return allBoardItems(project).find(
    (item): item is NaiV5Card => item.id === id && item.kind === 'nai-v5',
  )
}

export function validateBoard(project: Project) {
  const boards = project.boards ?? []
  if (new Set(boards.map((board) => board.id)).size !== boards.length) {
    throw new Error('画布编号重复')
  }
  const items = allBoardItems(project)
  if (!items.length) return
  const ids = new Set<string>()
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  function checkAsset(id: string, viewId?: string) {
    const asset = assets.get(id)
    if (!asset || (viewId && !asset.referenceViews?.some((view) => view.id === viewId)))
      throw new Error('工作板引用的素材或局部取景不存在')
  }
  for (const item of items) {
    if (ids.has(item.id)) throw new Error('工作板卡片编号重复')
    ids.add(item.id)
    if (item.kind === 'page' && !project.pages.some((p) => p.id === item.pageId))
      throw new Error('工作板引用的页面不存在')
    if (item.kind === 'image') checkAsset(item.assetId, item.viewId)
    if (item.kind === 'nai-v5') {
      for (const ref of item.recipe.references) checkAsset(ref.assetId, ref.viewId)
      for (const id of item.runAssetIds) checkAsset(id)
      if (item.displayedAssetId) checkAsset(item.displayedAssetId)
    }
  }
}
