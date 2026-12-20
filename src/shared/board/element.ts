/** 组织画布节点与配方的公共规则，推导参考、生成状态、节点尺寸和镜头关联。 */
import type { BlockingLayout, BlockingLink } from '@/shared/schema/blocking'
import {
  type NaiV5Recipe,
  naiV5RecipeSchema,
  type BoardElement,
  type GenerationCard,
  type GptImageCard,
  type Board,
  type CameraCard,
  type BlockingCard,
  type NaiV5Card,
} from '@/shared/schema/board'
import type { Layer, Page, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { emptyBalloonInstruction } from '@/shared/lettering/empty-balloon'
import { cameraInstruction } from '@/shared/camera/shot-camera'
import { cameraSetup, type CameraScene } from '@/shared/camera/camera-stage'
import { bindStage, unpackStage } from '@/shared/stage/stage-model'

// 下一镜沿用人物和画风，只有匹配镜头明确要求时才保留人物位置。
/**
 * 从上一格生成下一格的配方，可选择保留角色位置。
 * @example nextShotRecipe({ source, isPositionPreserved: true })
 */
export const nextShotRecipe = ({
  source,
  isPositionPreserved = false,
}: {
  source: NaiV5Recipe
  isPositionPreserved?: boolean
}) => {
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
    subjects: isPositionPreserved
      ? subjects
      : subjects.map(({ prompt, negative }) => ({ prompt, negative })),
    ...(isPositionPreserved && source.plane ? { plane: source.plane } : {}),
    ...(isPositionPreserved && source.camera ? { camera: source.camera } : {}),
    prompt: '',
  })
}

export const panelInkStyle =
  'monochrome, greyscale, manga, clean ink lineart, solid blacks, white paper, sparse screentone, single scene'

// 预建画格只有画风。缺少内容时点击生成应先打开编辑器，避免误发付费请求。
/**
 * 判断当前配方是否仍缺少本格画面描述。
 * @example needsPanelDescription(recipe)
 */
export const needsPanelDescription = (recipe: NaiV5Recipe) => {
  return (
    recipe.seriesPrompt?.trim() === panelInkStyle &&
    !recipe.prompt.trim() &&
    !recipe.img2img &&
    !recipe.subjects.some((actor) => actor.prompt.trim())
  )
}

/**
 * 组合系列提示、镜头方向、本格内容和空白气泡要求。
 * @example const prompt = shotPrompt(card.recipe)
 */
export const shotPrompt = ({ seriesPrompt, prompt, camera, emptyBalloon }: NaiV5Recipe) => {
  const direction = cameraInstruction(camera)
  if (!seriesPrompt?.trim() && !direction && !emptyBalloon) return prompt
  return [seriesPrompt, direction, prompt, emptyBalloonInstruction(emptyBalloon)]
    .filter((text) => text?.trim())
    .join('\n\n')
}

/**
 * 将节点尺寸取整并限制在 80 到 8000 之间。
 * @example limitSize(value)
 */
export const limitSize = (value: number): number => {
  return Math.max(80, Math.min(8000, Math.round(value)))
}

/**
 * 根据画面原始宽高计算构图节点的显示尺寸。
 * @example compositionSize(width, height)
 */
export const compositionSize = (width: number, height: number) => {
  const scale = Math.min(440 / width, 530 / height)
  return { width: limitSize(width * scale), height: limitSize(height * scale) }
}

export const lensSize = { width: 384, height: 264 }
export const blockingSize = { width: 360, height: 360 }

/**
 * 检查所选节点的可删除性，区分允许移除和受限制的项目。
 * @example boardRemovalPlan(items, ids)
 */
