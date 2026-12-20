/** 判断连线起止端口的兼容性，计算指针附近可吸附的目标。 */
import {
  blockingCycle,
  type BoardElement,
  type BlockingCard,
  type GenerationCard,
} from '@/shared/board/element'
import { isGenerating, matchesReference, outputAsset } from '@/renderer/src/service/agent'

export type WirePort = 'input' | 'output'

export const portRadius = 16

/**
 * 判断节点是否允许从输出端发起连线。
 * @example hasWireOutput(item)
 */
export const hasWireOutput = (item: BoardElement) => {
  return item.kind === 'blocking' || item.kind === 'camera' || !!outputAsset(item)
}

/**
 * 按指针与端口的距离计算磁吸偏移。
 * @example magneticOffset(dx, dy)
 */
export const magneticOffset = (dx: number, dy: number) => {
  const radius = Math.hypot(dx, dy)
  const weight = radius <= 6 ? 1 : Math.max(0, (portRadius - radius) / (portRadius - 6))
  return { x: dx * weight, y: dy * weight }
}

/**
 * 校验两端节点和目标端口能否连接，并提供无法连接的原因。
 * @example wireTarget({ origin, other, port, plans })
 */
export const wireTarget = ({
  origin,
  other,
  port,
  plans,
}: {
  origin: BoardElement
  other: BoardElement
  port: WirePort
  plans?: ReadonlyMap<string, BlockingCard>
}) => {
  const source = port === 'output' ? origin : other
  const target = port === 'output' ? other : origin
  if (source.id === target.id || !hasWireOutput(source)) return
  if (target.kind === 'blocking' && source.kind === 'blocking') {
    const chain =
      plans ??
      new Map([
        [source.id, source],
        [target.id, target],
      ])
    return { source, target, issue: previousIssue(source, target, chain) }
  }
  if (target.kind === 'camera' && source.kind === 'blocking') {
    let issue: string | undefined
    if (target.locked) {
      issue = '请先解锁节点'
    } else if (target.blocking && 'sourceCardId' in target.blocking) {
      issue = target.blocking.sourceCardId === source.id ? '已连接' : '请先断开原站位图'
    } else if (target.blocking) {
      issue = '请先在取景器里移除固定站位'
    }
    return { source, target, issue }
  }
  if (!('recipe' in target)) return
  return { source, target, issue: connectionIssue(source, target) }
}

const previousIssue = (
  source: BlockingCard,
  target: BlockingCard,
  plans: ReadonlyMap<string, BlockingCard>,
) => {
  if (target.locked) return '请先解锁节点'
  if (target.previous && 'sourceCardId' in target.previous) {
    return target.previous.sourceCardId === source.id ? '已连接' : '请先断开原来的上一格'
  }
  if (blockingCycle(plans, target.id, source.id)) return '站位图不能循环连接'
}

const connectionIssue = (source: BoardElement, target: GenerationCard) => {
  if (isGenerating(target)) return '节点正在生图'
  if (target.locked) return '请先解锁节点'
  if (source.kind === 'blocking' || source.kind === 'camera') {
    if (!target.blocking) {
      return
    }
    if ('snapshot' in target.blocking) {
      return target.blocking.snapshot.lens ? '请先在配方中移除固定镜头' : '请先在配方中移除固定站位'
    }
    return target.blocking.sourceCardId === source.id ? '已连接' : '请先断开原有站位或镜头'
  }
  const reference = target.recipe.references.find((ref) => matchesReference(source, ref))
  const base = target.kind === 'nai-v5' ? target.recipe.img2img : undefined
  const existing = reference ?? (base && matchesReference(source, base) ? base : undefined)
  if (existing) return existing.sourceCardId === source.id ? '已连接' : undefined
  if (target.kind === 'gpt-image' && target.recipe.references.length >= 16)
    return '已连接 16 张参考图'
  if (target.kind === 'nai-v5' && target.recipe.references.length >= 6 && base)
    return '底图与 6 张参考图均已连接'
}
