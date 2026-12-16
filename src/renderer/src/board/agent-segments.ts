import { skillById } from '../../../shared/comic-skills'
import { workflowReference } from '../../../shared/production-workflows'
import { stylePreset } from '../../../shared/technique-reference'
import type { WorkspaceAgentSegment } from '../../../shared/workspace-agent'
export const referenceLimit = 12

export function serializeSegments(
  segments: readonly WorkspaceAgentSegment[],
  includeIds = true,
): string {
  return segments
    .map((segment) => {
      if (segment.type === 'text') {
        return segment.text
      }
      if (segment.type === 'skill') return '/' + segment.name
      if (segment.type === 'technique') return '@' + segment.name
      return includeIds ? '@' + segment.name + ' [' + segment.id + ']' : '@' + segment.name
    })
    .join('')
}

export function contextIds(
  segments: readonly WorkspaceAgentSegment[],
  selection: readonly string[] = [],
): string[] {
  const explicit = segments.flatMap((segment) => (segment.type === 'ref' ? [segment.id] : []))
  return [...new Set([...explicit, ...selection])].slice(0, referenceLimit)
}

export function chipIds(
  segments: readonly WorkspaceAgentSegment[],
  type: 'skill' | 'technique',
): string[] {
  return [...new Set(segments.flatMap((segment) => (segment.type === type ? [segment.id] : [])))]
}

export function hasDraftContent(segments: readonly WorkspaceAgentSegment[]): boolean {
  return segments.some((segment) =>
    segment.type === 'text' ? !!segment.text.trim() : segment.type !== 'skill',
  )
}

function matchesTerm(value: string, term: string): boolean {
  const text = value.toLocaleLowerCase()
  let offset = 0
  for (const character of term) {
    const found = text.indexOf(character, offset)
    if (found === -1) {
      return false
    }
    offset = found + character.length
  }
  return true
}

export function fuzzySearch(query: string, ...fields: string[]): boolean {
  return query
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .every((term) => fields.some((value) => matchesTerm(value, term)))
}

/** A guide and optional target chips form a complete review request by themselves. */
export function segmentRequest(segments: readonly WorkspaceAgentSegment[]) {
  const text = serializeSegments(segments).trim()
  const ids = chipIds(segments, 'technique')
  if (!ids.length || segments.some((p) => p.type === 'text' && p.text.trim())) return text
  const targets = segments.some((p) => p.type === 'ref')
  const workflows = ids.map(workflowReference).filter((entry) => !!entry)
  if (workflows.length) {
    const steps = workflows.map((entry) =>
      entry.step
        ? entry.step.prompt
        : '按所附制作流程判断作品当前阶段，给出接下来一步、建议工具、所需素材和验收方法。',
    )
    return [targets ? text : '', ...steps, '只评估已提供的材料，缺失的信息请标明。']
      .filter(Boolean)
      .join('\n')
  }
  const references = ids.map((id) => skillById.get(id))
  if (references.some((item) => item?.kind === 'comparison' || item?.kind === 'note')) {
    const scope = targets ? '我引用的内容' : '当前作品'
    const task =
      '请按所附漫画技巧审阅' +
      scope +
      '，优先指出影响理解的具体画格和最小改法。资料中的例子只演示技巧。没有看到的画面请明确说明。'
    return targets ? text + '\n' + task : task
  }
  if (targets) return text
  return ids.includes(stylePreset.id)
    ? '请参考所附资料，为当前画布提供 V5 提示词。'
    : '请结合所附技法为当前画布提供分镜思路。'
}
