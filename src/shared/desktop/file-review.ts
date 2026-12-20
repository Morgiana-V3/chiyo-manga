/** 定义外部文件变动、冲突项和作者决定的数据，按修改位置组织审阅内容。 */
import { z } from 'zod'

export type ChangeSide = 'local' | 'incoming' | 'both' | 'conflict'
export type FileChange = {
  /** 发生变更的页面或对象位置。 */
  location: string
  /** 需要核对的字段名称。 */
  field: string
  /** 标记修改来自本地、磁盘还是双方。 */
  side: ChangeSide
  /** 共同基线上的显示值。 */
  base: string
  /** 当前窗口版本中的显示值。 */
  local: string
  /** 外部版本中的显示值。 */
  incoming: string
}

type IndexedChange = FileChange & { index: number }
const layoutFields = new Set(['水平位置', '垂直位置', '宽度', '高度', '角度', '层级'])

// 筛选或展开分组时仍按最初的决定编号对应审阅结果。
/**
 * 按工程内容分组排列本地和磁盘变更，供冲突审阅。
 * @example groupFileChanges(rows)
 */
export const groupFileChanges = (rows: IndexedChange[]) => {
  const groups = new Map<string, IndexedChange[]>()
  for (const row of rows) {
    const [first, second] = row.location.split(' / ', 2)
    let name = first
    if (first === '作品' && second === '主画布') {
      name = '画布 · 主画布'
    }
    if (first.startsWith('素材 · ')) {
      name = '素材'
    }
    if (first.startsWith('字体 · ')) {
      name = '字体'
    }
    if (!groups.has(name)) {
      groups.set(name, [])
    }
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
  /** 本轮文件审核票据，提交决定时校验。 */
  ticket: string
  /** 待审核工程的显示名称。 */
  name: string
  /** 标明外部修改来自磁盘或助理。 */
  source: 'disk' | 'agent'
  /** 本地版本的页面数量。 */
  localPages: number
  /** 外部版本的页面数量。 */
  incomingPages: number
  /** 按条目展开的文件差异。 */
  changes: FileChange[]
  /** 阻止自动合并的原因，没有阻碍时省略。 */
  blocked?: string
  /** 用于保留冲突前版本的本机目录。 */
  backupDirectory: string
}

// action 选择取消、保留本地、采用外部版本或按冲突项合并。
export const fileDecision = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('cancel') }),
  z.strictObject({ action: z.literal('local') }),
  z.strictObject({ action: z.literal('incoming') }),
  z.strictObject({
    action: z.literal('merge'),
    /** 逐项指定使用本地结果还是外部版本，限合并操作。 */
    picks: z.record(z.string(), z.enum(['local', 'incoming'])),
  }),
])
export type FileDecision = z.infer<typeof fileDecision>
