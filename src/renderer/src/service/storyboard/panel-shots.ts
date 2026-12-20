/** 将画格与可用镜头对应，计算取景尺寸、绑定方案及未关联的画格。 */
import {
  allBoardItems,
  findCanvasBoard,
  isGenerationCard,
  naiV5RecipeSchema,
  panelInkStyle,
  type BoardElement,
  type NaiV5Card,
} from '@/shared/board/element'
import { defaultBinding } from '@/shared/book/book-spreads'
import { visiblePrintLayers, isLayerLocked } from '@/shared/layer/layers'
import type { Layer, Page, Project } from '@/shared/model'
import {
  layerPaperPoint,
  localPoint,
  panelVertices,
  visibleLocalBounds,
  type Point,
} from '@/shared/panel/panel-geometry'
import { readingPanels } from '@/shared/panel/panel-order'
import { pasteOffset } from '@/renderer/src/service/board'

// 各预设控制在 1024 的平方像素内，宽高均为 64 的倍数。
const landscape = [
  [1024, 1024],
  [1088, 960],
  [1152, 896],
  [1216, 832],
  [1280, 768],
  [1344, 768],
  [1408, 704],
  [1472, 704],
  [1536, 640],
  [1600, 640],
  [1664, 576],
  [1792, 576],
  [1856, 512],
  [2048, 512],
]

/**
 * 按画格可见宽高比选择合适的生图尺寸。
 * @example panelShotSize(panel)
 */
export const panelShotSize = (panel: Layer) => {
  const { width, height } = visibleLocalBounds(panel)
  const ratio = Math.max(width, height) / Math.max(1, Math.min(width, height))
  const cost = ([w, h]: number[]) => Math.abs(Math.log(w / h / ratio))
  const [w, h] = landscape.reduce((best, next) => (cost(next) < cost(best) ? next : best))
  return width >= height ? { width: w, height: h } : { width: h, height: w }
}

/**
 * 从画布列表末尾查找关联该画格的 V5 卡片，找不到时返回 undefined。
 * @example const card = linkedPanelShot(items, page.id, panel.id)
 */
export const linkedPanelShot = (items: BoardElement[], pageId: string, panelId: string) => {
  return [...items]
    .reverse()
    .find(
      (item): item is NaiV5Card =>
        item.kind === 'nai-v5' &&
        item.targetPanel?.pageId === pageId &&
        item.targetPanel.panelId === panelId,
    )
}

// 画页和镜头可能分散到不同章节画布。每张卡片要带所属画布，才能把修改送到正确位置。
/**
 * 列出各画布上与指定画格关联的生图卡片。
 * @example panelShotChoices({ project, page, panelId: panel.id, activeBoardId })
 */
export const panelShotChoices = ({
  project,
  page,
  panelId,
  activeBoardId,
}: {
  project: Project
  page: Page
  panelId: string
  activeBoardId?: string
}) => {
  const adopted = new Set(
    page.layers
      .filter((l) => l.kind === 'image' && !l.imageMask && l.parentId === panelId)
      .map((l) => l.assetId),
  )
  const matches = (items: BoardElement[], boardId: string | undefined, name: string) =>
    items
      .flatMap((card) => {
        if (
          card.kind !== 'nai-v5' ||
          card.targetPanel?.pageId !== page.id ||
          card.targetPanel.panelId !== panelId
        )
          return []
        const result = card.displayedAssetId ?? card.runAssetIds.at(-1)
        return [{ card, boardId, name, adopted: !!result && adopted.has(result) }]
      })
      .reverse()
  return [
    ...matches(project.board?.items ?? [], undefined, project.board?.name || '画布 1'),
    ...(project.boards ?? []).flatMap((board) => matches(board.items, board.id, board.name)),
  ].sort(
    (a, b) =>
      Number(b.boardId === activeBoardId) - Number(a.boardId === activeBoardId) ||
      Number(b.adopted) - Number(a.adopted),
  )
}

/**
 * 筛出仍需安排生图卡片的画格。
 * @example emptyShotPanels(project, page, items)
 */
export const emptyShotPanels = (project: Project, page: Page, items: BoardElement[] = []) => {
  const occupied = new Set<string>()
  for (const item of [...allBoardItems(project), ...items]) {
    if (isGenerationCard(item) && item.targetPanel?.pageId === page.id) {
      occupied.add(item.targetPanel.panelId)
    }
  }
  for (const layer of visiblePrintLayers(page)) {
    if (layer.parentId && (layer.kind === 'image' || layer.kind === 'stroke')) {
      occupied.add(layer.parentId)
    }
  }
  return readingPanels(page, (project.binding ?? defaultBinding).direction).filter(
    (panel) => !occupied.has(panel.id) && !isLayerLocked(page.layers, panel),
  )
}