export const boardRemovalPlan = (items: BoardElement[], ids: string[]) => {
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

/**
 * 按节点类别整理画布列表。
 * @example groupBoardElements(items)
 */
export const groupBoardElements = <T extends { kind: BoardElement['kind']; pageIndex?: number }>(
  items: T[],
) => {
  return (Object.keys(groupNames) as (keyof typeof groupNames)[]).map((kind) => {
    const rows = items.filter((item) => item.kind === kind)
    if (kind === 'page') {
      rows.sort((a, b) => (a.pageIndex ?? Infinity) - (b.pageIndex ?? Infinity))
    }
    return { kind, label: groupNames[kind], rows }
  })
}

/**
 * 判断节点是否为支持生图的卡片，并收窄类型。
 * @example isGenerationCard(item)
 */
export const isGenerationCard = (item: BoardElement): item is GenerationCard => {
  return item.kind === 'nai-v5' || item.kind === 'gpt-image'
}

/**
 * 判断节点是否可以承载批注，并收窄类型。
 * @example isAnnotationCard(item)
 */
export const isAnnotationCard = (
  item: BoardElement,
): item is Extract<BoardElement, { kind: 'image' | 'nai-v5' | 'gpt-image' }> => {
  return item.kind === 'image' || isGenerationCard(item)
}

/**
 * 读取输出素材，生图卡未指定展示图时回退到最近一次生成图，无结果时返回 undefined。
 * @example const assetId = outputAsset(generationCard)
 */
export const outputAsset = (item: BoardElement) => {
  return isGenerationCard(item)
    ? (item.displayedAssetId ?? item.runAssetIds.at(-1))
    : cardImageId(item)
}

/**
 * 查找生图卡关联的页面和画格，关联不完整时返回 undefined。
 * @example findTargetPanel(project, target)
 */
export const findTargetPanel = (project: Project, target?: GenerationCard['targetPanel']) => {
  if (!target) return
  const page = project.pages.find((entry) => entry.id === target.pageId)
  const panel = page?.layers.find((entry) => entry.id === target.panelId && entry.kind === 'panel')
  if (page && panel) return { page, panel }
}

/**
 * 读取当前显示图，未指定时返回 undefined，允许回退到最近生成图的调用可使用 outputAsset。
 * @example const shown = cardImageId(generationCard)
 */
export const cardImageId = (item: BoardElement) => {
  if (item.kind === 'image') return item.assetId
  if (isGenerationCard(item)) return item.displayedAssetId
}

/**
 * 列出可以承载批注的页面和画布卡片。
 * @example annotationOwners(project)
 */
export const annotationOwners = (project: Project) => {
  return [...project.pages, ...allBoardItems(project).filter(isAnnotationCard)]
}

/**
 * 按归属对象和批注标识查找批注，未找到时返回 undefined。
 * @example ownerAnnotation(project, ownerId, id)
 */
export const ownerAnnotation = (project: Project, ownerId: string, id: string) => {
  return annotationOwners(project)
    .find((o) => o.id === ownerId)
    ?.annotations?.find((a) => a.id === id)
}

/**
 * 在工程所有画布中查找 GPT 生图卡片，找不到时返回 undefined。
 * @example findGptImageCard(project, id)
 */
export const findGptImageCard = (project: Project, id: string) => {
  return allBoardItems(project).find(
    (item): item is GptImageCard => item.kind === 'gpt-image' && item.id === id,
  )
}

/**
 * 估算 V5 参考图数量及其额外 Anlas 开销，结果只包含参考图费用。
 * @example estimateNaiV5Anlas(recipe)
 */
export const estimateNaiV5Anlas = (recipe: NaiV5Recipe) => {
  const referenceCount = recipe.references.length
  return { referenceCost: referenceCount * 5, referenceCount }
}

/**
 * 读取含全部节点的实际画布，省略标识时读默认画布，找不到时返回 undefined。
 * @example const home = findCanvasBoard(project)
 */
export const findCanvasBoard = (project: Project, boardId?: string): Board | undefined => {
  return boardId ? project.boards?.find((board) => board.id === boardId) : project.board
}

// 保留助手读取画布的字段约定。编辑与保存通过 findCanvasBoard 获取包含全部节点的实时画布。
export type BoardItem = Extract<BoardElement, { kind: 'page' | 'image' | 'text' | 'nai-v5' }>
type LegacyItem =
  | Exclude<BoardItem, { kind: 'image' }>
  | (Extract<BoardItem, { kind: 'image' }> & { assetId: string })
type LegacyBoard = Omit<Board, 'items'> & { items: LegacyItem[] }
const isLegacyItem = (item: BoardElement): item is LegacyItem => {
  return (
    item.kind !== 'blocking' &&
    item.kind !== 'camera' &&
    item.kind !== 'review' &&
    item.kind !== 'portal' &&
    item.kind !== 'gpt-image' &&
    (item.kind !== 'image' || !!item.assetId)
  )
}
const supportsOriginalItems = (board: Board): board is LegacyBoard => {
  return board.items.every(isLegacyItem)
}

/**
 * 读取旧版助理支持的画布节点子集，编辑完整画布时使用 findCanvasBoard。
 * @example findBoard(project, boardId)
 */
export const findBoard = (project: Project, boardId?: string): LegacyBoard | undefined => {
  const board = findCanvasBoard(project, boardId)
  if (!board || supportsOriginalItems(board)) {
    return board
  }
  return {
    ...board,
    items: board.items.filter(isLegacyItem),
  }
}

/**
 * 汇集工程中的默认画布和其他画布。
 * @example allBoards(project)
 */
export const allBoards = (project: Project): Board[] => {
  return [...(project.board ? [project.board] : []), ...(project.boards ?? [])]
}

/**
 * 按画布顺序列出工程内全部节点。
 * @example allBoardItems(project)
 */
export const allBoardItems = (project: Project): BoardElement[] => {
  return allBoards(project).flatMap((board) => board.items)
}

/**
 * 解析镜头卡片所用的场景，可提供临时布局参与预览。
 * @example cameraScene(project, card, preview)
 */
export const cameraScene = (
  project: Project,
  card: CameraCard,
  preview?: BlockingLayout,
): CameraScene => {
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

/**
 * 解析站位引用或固定快照，补齐工程中的三维场景资料。
 * @example const layout = resolveBlocking(project, card.blocking)
 */
export const resolveBlocking = (
  project: Project,
  link?: BlockingLink,
): BlockingLayout | undefined => {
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

// 依据实际渲染配置判断机位是否相同，忽略卡片坐标与等效镜头编号。场景几何由内容摘要标识。
/**
 * 解析分镜格所连接的镜头和取景信息。
 * @example const view = storyboardView(project, page, panel)
 */
export const storyboardView = (project: Project, page: Page, layer: Layer) => {
  const shot = layer.storyboardShot
  if (!page.storyboard || !shot) return
  return {
    subjectsOnly: !!shot.subjectsOnly,
    scene: resolveBlocking(project, { sourceCardId: shot.cameraId }),
  }
}

// 每份站位图持有独立布局。多个延续镜头可指向同一前镜，关联时保留各自当前的布局。
/**
 * 判断新的站位引用是否会产生循环依赖。
 * @example blockingCycle(plans, id, sourceId)
 */
export const blockingCycle = (
  plans: ReadonlyMap<string, BlockingCard>,
  id: string,
  sourceId: string,
) => {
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

// 删除平面站位图时需要保留镜头的绘制条件，避免下次渲染发生意外变化。
/**
 * 把仍在使用的已移除站位图转换为固定快照，保留原有镜头。
 * @example freezeRemovedBlocking(project, removed)
 */
export const freezeRemovedBlocking = (project: Project, removed: BoardElement[]) => {
  const layouts = new Map<string, BlockingLayout>(
    removed.filter((item) => item.kind === 'blocking').map((item) => [item.id, item.layout]),
  )
  // 删除画布时可能在同一动作中同时移除机位和输入来源。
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
  // 分镜格实时引用镜头。移除来源后保留原格框并清空画面，方便重新连接。
  for (const page of project.pages) {
    for (const layer of page.layers) {
      if (layer.storyboardShot && layouts.has(layer.storyboardShot.cameraId)) {
        delete layer.storyboardShot
      }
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

/**
 * 在工程所有画布中查找 V5 卡片，找不到时返回 undefined。
 * @example findNaiV5Card(project, id)
 */
export const findNaiV5Card = (project: Project, id: string) => {
  return allBoardItems(project).find(
    (item): item is NaiV5Card => item.id === id && item.kind === 'nai-v5',
  )
}

/**
 * 收集指定画布所引用的素材标识。
 * @example boardAssetIds(project, boardId)
 */
export const boardAssetIds = (project: Project, boardId?: string) => {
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
    if (isAnnotationCard(item)) {
      for (const a of item.annotations ?? []) {
        add(
          a.cardSource?.assetId,
          a.sourceSnapshotAssetId,
          a.adoptedAssetId,
          ...a.candidateAssetIds,
          ...a.references.map((r) => r.assetId),
        )
      }
    }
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

/**
 * 校验场景、节点、素材与画布连接的完整性，遇到非法关系时给出提示。
 * @example validateBoard(project)
 */
export const validateBoard = (project: Project) => {
  const models = new Set<string>()
  for (const model of project.stageModels ?? []) {
    if (models.has(model.id)) {
      throw new UserIssue('工程中存在重复的 3D 场景')
    }
    unpackStage(model)
    models.add(model.id)
  }
  for (const board of allBoards(project)) {
    if (!board.groups?.length) {
      continue
    }
    const available = new Set(board.items.map((item) => item.id))
    const ids = new Set<string>()
    for (const group of board.groups) {
      if (ids.has(group.id) || board.items.some((item) => item.id === group.id)) {
        throw new UserIssue('分组编号重复')
      }
      ids.add(group.id)
      for (const member of group.memberIds) {
        if (!available.delete(member)) {
          throw new UserIssue('画布分组成员不存在或重复')
        }
      }
    }
  }
  const boards = project.boards ?? []
  if (new Set(boards.map((board) => board.id)).size !== boards.length) {
    throw new UserIssue('画布编号重复')
  }
  const items = allBoardItems(project)
  const plans = new Map(
    items.filter((item) => item.kind === 'blocking').map((item) => [item.id, item]),
  )
  const cameras = new Set(items.filter((item) => item.kind === 'camera').map((item) => item.id))
  for (const page of project.pages) {
    for (const layer of page.layers) {
      if (!layer.storyboardShot) {
        continue
      }
      if (layer.kind !== 'panel') {
        throw new UserIssue('只有画格可以绑定分镜镜头')
      }
      if (!cameras.has(layer.storyboardShot.cameraId)) {
        throw new UserIssue('画格绑定的 3D 镜头不存在')
      }
    }
  }
  const ids = new Set<string>()
  const pageIds = new Set(project.pages.map((page) => page.id))
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  const checkAsset = (id: string, viewId?: string) => {
    const asset = assets.get(id)
    if (!asset || (viewId && !asset.referenceViews?.some((view) => view.id === viewId))) {
      throw new UserIssue('工作板引用的素材或局部取景不存在')
    }
  }
  for (const item of items) {
    if (ids.has(item.id)) {
      throw new UserIssue('工作板卡片编号重复')
    }
    ids.add(item.id)
    const plan = item.kind === 'blocking' ? item.previous : undefined
    const link = 'blocking' in item ? item.blocking : plan
    const snapshot = link && 'snapshot' in link ? link.snapshot : undefined
    for (const placement of [item.kind === 'blocking' && item.layout.stage, snapshot?.stage]) {
      if (placement && !models.has(placement.modelId)) {
        throw new UserIssue('站位图或固定快照仍在引用此 3D 场景')
      }
    }
    const input = item.kind === 'camera' ? item.blocking : plan
    if (input && 'snapshot' in input && input.snapshot.lens) {
      throw new UserIssue('站位图输入不能包含 3D 镜头')
    }
    if (
      item.kind === 'camera' &&
      item.blocking &&
      'sourceCardId' in item.blocking &&
      !plans.has(item.blocking.sourceCardId)
    ) {
      throw new UserIssue('3D 镜头需要连接已有的站位图')
    }
    if (item.kind === 'blocking' && item.previous && 'sourceCardId' in item.previous) {
      const source = item.previous.sourceCardId
      if (!plans.has(source)) {
        throw new UserIssue('上一格站位图不存在')
      }
      if (blockingCycle(plans, item.id, source)) {
        throw new UserIssue('站位图不能循环连接')
      }
    }
    if (isAnnotationCard(item) && item.annotations?.length) {
      if (
        pageIds.has(item.id) ||
        new Set(item.annotations.map((a) => a.id)).size !== item.annotations.length
      ) {
        throw new UserIssue('批注目标编号重复')
      }
      for (const a of item.annotations) {
        if (!a.cardSource || a.panelId) {
          throw new UserIssue('卡片批注缺少原图')
        }
        checkAsset(a.cardSource.assetId)
        for (const r of a.references) {
          checkAsset(r.assetId, r.viewId)
        }
        for (const id of [...a.candidateAssetIds, a.sourceSnapshotAssetId, a.adoptedAssetId]) {
          if (id) {
            checkAsset(id)
          }
        }
      }
    }
    if (item.kind === 'page' && !pageIds.has(item.pageId)) {
      throw new UserIssue('工作板引用的页面不存在')
    }
    if (item.kind === 'image') {
      if (item.assetId) {
        checkAsset(item.assetId, item.viewId)
      } else if (item.viewId) {
        throw new UserIssue('空图片容器不能引用局部取景')
      }
    }
    if (isGenerationCard(item)) {
      if (
        item.blocking &&
        'sourceCardId' in item.blocking &&
        !plans.has(item.blocking.sourceCardId) &&
        !cameras.has(item.blocking.sourceCardId)
      ) {
        throw new UserIssue('生图节点引用的站位图不存在')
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
          throw new UserIssue('显示的图片不属于此节点的生成版本')
        }
      }
    }
  }
}

/**
 * 生成将素材填入图片节点所需的属性修改。
 * @example boardImageFillPatch(item, asset)
 */
export const boardImageFillPatch = (
  item: Extract<BoardElement, { kind: 'image' }>,
  asset: { id: string; name: string; width: number; height: number },
) => {
  return {
    assetId: asset.id,
    title: !item.title || item.title === '图片' ? asset.name : item.title,
    height: generatedCardHeight(item.width, asset),
  }
}

/**
 * 按卡片宽度和生成图比例计算显示高度。
 * @example generatedCardHeight(width, image)
 */
export const generatedCardHeight = (width: number, image: { width: number; height: number }) => {
  return Math.min(8000, Math.max(80, Math.round((width * image.height) / image.width)))
}

/**
 * 在给定边界内按目标宽高比计算适配区域。
 * @example fitAspect(bounds, ratio)
 */
export const fitAspect = (
  bounds: Pick<BoardElement, 'x' | 'y' | 'width' | 'height'>,
  ratio?: number,
) => {
  if (!ratio) {
    return bounds
  }
  const width = Math.min(bounds.width, bounds.height * ratio)
  return { x: bounds.x, y: bounds.y, width, height: width / ratio }
}

export {
  naiV5RecipeSchema,
  type NaiV5Recipe,
  type NaiV5Reference,
  type NaiV5Subject,
  gptImageRecipeSchema,
  type GptImageReference,
  boardCoordinate,
  type BoardNote,
  boardItemSchema,
  type BoardGroup,
  boardSchema,
  type BoardElement,
  type NaiV5Card,
  type BlockingCard,
  type CameraCard,
  type GptImageCard,
  type GenerationCard,
} from '@/shared/schema/board'
