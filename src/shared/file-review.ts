import { z } from 'zod'

export type ChangeSide = 'local' | 'incoming' | 'both' | 'conflict'
export type FileChange = {
  location: string
  field: string
  side: ChangeSide
  base: string
  local: string
  incoming: string
}

export type IndexedChange = FileChange & { index: number }
const layoutFields = new Set(['水平位置', '垂直位置', '宽度', '高度', '角度', '层级'])

// Keep the original decision index even when the reader filters or expands a group.
export function groupFileChanges(rows: IndexedChange[]) {
  const groups = new Map<string, IndexedChange[]>()
  for (const row of rows) {
    const [first, second] = row.location.split(' / ', 2)
    let name = first
    if (first === '作品' && second === '主画布') name = '画布 · 主画布'
    if (first.startsWith('素材 · ')) name = '素材'
    if (first.startsWith('字体 · ')) name = '字体'
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(row)
  }
  const rank = { conflict: 0, local: 1, incoming: 2, both: 3 }
  return Array.from(groups, ([name, changes]) => {
    changes.sort((a, b) => rank[a.side] - rank[b.side])
    const fields = new Set(changes.map((r) => (layoutFields.has(r.field) ? '布局' : r.field)))
    const summary = [...fields].slice(0, 4).join('、') + (fields.size > 4 ? ' 等' : '')
    const priority = rank[changes[0].side]
    return { name, changes, priority, summary }
  }).sort((a, b) => a.priority - b.priority)
}

export type FileReview = {
  ticket: string
  name: string
  source: 'disk' | 'agent'
  localPages: number
  incomingPages: number
  changes: FileChange[]
  blocked?: string
  backupDirectory: string
}

export const fileDecision = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('cancel') }),
  z.strictObject({ action: z.literal('local') }),
  z.strictObject({ action: z.literal('incoming') }),
  z.strictObject({
    action: z.literal('merge'),
    picks: z.record(z.string(), z.enum(['local', 'incoming'])),
  }),
])
export type FileDecision = z.infer<typeof fileDecision>