const shotRecipe = (project: Project, panel: Layer) => {
  const references = [...new Set(panel.referenceIds)].flatMap((id) => {
    const asset = project.assets.find((asset) => asset.id === id)
    if (!asset || !['character', 'outfit', 'style'].includes(asset.kind)) return []
    return [
      {
        assetId: id,
        role: asset.kind,
        strength: asset.kind === 'style' ? 0.8 : 1,
        ...(asset.kind === 'character' ? { preferSameOutfit: true } : {}),
      },
    ]
  })
  return naiV5RecipeSchema.parse({
    ...panelShotSize(panel),
    seriesPrompt: panelInkStyle,
    prompt: panel.prompt.trim(),
    negative:
      'color, colored illustration, noise, grain, blurry, watermark, text, speech bubble, comic panels',
    references: references.slice(0, 6),
  })
}

// 调用方指定单格或按读序传入空格。这里只建立配方，不提交生图任务，也不改动原配方。
/**
 * 为选定画格规划一组与构图关联的 V5 卡片。
 * @example planPanelShots({ project, boardId, itemId, panels })
 */
export const planPanelShots = ({
  project,
  boardId,
  itemId,
  panels,
}: {
  project: Project
  boardId: string | undefined
  itemId: string
  panels: Layer[]
}): NaiV5Card[] => {
  if (!panels.length) return []
  const board = findCanvasBoard(project, boardId)
  const source = board?.items.find((item) => item.id === itemId)
  if (!board || source?.kind !== 'page' || source.locked) return []
  const page = project.pages.find((p) => p.id === source.pageId)
  if (!page) return []
  const order = readingPanels(page, (project.binding ?? defaultBinding).direction)
  const ranks = new Map(order.map((l, i) => [l.id, i + 1]))
  if (panels.some((p) => !ranks.has(p.id) || isLayerLocked(page.layers, p))) return []
  const isRtl = (project.binding ?? defaultBinding).direction === 'rtl'
  const columns = Math.min(4, Math.ceil(Math.sqrt(panels.length)))
  const top = Math.max(0, ...board.items.map((item) => item.z))
  const cards = panels.map((panel, i): NaiV5Card => {
    const recipe = shotRecipe(project, panel)
    const width = Math.min(320, Math.floor((464 * recipe.width) / recipe.height))
    const height = Math.max(220, Math.round((width * recipe.height) / recipe.width))
    const offset = 86 + (i % columns) * 386
    return {
      id: crypto.randomUUID(),
      kind: 'nai-v5',
      title: (page.name + ' · 第 ' + ranks.get(panel.id) + ' 格').slice(0, 200),
      x: isRtl ? source.x - offset - width : source.x + source.width + offset,
      y: source.y + Math.floor(i / columns) * 560,
      width,
      height,
      z: Math.min(100000, top + i + 1),
      targetPanel: { pageId: page.id, panelId: panel.id },
      recipe,
      runAssetIds: [],
      status: 'idle',
    }
  })
  // 最近空位在编组下方时，留出节点标题的高度。
  const occupied = [...board.items, ...(board.groups ?? [])].map((item) => ({
    x: item.x - 30,
    y: item.y - 60,
    width: item.width + 60,
    height: item.height + 120,
  }))
  const { offsetX, offsetY } = pasteOffset({ entries: cards, existing: occupied, dx: 0, dy: 0 })
  return cards.map((item) => ({ ...item, x: item.x + offsetX, y: item.y + offsetY }))
}

// 辅助轮廓沿用采用返图时的居中裁满变换，仅供编辑器显示，不进入模型请求。
/**
 * 将画格可见范围换算成目标图片上的构图参考位置。
 * @example panelPositionGuide({ page, panel, width, height })
 */
export const panelPositionGuide = ({
  page,
  panel,
  width: w,
  height: h,
}: {
  page: Page
  panel: Layer
  width: number
  height: number
}) => {
  const b = visibleLocalBounds(panel)
  if (!w || !h || !b.width || !b.height) return
  const scale = Math.max(b.width / w, b.height / h)
  const toImage = ([x, y]: Point): Point => [
    w / 2 + (x - b.minX - b.width / 2) / scale,
    h / 2 + (y - b.minY - b.height / 2) / scale,
  ]
  const outline = panelVertices(panel).map(([x, y]) => toImage([x * panel.width, y * panel.height]))
  const labels = visiblePrintLayers(page)
    .filter(
      (l) =>
        (l.kind === 'balloon' || l.kind === 'text') && (!l.parentId || l.parentId === panel.id),
    )
    .map((l) =>
      panelVertices(l).map(([x, y]) =>
        toImage(localPoint(panel, layerPaperPoint(l, [l.width * x, l.height * y]))),
      ),
    )
    .filter(
      (ring) =>
        ring.some(([x]) => x > 0) &&
        ring.some(([x]) => x < w) &&
        ring.some(([, y]) => y > 0) &&
        ring.some(([, y]) => y < h),
    )
  return { outline, labels }
}
