/** 组织 V5 卡片上的配方、参考图和生成状态，推导界面可用的素材与编辑选项。 */
import {
  outputAsset,
  type BoardElement,
  type GenerationCard,
  type NaiV5Reference,
} from '@/shared/board/element'
import type { Asset } from '@/shared/model'

export { outputAsset }
export const configTabs = {
  prompt: '提示词',
  camera: '分镜',
  positions: '角色站位',
  references: '底图与参考',
  params: '生图参数',
} as const
export type V5ConfigTab = keyof typeof configTabs
export const nodeSize = { width: 320, height: 380 }
export const roleLabels = { character: '人物', outfit: '服装', style: '画风' }

/**
 * 判断图片卡片是否处于生成任务中。
 * @example isGenerating(card)
 */
export const isGenerating = (card: GenerationCard) => {
  return card.status === 'queued' || card.status === 'running'
}

/**
 * 将卡片任务状态和已有结果转换为显示文字。
 * @example statusLabel(card)
 */
export const statusLabel = (card: GenerationCard) => {
  if (card.status === 'idle') {
    return outputAsset(card) ? '已生成' : '待生成'
  }
  return { queued: '排队中', running: '生成中', failed: '生成失败' }[card.status]
}

/**
 * 根据素材和可选的局部取景创建默认参考设置。
 * @example defaultReference(asset, viewId)
 */
export const defaultReference = (
  asset: Pick<Asset, 'id' | 'kind'>,
  viewId?: string,
): NaiV5Reference => {
  const role = asset.kind === 'outfit' || asset.kind === 'style' ? asset.kind : 'character'
  return {
    assetId: asset.id,
    viewId,
    role,
    strength: role === 'style' ? 0.8 : 1,
    ...(role === 'character' ? { preferSameOutfit: true } : {}),
  }
}

/**
 * 判断画布节点是否对应同一素材和取景。
 * @example matchesReference(item, reference)
 */
export const matchesReference = (
  item: BoardElement,
  reference: Pick<NaiV5Reference, 'assetId' | 'viewId'>,
) => {
  const viewId = item.kind === 'image' ? item.viewId : undefined
  return outputAsset(item) === reference.assetId && viewId === reference.viewId
}

// 旧工程只记录参考素材与裁切范围，优先选用最近的匹配结果。
/**
 * 查找参考图来源节点，有匹配的首选节点时优先使用。
 * @example referenceSource({ items, target, reference, preferredId })
 */
export const referenceSource = ({
  items,
  target,
  reference,
  preferredId,
}: {
  items: BoardElement[]
  target: GenerationCard
  reference: Pick<NaiV5Reference, 'assetId' | 'viewId' | 'sourceCardId'>
  preferredId?: string
}) => {
  if (reference.sourceCardId)
    return items.find((item) => item.id === reference.sourceCardId && item.id !== target.id)
  const preferred = items.find(
    (item) => item.id === preferredId && item.id !== target.id && matchesReference(item, reference),
  )
  if (preferred) return preferred
  let source: BoardElement | undefined
  let distance = Infinity
  for (const item of items) {
    if (item.id !== target.id && matchesReference(item, reference)) {
      const gap = Math.hypot(
        item.x + item.width - target.x,
        item.y + item.height / 2 - target.y - target.height / 2,
      )
      if (gap < distance || (gap === distance && source && item.id < source.id)) {
        source = item
        distance = gap
      }
    }
  }
  return source
}

export { subjectColor } from '@/shared/blocking/scene-orientation'

/**
 * 将角色中心位置转换为构图位置提示。
 * @example subjectPosition(center)
 */
export const subjectPosition = (center?: [number, number]) => {
  return center
    ? center.map((v, i) => (i ? 'Y ' : 'X ') + Math.round(v * 100) + '%').join('  ·  ')
    : '自动'
}
