/** 核对导出别名、服务方法、重载和内嵌类型的文档检查边界。 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { inspectPublicDocumentation } from '../../scripts/check/public-documentation'

const verify = (source: string) =>
  inspectPublicDocumentation('shared/example.ts', '/** 切分分镜。 */\n' + source)
const note = '/** 预览分格。\n * @example panelService.preview(cut)\n */\n'

test('文件头不能替代动作说明，空的示例标签不能通过', () => {
  assert.equal(verify('export const preview = () => 0').length, 2)
  assert.deepEqual(verify(note + 'export const preview = () => 0'), [])
  assert.match(
    verify('/** 预览分格。\n * @example\n */\nexport const preview = () => 0')[0],
    /@example/,
  )
})

test('底部导出、对象别名和内联方法共用检查规则，私有实现和纯转发入口不重复检查', () => {
  const source =
    'const internal=()=>1\n' +
    note +
    'const split=()=>internal()\n' +
    note +
    'const panelService={preview:split}\nexport {panelService}'
  assert.deepEqual(verify(source), [])
  assert.equal(verify(source.replace(note, '')).length, 2)
  assert.equal(verify('const preview=()=>1\nexport {preview as cut}').length, 2)
  assert.equal(verify('export const actions = { preview(){} }').length, 4)
  assert.deepEqual(verify("export {split} from './split'"), [])
})

test('检查公共类方法、构造函数和联合类型里的字段，避免把私有成员算入', () => {
  assert.deepEqual(verify('export class Board{private temp=0;#last=0; protected call(){} }'), [])
  assert.equal(verify('export class Board{constructor(){} read(){} }').length, 4)
  const shape =
    'export type Result={\n/** 已成功。 */\nsuccess:true\n}|{\n/** 已失败。 */\nsuccess:false\n/** 失败原因。 */\nissue:{message:string}\n}'
  assert.deepEqual(verify(shape), ['shared/example.ts，Result.issue.message 缺少中文字段说明'])
  assert.equal(verify('export type Bridge={submit(n:number):void;submit(n:string):void}').length, 4)
})

test('推导的公开类型检查嵌套层级和组合字段，并认可直接面向调用者的描述', () => {
  const source = [
    'const size = z.strictObject({',
    '/** 格框宽度，单位为纸面像素。 */',
    'width: z.number(),',
    "height: z.number().describe('格框高度，单位为纸面像素').optional()",
    '})',
    'const panel = z.object({',
    "kind: z.literal('panel'),",
    '/** 画格尺寸。 */',
    'size: size.optional()',
    '}).extend({',
    '/** 镜头位置。 */',
    'lens: z.object({',
    '/** 镜头焦距，单位为毫米。 */',
    'focal: z.number() }) })',
    'const internal = z.object({ private: z.number() })',
    'type Panel = z.infer<typeof panel>',
    'export type { Panel }',
  ].join('\n')
  assert.deepEqual(verify(source), [])
  assert.deepEqual(verify(source.replace('/** 镜头位置。 */', '')), [
    'shared/example.ts，panel.lens 缺少中文字段说明',
  ])
  assert.deepEqual(verify(source.replace('格框高度，单位为纸面像素', 'height')), [
    'shared/example.ts，size.height 缺少中文字段说明',
  ])
  assert.deepEqual(verify(source.replace('export type { Panel }', '')), [])
})

test('嵌套字段的描述不能代替父字段，复用定义只检查一次', () => {
  const source = [
    "const inner = z.object({ x: z.number().describe('横坐标') })",
    "const item = z.object({ one: inner, two: inner, direction: z.enum(['x','y']) })",
    'export type Item = z.output<typeof item>',
    'export type Input = z.input<typeof item>',
  ].join('\n')
  assert.deepEqual(verify(source), [
    'shared/example.ts，item.one 缺少中文字段说明',
    'shared/example.ts，item.two 缺少中文字段说明',
    'shared/example.ts，item.direction 缺少中文字段说明',
  ])
})

test('展开共享字段和分支中的新增字段不能漏查，错误能定位到具体动作', () => {
  const source = [
    'const shared = { x: z.number() }',
    'const board = z.object(shared)',
    "const step = z.strictObject({ type: z.literal('panel.split'), ...shared, gap: z.number() })",
    'export type Board = z.infer<typeof board>',
    'export type Step = z.infer<typeof step>',
  ].join('\n')
  assert.deepEqual(verify(source), [
    'shared/example.ts，shared.x 缺少中文字段说明',
    'shared/example.ts，step[panel.split].gap 缺少中文字段说明',
  ])
})
