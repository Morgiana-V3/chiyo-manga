/** 用实际生效的配置分别检查允许和禁止的代码，避免格式化预设覆盖业务规则。 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { ESLint } from 'eslint'
import stylelint from 'stylelint'

import { inspectSource } from '../../scripts/check/source-style'

const eslint = new ESLint()

const violations = async (filePath: string, source: string) => {
  const [result] = await eslint.lintText(source, { filePath })
  assert.ok(result)
  assert.equal(result.fatalErrorCount, 0, result.messages[0]?.message)
  return result.messages.map((item) => item.ruleId)
}

test('项目脚本和离线阅读器都保留简单提前返回，拒绝无花括号的副作用和循环', async () => {
  for (const file of ['scripts/order-sample.ts', 'src/main/offline/reader.js']) {
    const valid = await violations(
      file,
      'export const store = (x) => { if (!x) return null\n return x }',
    )
    assert.deepEqual(valid, [])
    const invalid = await violations(
      file,
      'export const store = (x) => { if (x) x.save()\nfor (const row of x) row.save()\nx && x.save() }',
    )
    assert.equal(invalid.filter((id) => id === 'chiyo/control-flow').length, 3)
  }
})

test('自有动作使用具名选项，回调和生成器保持各自的调用约定', async () => {
  const valid = await violations(
    'src/shared/shape.ts',
    'export const draw = ({isHidden}: {isHidden:boolean}) => !isHidden\nexport function* colors(){yield 1}',
  )
  assert.deepEqual(valid, [])
  for (const code of [
    'export const draw = (isHidden:boolean) => !isHidden',
    'export const size = (x,y,z,w)=>x*y*z*w',
    'export class Queue { constructor(a,b,c,d){} }',
    'export class Queue { constructor(private readonly isRunning = false){} }',
  ]) {
    assert.ok((await violations('src/shared/shape.ts', code)).includes('chiyo/named-actions'))
  }
})

test('模板内的嵌套判断、多步操作和无尺寸图片都能被发现', async () => {
  const file = 'src/renderer/src/component/PreviewImage.vue'
  const valid = await violations(file, '<template><img alt="" width="32" height="32" /></template>')
  assert.deepEqual(valid, [])
  const invalid = await violations(
    file,
    '<template><img :alt="x ? a : y ? b : c" @click="isReady && run()" /></template>',
  )
  assert.equal(invalid.filter((id) => id === 'chiyo/template').length, 4)
})

test('样式排序按定位、尺寸和外观修复，不颠倒同一属性的备用声明', async () => {
  const codeFilename = 'src/renderer/src/sample.less'
  const code =
    '.sample {\n  color: red;\n  width: 2px;\n  display: flex;\n  position: relative;\n}\n'
  const report = await stylelint.lint({ code, codeFilename })
  assert.ok(
    report.results[0].warnings.some((warning) => warning.rule === 'chiyo/declaration-order'),
  )
  const fixed = await stylelint.lint({ code, codeFilename, fix: true })
  assert.equal(
    fixed.code,
    '.sample {\n  position: relative;\n  display: flex;\n  width: 2px;\n  color: red;\n}\n',
  )
  const repeated = await stylelint.lint({
    code: '.sample {\n color: red;\n width: 32px;\n width: 2rem;\n}\n',
    codeFilename,
    fix: true,
  })
  assert.match(repeated.code ?? '', /width: 32px;[\s\S]*width: 2rem;[\s\S]*color: red;/)
})

test('样式拒绝裸标签和强制覆盖', async () => {
  const report = await stylelint.lint({
    code: 'input {\n  display: block !important;\n}',
    codeFilename: 'src/renderer/src/sample.less',
  })
  const rules = report.results[0].warnings.map((warning) => warning.rule)
  assert.ok(rules.includes('selector-max-type'))
  assert.ok(rules.includes('declaration-no-important'))
})

test('引入按依赖方向排序，同一个文件不能重复引入', async () => {
  const file = 'src/shared/import-sample.ts'
  assert.deepEqual(
    await violations(file, "import 'vue'\nimport '@/shared/model'\nimport './shape'"),
    [],
  )
  const problems = await violations(
    file,
    "import './shape'\nimport 'vue'\nimport {draw} from './shape'\nexport {draw}",
  )
  assert.ok(problems.includes('chiyo/import-order'))
  assert.ok(problems.includes('no-duplicate-imports'))
})
test('模板区分单个事件、多步处理和有条件的操作', async () => {
  const file = 'src/renderer/src/view/ActionMenu.vue'
  const results = await violations(
    file,
    '<template><button @click="ready ? save() : close()" @focus="select(); open()" @blur="finish()" /></template>',
  )
  assert.equal(results.filter((id) => id === 'chiyo/template').length, 2)
})
test('组件状态依附元素，负外边距不能用于挤压布局', async () => {
  const codeFilename = 'src/renderer/src/sample.less'
  const invalid = await stylelint.lint({ code: '.is-open { margin: 2px -4px; }', codeFilename })
  const rules = invalid.results[0].warnings.map((warning) => warning.rule)
  assert.ok(rules.includes('selector-disallowed-list'))
  assert.ok(rules.includes('declaration-property-value-disallowed-list'))
  const allowed =
    '.menu-btn {\n  &.is-open {\n    margin: 0 auto;\n  }\n\n  &:is(.is-open, .is-active):not(.is-hidden, .is-locked) {\n    display: block;\n  }\n}\n'
  const valid = await stylelint.lint({ code: allowed, codeFilename })
  const stray = await stylelint.lint({
    code: '.menu-btn .is-hidden {\n  display: none;\n}\n',
    codeFilename,
  })
  assert.ok(stray.results[0].warnings.some(({ rule }) => rule === 'selector-disallowed-list'))
  assert.deepEqual(valid.results[0].warnings, [])
})

test('组件名、根 class、中文职责、作用域和关键帧必须指向同一组件', () => {
  const file = 'renderer/src/view/BookPage.vue'
  const valid =
    '<template><Teleport to="body"><section class="view--book-page"></section></Teleport></template><script lang="ts" setup>/** 预览当前书稿页。 */\nconst page=1</script><style lang="less" scoped>.view--book-page { display: flex; } @keyframes book-page-show {to{opacity:1}}</style>'
  assert.deepEqual(inspectSource(file, valid), [])
  const invalid = valid
    .replace('view--book-page', 'other')
    .replace('预览当前书稿页', 'TODO')
    .replace(' scoped', '')
    .replace('book-page-show', 'slide')
  assert.equal(inspectSource(file, invalid).length, 4)
  assert.deepEqual(inspectSource('shared/storyboard/index.ts', "export {cut} from './cut'"), [])
  assert.equal(
    inspectSource('main/module/book/service.ts', 'export const write = ()=>null').length,
    1,
  )
})
