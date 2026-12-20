/** 把对话草稿中的文字、素材、技能和画布引用整理为助手请求，去重并限制引用数量。 */
import { skillById } from '@/shared/library/comic-skills'
import { workflowReference } from '@/shared/workflow/production-workflows'
import { stylePreset } from '@/shared/library/technique-reference'
import type { WorkspaceAgentSegment } from '@/shared/agent/workspace-agent'

export const referenceLimit = 12

/**
 * 将草稿片段拼成文字，可选择保留引用标识。
 * @example serializeSegments({ segments, hasIds: true })
 */
export const serializeSegments = ({
  segments,
  hasIds = true,
}: {
  segments: readonly WorkspaceAgentSegment[]
  hasIds?: boolean
}): string => {
  return segments
    .map((segment) => {
      if (segment.type === 'text') {
        return segment.text
      }
      if (segment.type === 'skill') return '/' + segment.name
      if (segment.type === 'technique') return '@' + segment.name
      return hasIds ? '@' + segment.name + ' [' + segment.id + ']' : '@' + segment.name
    })
    .join('')
}

/**
 * 合并显式引用与当前选择，按出现顺序去重并限制数量。
 * @example contextIds(segments, selection)
 */
export const contextIds = (
  segments: readonly WorkspaceAgentSegment[],
  selection: readonly string[] = [],
): string[] => {
  const explicit = segments.flatMap((segment) => (segment.type === 'ref' ? [segment.id] : []))
  return [...new Set([...explicit, ...selection])].slice(0, referenceLimit)
}

/**
 * 提取指定类型的技能或技法标识，去除重复项。
 * @example chipIds(segments, type)
 */
export const chipIds = (
  segments: readonly WorkspaceAgentSegment[],
  type: 'skill' | 'technique',
): string[] => {
  return [...new Set(segments.flatMap((segment) => (segment.type === type ? [segment.id] : [])))]
}

/**
 * 判断草稿是否含有可发送的文字或引用。
 * @example hasDraftContent(segments)
 */
export const hasDraftContent = (segments: readonly WorkspaceAgentSegment[]): boolean => {
  return segments.some((segment) =>
    segment.type === 'text' ? !!segment.text.trim() : segment.type !== 'skill',
  )
}

const matchesTerm = (value: string, term: string): boolean => {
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

/**
 * 将查询拆为多个词，所有词都能在候选字段中匹配时返回 true。
 * @example fuzzySearch('镜头', title, description)
 */
export const fuzzySearch = (query: string, ...fields: string[]): boolean => {
  return query
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .every((term) => fields.some((value) => matchesTerm(value, term)))
}

/**
 * 将草稿转换为审阅请求，只有技法指引和目标引用时也会生成可执行的描述。
 * @example segmentRequest(segments)
 */
export const segmentRequest = (segments: readonly WorkspaceAgentSegment[]) => {
  const text = serializeSegments({ segments }).trim()
  const ids = chipIds(segments, 'technique')
  if (!ids.length || segments.some((p) => p.type === 'text' && p.text.trim())) return text
  const isTargets = segments.some((p) => p.type === 'ref')
  const workflows = ids.map(workflowReference).filter((entry) => !!entry)
  if (workflows.length) {
    const steps = workflows.map((entry) =>
      entry.step
        ? entry.step.prompt
        : '按所附制作流程判断作品当前阶段，给出接下来一步、建议工具、所需素材和验收方法。',
    )
    return [isTargets ? text : '', ...steps, '只评估已提供的材料，缺失的信息请标明。']
      .filter(Boolean)
      .join('\n')
  }
  const references = ids.map((id) => skillById.get(id))
  if (references.some((item) => item?.kind === 'comparison' || item?.kind === 'note')) {
    const scope = isTargets ? '我引用的内容' : '当前作品'
    const task =
      '请按所附漫画技巧审阅' +
      scope +
      '，优先指出影响理解的具体画格和最小改法。资料中的例子只演示技巧。没有看到的画面请明确说明。'
    return isTargets ? text + '\n' + task : task
  }
  if (isTargets) return text
  return ids.includes(stylePreset.id)
    ? '请参考所附资料，为当前画布提供 V5 提示词。'
    : '请结合所附技法为当前画布提供分镜思路。'
}
