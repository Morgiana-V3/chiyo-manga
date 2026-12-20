/** 定义单页验收维度、逐项结论与修改记录的存档结构。 */

import { z } from 'zod'

export const reviewCriteria = [
  {
    key: 'story',
    label: '分镜与阅读',
    hint: '按阅读方向看一遍。格序、视线和节奏清楚吗？这页最重要的一刻看得出来吗？',
  },
  {
    key: 'character',
    label: '人物与服饰',
    hint: '对照前后格和设定，核对脸、发型、体型、衣袖、配饰和伤痕，变化是否有依据？',
  },
  {
    key: 'space',
    label: '场景与方位',
    hint: '人物站位、视线、出入口和道具位置是否一致？换机位后还能看懂谁在哪边吗？',
  },
  {
    key: 'action',
    label: '动作与衔接',
    hint: '从上一页末格读到下一页首格，核对动作起落、左右手、接触点和反应。省略的过程能推断吗？',
  },
  {
    key: 'expression',
    label: '对白与画面',
    hint: '表情和画面是否传达原意？说话人、气泡顺序、错字、拟声、画风和裁切是否合适？无字页只看画面。',
  },
] as const
export const reviewLabels = { pending: '未审', pass: '通过', reject: '打回' } as const
export const reviewKeys = reviewCriteria.map(({ key }) => key)
export type ReviewKey = (typeof reviewKeys)[number]
export type ReviewStatus = keyof typeof reviewLabels
export type Reviewer = 'human' | 'ai'
const verdict = z
  .strictObject({
    /** 该检查项的结论，通过或打回。 */
    status: z.enum(['pass', 'reject']),
    /** 此结论由作者还是 AI 作出。 */
    by: z.enum(['human', 'ai']),
    /** 打回时必须给出的修改依据。 */
    reason: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((row) => row.status !== 'reject' || !!row.reason, '打回时请写明原因')
export const pageReviewSchema = z.strictObject({
  /** 验收针对的画页版本标识。 */
  pageId: z.string().uuid().optional(),
  /** 按验收维度保存的结论，未记录的项视为未审。 */
  checks: z.partialRecord(z.enum(reviewKeys), verdict).optional(),
})
export const reviewChanges = z
  .array(
    z
      .strictObject({
        /** 需要修改的验收维度，每次提交只能出现一次。 */
        key: z.enum(reviewKeys),
        /** 设置为未审、通过或打回。 */
        status: z.enum(['pending', 'pass', 'reject']),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .optional()
          .describe('打回必填，写清哪一格出了什么问题、如何修改和复核。'),
      })
      .refine((change) => change.status !== 'reject' || !!change.reason, '打回时请写明原因')
      .refine((change) => change.status === 'reject' || !change.reason, '仅打回时填写原因'),
  )
  .min(1)
  .max(reviewCriteria.length)
  .refine(
    (changes) => new Set(changes.map((c) => c.key)).size === changes.length,
    '同一项只能提交一个结论',
  )
export const reviewPatchSchema = z.union([
  z.strictObject({
    /** 重新指定验收对象，与提交检查项分开操作。 */
    pageId: z.string().uuid(),
  }),
  z.strictObject({
    /** 对当前验收对象提交的一组检查结论。 */
    checks: reviewChanges,
  }),
])
export type PageReview = z.infer<typeof pageReviewSchema>
export type ReviewPatch = z.infer<typeof reviewPatchSchema>
