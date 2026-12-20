/** 比较本地和磁盘工程的变动，保留当前选区并生成可供作者确认的合并结果。 */
import { isDeepStrictEqual as equal } from 'node:util'

import { failureService } from '@/main/lib/failure'
import { UserIssue } from '@/shared/outcome'
import {
  isAdoptedPage,
  projectSchema,
  publicationPages,
  validateProject,
  type Project,
} from '@/shared/model'
import { adoptVariant } from '@/shared/book/page-variants'
import { syncWorkspaceLinks } from '@/shared/book/page-workspaces'
import { reviewCriteria, reviewLabels } from '@/shared/review/page-review'
import { reconcileReviews } from '@/shared/review/review-context'
import type { ChangeSide, FileChange } from '@/shared/desktop/file-review'

type Row = Record<string, unknown>
type Picks = Record<string, 'local' | 'incoming'>
const labels: Record<string, string> = {
  name: '名称',
  title: '标题',
  story: '剧本',
  text: '文字',
  fontFamily: '字体',
  fontSize: '字号',
  x: '水平位置',
  y: '垂直位置',
  z: '层级',
  width: '宽度',
  height: '高度',
  rotation: '角度',
  assetId: '画稿',
  displayedAssetId: '采用图',
  imageVersions: '画稿版本',
  referenceIds: '参考图',
  parentId: '所属画格',
  folderId: '所属分组',
  adopted: '正稿',
  spread: '跨页',
  chapter: '章节',
  notes: '备注',
  done: '处理状态',
  visible: '可见性',
  locked: '锁定',
  prompt: '提示词',
  note: '画格备注',
  board: '主画布',
  boards: '画布',
  groups: '编组',
  items: '节点',
  pages: '页面',
  layers: '图层',
  assets: '素材',
  stageModels: '3D 场景',
  generations: '生成记录',
  fonts: '字体',
  regions: '选区',
  proofs: '校样',
  storyLinks: '剧本关联',
  annotations: '批注',
  recipe: '生图配方',
  points: '线条',
  binding: '装订',
  memberIds: '组内成员',
  runAssetIds: '历次出图',
  sourceCrop: '取景',
  opacity: '不透明度',
  readingOrder: '阅读顺序',
  homePageId: '关联页面',
  variantGroupId: '页面版本组',
  group: '分组',
  panelStatus: '画格检查',
  lettering: '文字排版',
  layout: '布局',
  art: '画稿',
  pending: '待复核',
  negative: '反向提示词',
  seed: '种子',
  subjects: '角色设定',
  references: '参考图',
  tails: '气泡尾巴',
  strokeWidth: '线宽',
  steps: '步数',
}
const idLists = new Set([
  'runAssetIds',
  'imageVersions',
  'memberIds',
  'referenceIds',
  'candidateAssetIds',
])
const record = (value: unknown): value is Row => {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

const describe = (value: unknown): string => {
  if (value === undefined) return '不存在'
  if (value === null) return '无'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (record(value)) {
    const name = value.name || value.title
    if (name || value.text) return [name, value.text].filter(Boolean).join(' · ')
  }
  if (typeof value === 'string') return value || '空白'
  return JSON.stringify(value)
}

// 共同条目保持选定版本的顺序，新增的一组条目跟随另一份列表中仍存在的邻项，避免用数组下标误配。
const integrate = (primary: string[], other: string[], keep: Set<string>) => {
  const order = primary.filter((id) => keep.has(id))
  const seen = new Set(order)
  const pending: string[] = []
  for (const id of other) {
    if (!keep.has(id)) {
      continue
    }
    if (!seen.has(id)) {
      pending.push(id)
    } else if (pending.length) {
      order.splice(order.indexOf(id), 0, ...pending.splice(0))
    }
  }
  return [...order, ...pending]
}

/**
 * 将本地选择保留在更新的工程中，并清理失效的引用。
 * @example preserveSelection(project, local)
 */
export const preserveSelection = (project: Project, local: Project) => {
  const page =
    project.pages.find((p) => p.id === local.activePageId) ??
    project.pages.find((p) => p.id === project.activePageId) ??
    project.pages[0]
  if (!page) {
    throw new UserIssue('合并后没有可用的页面')
  }
  project.activePageId = page.id
  project.selectedId = page.layers.some((l) => l.id === local.selectedId) ? local.selectedId : null
}

// 审阅只生成预览，所有决定齐全后才返回校验通过的文档。三个输入保持原样，审阅期间不写磁盘。
/**
 * 比较共同基线、本地修改和磁盘版本，按已选方案处理冲突。
 * @example const result = compareProjects({ base, local, incoming, picks })
 */
export const compareProjects = ({
  base,
  local,
  incoming,
  picks = {},
}: {
  base: Project | undefined
  local: Project
  incoming: Project
  picks?: Picks
}) => {
  if (local.id !== incoming.id || (base && base.id !== local.id)) {
    throw new UserIssue('不能合并不同作品')
  }
  const changes: FileChange[] = []
  let unresolved = 0
  const names = new Map<string, string>()
  for (const p of [base, local, incoming]) {
    if (!p) {
      continue
    }
    for (const a of p.assets) {
      names.set(a.id, a.name + ' · v' + a.version)
    }
    for (const page of p.pages) {
      names.set(page.id, page.name)
      for (const layer of page.layers) {
        names.set(layer.id, layer.name)
      }
    }
    for (const { page, start, end } of publicationPages(p)) {
      names.set(page.id, 'P' + (start === end ? start : start + '–' + end) + ' ' + page.name)
    }
  }
  const summary = (v: unknown, label: string) => {
    if (reviewCriteria.some((c) => c.label === label)) {
      if (!record(v)) return reviewLabels.pending
      if (v.status === 'pass' || v.status === 'reject')
        return [v.by === 'ai' ? 'AI' : '人工', reviewLabels[v.status], v.reason]
          .filter(Boolean)
          .join(' · ')
    }
    if (typeof v === 'string' && names.has(v)) return names.get(v) + ' · ' + v.slice(0, 6)
    if (Array.isArray(v) && v.every((x) => typeof x === 'string'))
      return (
        v.map((x) => names.get(x) ?? (label === labels.pending ? labels[x] : x) ?? x).join('、') ||
        '无'
      )
    return describe(v)
  }
  const decide = ({
    base: b,
    local: l,
    incoming: r,
    path: where,
    label,
  }: {
    base: unknown
    local: unknown
    incoming: unknown
    path: string
    label: string
  }) => {
    let side: ChangeSide = 'conflict'
    if (equal(l, r)) {
      side = 'both'
    } else if (base && equal(l, b)) {
      side = 'incoming'
    } else if (base && equal(r, b)) {
      side = 'local'
    }
    const index = changes.length
    const left = summary(l, label)
    const right = summary(r, label)
    const isAmbiguous = side === 'conflict' && left === right
    changes.push({
      location: where,
      field: label,
      side,
      base: summary(b, label),
      local: isAmbiguous ? (JSON.stringify(l) ?? left) : left,
      incoming: isAmbiguous ? (JSON.stringify(r) ?? right) : right,
    })
    if (side === 'conflict') {
      if (!picks[index]) {
        unresolved++
      }
      return picks[index] === 'incoming' ? r : l
    }
    return side === 'incoming' ? r : l
  }
  const mergeList = ({
    base: b,
    local: l,
    incoming: r,
    path: where,
    key,
  }: {
    base: unknown[]
    local: unknown[]
    incoming: unknown[]
    path: string
    key: string
  }) => {
    const toMap = (list: unknown[]) =>
      new Map(list.map((v) => [typeof v === 'string' ? v : String((v as Row).id), v]))
    const before = toMap(b)
    const left = toMap(l)
    const right = toMap(r)
    const ids = new Set([...before.keys(), ...left.keys(), ...right.keys()])
    if (before.size !== b.length || left.size !== l.length || right.size !== r.length)
      return decide({ base: b, local: l, incoming: r, path: where, label: labels[key] ?? key })
    const results = new Map<string, unknown>()
    const label = labels[key] ?? key
    let n = 0
    for (const id of ids) {
      n++
      const prior = before.get(id)
      const a = left.get(id)
      const c = right.get(id)
      const row = prior ?? a ?? c
      const name = names.get(id) || (record(row) && (row.title || row.name)) || label + ' ' + n
      const location = where === '作品' ? label + ' · ' + name : where + ' / ' + name
      const value = walk({ base: prior, local: a, incoming: c, path: location, key, isItem: true })
      if (value !== undefined) {
        results.set(id, value)
      }
    }
    const keep = new Set(results.keys())
    const common = (id: string) => before.has(id) && left.has(id) && right.has(id) && keep.has(id)
    const first = [...before.keys()].filter(common)
    const localOrder = [...left.keys()].filter(common)
    const remoteOrder = [...right.keys()].filter(common)
    let isRightPreferred = false
    if (!equal(first, localOrder) || !equal(first, remoteOrder)) {
      isRightPreferred =
        decide({
          base: first,
          local: localOrder,
          incoming: remoteOrder,
          path: where,
          label: label + '顺序',
        }) === remoteOrder
    }
    const primary = isRightPreferred ? right : left
    const secondary = isRightPreferred ? left : right
    return integrate([...primary.keys()], [...secondary.keys()], keep).map((id) => results.get(id))
  }
  const walk = ({
    base: b,
    local: l,
    incoming: r,
    path: where,
    key,
    isItem = false,
  }: {
    base: unknown
    local: unknown
    incoming: unknown
    path: string
    key: string
    isItem?: boolean
  }): unknown => {
    if (equal(l, r) && (!base || equal(l, b))) return l
    // 结论、理由和审阅人属于同一条记录。检查对象改变后，原画页的结论不能直接沿用。
    if (key === 'review' && record(l) && record(r)) {
      if (l.pageId !== r.pageId)
        return decide({ base: b, local: l, incoming: r, path: where, label: '验收构图及结论' })
      const prior = record(b) && b.pageId === l.pageId && record(b.checks) ? b.checks : {}
      const a = record(l.checks) ? l.checks : {}
      const c = record(r.checks) ? r.checks : {}
      const checks: Row = {}
      for (const { key: criterion, label } of reviewCriteria) {
        const value =
          equal(a[criterion], c[criterion]) && equal(a[criterion], prior[criterion])
            ? a[criterion]
            : decide({
                base: prior[criterion],
                local: a[criterion],
                incoming: c[criterion],
                path: where,
                label,
              })
        if (value !== undefined) {
          checks[criterion] = value
        }
      }
      return { pageId: l.pageId, checks }
    }
    const label = labels[key] ?? key
    if (!isItem && Array.isArray(l ?? []) && Array.isArray(r ?? []) && Array.isArray(b ?? [])) {
      const rows = [
        ...((b ?? []) as unknown[]),
        ...((l ?? []) as unknown[]),
        ...((r ?? []) as unknown[]),
      ]
      const keyed =
        rows.length &&
        (rows.every((x) => record(x) && typeof x.id === 'string') ||
          (idLists.has(key) && rows.every((x) => typeof x === 'string')))
      if (keyed && l !== null && r !== null && b !== null)
        return mergeList({
          base: (b ?? []) as unknown[],
          local: (l ?? []) as unknown[],
          incoming: (r ?? []) as unknown[],
          path: where,
          key,
        })
    }
    if (
      record(l) &&
      record(r) &&
      (record(b) || (!isItem && b === undefined)) &&
      l.kind === r.kind
    ) {
      const original = record(b) ? b : {}
      const result: Row = {}
      const place = !key || isItem ? where : where + ' / ' + label
      for (const field of new Set([
        ...Object.keys(original),
        ...Object.keys(l),
        ...Object.keys(r),
      ])) {
        if (!key && ['revision', 'updatedAt', 'activePageId', 'selectedId'].includes(field)) {
          continue
        }
        const value = walk({
          base: original[field],
          local: l[field],
          incoming: r[field],
          path: place,
          key: field,
        })
        if (value !== undefined) {
          result[field] = value
        }
      }
      return result
    }
    let change = label
    if (isItem) {
      change = '修改' + label
      if (!base) {
        change = label
      } else if (b === undefined) {
        change = '新增' + label
      } else if (l === undefined || r === undefined) {
        change = '移除' + label
      }
    }
    return decide({ base: b, local: l, incoming: r, path: where, label: change })
  }
  // 采用备选时章节标记也会跟随页位变化。先解决采用哪一版，再按原来的位置合并两份画稿。
  const selections: string[] = []
  let left = local
  let right = incoming
  if (base) {
    const official = (p: Project) =>
      new Map(
        p.pages.filter(isAdoptedPage).map((page) => [page.variantGroupId ?? page.id, page.id]),
      )
    const localSlots = official(local)
    const incomingSlots = official(incoming)
    for (const [group, original] of official(base)) {
      const a = localSlots.get(group)
      const b = incomingSlots.get(group)
      if (!a || !b || a === b || original === a || original === b) {
        continue
      }
      const previous = (p: Project) =>
        p.pages.find((page) => page.id === original && page.variantGroupId === group)
      if (!previous(left) || !previous(right)) {
        continue
      }
      if (left === local) {
        left = structuredClone(local)
        right = structuredClone(incoming)
      }
      selections.push(
        decide({
          base: original,
          local: a,
          incoming: b,
          path: '页面 · ' + names.get(original),
          label: '正稿版本',
        }) as string,
      )
      adoptVariant(left, previous(left)!)
      adoptVariant(right, previous(right)!)
    }
    if (selections.length) {
      syncWorkspaceLinks(left)
      syncWorkspaceLinks(right)
    }
  }
  const draft = walk({ base, local: left, incoming: right, path: '作品', key: '' }) as Project
  if (!base) return { changes, blocked: '没有可验证的共同版本，只能选择完整的一版或取消后另存。' }
  if (unresolved) return { changes }
  try {
    // 遍历过程可能复用了未改变的输入对象，后续修改需要独立副本。
    const result = { ...draft }
    preserveSelection(result, local)
    result.revision = Math.max(local.revision, incoming.revision) + 1
    result.updatedAt = new Date().toISOString()
    const project = projectSchema.parse(result)
    for (const id of selections) {
      const chosen = project.pages.find((p) => p.id === id)
      if (!chosen) {
        throw new UserIssue('所选正稿已经移除')
      }
      adoptVariant(project, chosen)
    }
    if (selections.length) {
      syncWorkspaceLinks(project)
    }
    reconcileReviews(local, incoming, project)
    validateProject(project)
    return { changes, project }
  } catch (error) {
    const reason = failureService.report('project.merge', error).message
    return { changes, blocked: '合并后无法通过工程校验。' + reason }
  }
}
