import type { BoardElement, GenerationCard } from '../../../shared/board'
import { isGenerating, matchesReference, outputAsset } from './nai-v5'

export type WirePort = 'input' | 'output'

export const portRadius = 16

export function magneticOffset(dx: number, dy: number) {
  const radius = Math.hypot(dx, dy)
  const weight = radius <= 6 ? 1 : Math.max(0, (portRadius - radius) / (portRadius - 6))
  return { x: dx * weight, y: dy * weight }
}

export function wireTarget(origin: BoardElement, other: BoardElement, port: WirePort) {
  const source = port === 'output' ? origin : other
  const target = port === 'output' ? other : origin
  if (source.id === target.id || !outputAsset(source) || !('recipe' in target)) return
  return { source, target, issue: connectionIssue(source, target) }
}

function connectionIssue(source: BoardElement, target: GenerationCard) {
  if (isGenerating(target)) return '节点正在生图'
  if (target.locked) return '请先解锁节点'
  const reference = target.recipe.references.find((ref) => matchesReference(source, ref))
  const base = target.kind === 'nai-v5' ? target.recipe.img2img : undefined
  const existing = reference ?? (base && matchesReference(source, base) ? base : undefined)
  if (existing) return existing.sourceCardId === source.id ? '已连接' : undefined
  if (target.kind === 'gpt-image' && target.recipe.references.length >= 16)
    return '已连接 16 张参考图'
  if (target.kind === 'nai-v5' && target.recipe.references.length >= 6 && base)
    return '底图与 6 张参考图均已连接'
}
