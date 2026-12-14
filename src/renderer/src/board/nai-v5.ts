import { outputAsset } from '../../../shared/board'
export { outputAsset }
import type { BoardElement, GenerationCard, NaiV5Reference } from '../../../shared/board'
import type { Asset } from '../../../shared/model'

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

export function isGenerating(card: GenerationCard) {
  return card.status === 'queued' || card.status === 'running'
}

export function statusLabel(card: GenerationCard) {
  if (card.status === 'idle') {
    return outputAsset(card) ? '已生成' : '待生成'
  }
  return { queued: '排队中', running: '生成中', failed: '生成失败' }[card.status]
}

export function defaultReference(
  asset: Pick<Asset, 'id' | 'kind'>,
  viewId?: string,
): NaiV5Reference {
  const role = asset.kind === 'outfit' || asset.kind === 'style' ? asset.kind : 'character'
  return {
    assetId: asset.id,
    viewId,
    role,
    strength: role === 'style' ? 0.8 : 1,
    ...(role === 'character' ? { preferSameOutfit: true } : {}),
  }
}

export function matchesReference(
  item: BoardElement,
  reference: Pick<NaiV5Reference, 'assetId' | 'viewId'>,
) {
  const viewId = item.kind === 'image' ? item.viewId : undefined
  return outputAsset(item) === reference.assetId && viewId === reference.viewId
}

// Old projects identify references by asset and crop. Prefer the nearest matching output.
export function referenceSource(
  items: BoardElement[],
  target: GenerationCard,
  reference: Pick<NaiV5Reference, 'assetId' | 'viewId' | 'sourceCardId'>,
  preferredId?: string,
) {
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

const subjectColors = ['#e9a6bd', '#91bcea', '#8ac6a9', '#dfbc81', '#b8a2dc', '#e9a890']
export function subjectColor(index: number) {
  return subjectColors[index % subjectColors.length]
}
export function subjectPosition(center?: [number, number]) {
  return center
    ? center.map((v, i) => (i ? 'Y ' : 'X ') + Math.round(v * 100) + '%').join('  ·  ')
    : '自动'
}
