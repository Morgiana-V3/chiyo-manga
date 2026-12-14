import {
  allBoardItems,
  findCanvasBoard,
  isGenerationCard,
  naiV5RecipeSchema,
  panelInkStyle,
  type BoardElement,
  type NaiV5Card,
} from '../../../shared/board'
import { defaultBinding } from '../../../shared/book-spreads'
import { visiblePrintLayers, isLayerLocked } from '../../../shared/layers'
import type { Layer, Page, Project } from '../../../shared/model'
import {
  layerPaperPoint,
  localPoint,
  panelVertices,
  visibleLocalBounds,
  type Point,
} from '../../../shared/panel-geometry'
import { readingPanels } from '../../../shared/panel-order'
import { pasteOffset } from './geometry'

// All presets stay within one 1024² canvas, with dimensions divisible by 64.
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
export function panelShotSize(panel: Layer) {
  const { width, height } = visibleLocalBounds(panel)
  const ratio = Math.max(width, height) / Math.max(1, Math.min(width, height))
  const cost = ([w, h]: number[]) => Math.abs(Math.log(w / h / ratio))
  const [w, h] = landscape.reduce((best, next) => (cost(next) < cost(best) ? next : best))
  return width >= height ? { width: w, height: h } : { width: h, height: w }
}

export function linkedPanelShot(items: BoardElement[], pageId: string, panelId: string) {
  return [...items]
    .reverse()
    .find(
      (item): item is NaiV5Card =>
        item.kind === 'nai-v5' &&
        item.targetPanel?.pageId === pageId &&
        item.targetPanel.panelId === panelId,
    )
}

// A page may live on the manuscript board while its shot cards are organised by
// chapter elsewhere. Keep the owner with every card so edits reach the right board.
export function panelShotChoices(
  project: Project,
  page: Page,
  panelId: string,
  activeBoardId?: string,
) {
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

export function emptyShotPanels(project: Project, page: Page, items: BoardElement[] = []) {
  const occupied = new Set<string>()
  for (const item of [...allBoardItems(project), ...items]) {
    if (isGenerationCard(item) && item.targetPanel?.pageId === page.id)
      occupied.add(item.targetPanel.panelId)
  }
  for (const layer of visiblePrintLayers(page)) {
    if (layer.parentId && (layer.kind === 'image' || layer.kind === 'stroke'))
      occupied.add(layer.parentId)
  }
  return readingPanels(page, (project.binding ?? defaultBinding).direction).filter(
    (panel) => !occupied.has(panel.id) && !isLayerLocked(page.layers, panel),
  )
}

function shotRecipe(project: Project, panel: Layer) {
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

// Caller chooses one panel or supplies the empty panels in reading order. No
// generation is enqueued and no existing recipe is changed by this operation.
export function planPanelShots(
  project: Project,
  boardId: string | undefined,
  itemId: string,
  panels: Layer[],
): NaiV5Card[] {
  if (!panels.length) return []
  const board = findCanvasBoard(project, boardId)
  const source = board?.items.find((item) => item.id === itemId)
  if (!board || source?.kind !== 'page' || source.locked) return []
  const page = project.pages.find((p) => p.id === source.pageId)
  if (!page) return []
  const order = readingPanels(page, (project.binding ?? defaultBinding).direction)
  const ranks = new Map(order.map((l, i) => [l.id, i + 1]))
  if (panels.some((p) => !ranks.has(p.id) || isLayerLocked(page.layers, p))) return []
  const rtl = (project.binding ?? defaultBinding).direction === 'rtl'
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
      x: rtl ? source.x - offset - width : source.x + source.width + offset,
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
  // Leave space for node titles when the nearest free row is below a group.
  const occupied = [...board.items, ...(board.groups ?? [])].map((item) => ({
    x: item.x - 30,
    y: item.y - 60,
    width: item.width + 60,
    height: item.height + 120,
  }))
  const { offsetX, offsetY } = pasteOffset(cards, occupied, 0, 0)
  return cards.map((item) => ({ ...item, x: item.x + offsetX, y: item.y + offsetY }))
}

// Mirror the centered "slice" transform used when adopting a result. These
// shapes only appear in the editor and are never part of the model request.
export function panelPositionGuide(page: Page, panel: Layer, w: number, h: number) {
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
