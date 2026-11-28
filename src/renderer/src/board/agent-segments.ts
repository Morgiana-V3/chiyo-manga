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

export function hasDraftContent(segments: readonly WorkspaceAgentSegment[]): boolean {
  return segments.some((segment) => segment.type === 'ref' || !!segment.text.trim())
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
