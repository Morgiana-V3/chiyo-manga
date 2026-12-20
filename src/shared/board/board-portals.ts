/** 解析跨画布联动的来源、目标和显示名称，处理关联节点缺失或变化。 */
import type { Board, BoardElement } from '@/shared/schema/board'
import type { Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'

import { findCanvasBoard, outputAsset } from './element'

export type Portal = Extract<BoardElement, { kind: 'portal' }>
export type PortalTarget = Portal['target']
export type PortalSource = Exclude<BoardElement, Portal>

/**
 * 取得节点显示名，优先使用作者填写的标题。
 * @example nodeName(project, item)
 */
export const nodeName = (project: Project, item: PortalSource) => {
  if (item.title) return item.title
  if (item.kind === 'blocking') return '站位图'
  if (item.kind === 'camera') return '3D 镜头'
  if (item.kind === 'review') return '验收单'
  if (item.kind === 'page') return project.pages.find((p) => p.id === item.pageId)?.name ?? '漫画页'
  if (item.kind === 'text') return item.text.trim().slice(0, 42) || '文字'
  if (item.kind === 'image')
    return project.assets.find((a) => a.id === item.assetId)?.name ?? '图片'
  return item.kind === 'nai-v5' ? 'V5 生图' : 'GPT 生图'
}

/**
 * 解析跨画布链接的目标和预览来源，目标失效时返回 undefined。
 * @example resolvePortal(project, target)
 */
export const resolvePortal = (project: Project, target: PortalTarget) => {
  const board =
    findCanvasBoard(project, target.boardId) ??
    (!target.boardId ? ({ items: [] } as Board) : undefined)
  if (!board) return
  const items = board.items.filter((i): i is PortalSource => i.kind !== 'portal')
  const item = target.itemId
    ? items.find((i) => i.id === target.itemId)
    : (items.find((i) => i.kind === 'page' && i.pageId === board.homePageId) ??
      items.find(
        (i) =>
          i.kind === 'page' && project.pages.some((p) => p.id === i.pageId && p.adopted !== false),
      ) ??
      items.find((i) => outputAsset(i)) ??
      items[0])
  if (!item && target.itemId) return
  const assetId = item && outputAsset(item)
  const asset = assetId ? project.assets.find((a) => a.id === assetId) : undefined
  return {
    board,
    item,
    asset,
    viewId: item?.kind === 'image' ? item.viewId : undefined,
    page: item?.kind === 'page' ? project.pages.find((p) => p.id === item.pageId) : undefined,
    boardName: board.name ?? '画布 1',
    name: item && target.itemId ? nodeName(project, item) : (board.name ?? '画布 1'),
  }
}

/**
 * 检查画布链接是否有效，拒绝指向当前画布或已移除的目标。
 * @example checkPortalTarget(project, board, target)
 */
export const checkPortalTarget = (project: Project, board: Board, target: PortalTarget) => {
  const resolved = resolvePortal(project, target)
  if (!resolved) {
    throw new UserIssue('联动的画布或节点已移除，请重新选择')
  }
  if (resolved.board === board) {
    throw new UserIssue('请选择另一张画布')
  }
}

type PortalSourceInfo = ReturnType<typeof resolvePortal>
type Size = Pick<BoardElement, 'width' | 'height'>

// 联动节点包含一个单位的外框、等宽内衬和内部标题，尺寸使用画布单位以跟随画面缩放。
export const portalInset = 8
export const portalCaption = 28
const edges = 2 * (1 + portalInset)
export const portalFrame = { width: edges, height: edges + portalCaption }

/**
 * 根据链接目标选择可用的预览内容。
 * @example portalMedia(source)
 */
export const portalMedia = (source: PortalSourceInfo) => {
  if (source?.item?.kind === 'blocking') return source.item
  if (source?.item?.kind === 'camera') return source.item
  const { page, asset, viewId } = source ?? {}
  const crop = viewId ? asset?.referenceViews?.find((view) => view.id === viewId) : undefined
  return page ?? crop ?? asset
}

// 旧卡片和实时来源都适配已保存的外框，画布、吸附与编组共用计算结果，避免为预览改写文档。
/**
 * 将链接预览按比例适配到指定区域。
 * @example fitPortalBounds(box, media)
 */
export const fitPortalBounds = (
  box: Pick<BoardElement, 'x' | 'y' | 'width' | 'height'>,
  media?: Size,
) => {
  if (!media?.width || !media.height) return box
  const scale = Math.min(
    (box.width - portalFrame.width) / media.width,
    (box.height - portalFrame.height) / media.height,
  )
  return {
    x: box.x,
    y: box.y,
    width: Math.max(80, Math.min(box.width, media.width * scale + portalFrame.width)),
    height: Math.max(80, Math.min(box.height, media.height * scale + portalFrame.height)),
  }
}

/**
 * 根据来源内容和目标宽度计算链接卡片的显示尺寸。
 * @example portalCardSize(source, width)
 */
export const portalCardSize = (source: PortalSourceInfo, width = 260) => {
  const media = portalMedia(source)
  if (!media) return { width, height: 140 }
  const fitted = fitPortalBounds({ x: 0, y: 0, width, height: Math.min(8000, width * 2) }, media)
  return { width: fitted.width, height: fitted.height }
}
