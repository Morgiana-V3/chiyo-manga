/** 用最小模块模拟类型引用、模板导入和真实运行环，验证依赖检查能区分三者。 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { inspectDependencies } from '../../scripts/check/dependency-graph'

test('类型回引不会被误判为运行环，静态重导出和实际调用形成的环会被拦截', () => {
  const source = new Map([
    ['shared/a.ts', "import {b} from './b'\nexport const a=()=>b()"],
    ['shared/b.ts', "import type {a} from './a'\n export const b: typeof a = ()=>1"],
  ])
  const legal = inspectDependencies(source)
  assert.deepEqual(legal.violations, [])
  assert.deepEqual(legal.cycles, [])
  assert.deepEqual(legal.typeCycles, ['shared/a.ts → shared/b.ts → shared/a.ts'])
  assert.equal(legal.edges, 1)
  source.set('shared/b.ts', "export {a as b} from './a'")
  assert.deepEqual(inspectDependencies(source).cycles, ['shared/a.ts → shared/b.ts → shared/a.ts'])
})

test('别名、类型和按需导入也要遵守进程边界', () => {
  const result = inspectDependencies(
    new Map([
      ['shared/base.ts', "import type {Settings} from '@/main/settings'"],
      ['main/settings.ts', 'export type Settings = string'],
      [
        'renderer/side.ts',
        "const task = () => import('@/main/settings')\nimport {readFile} from 'node:fs'",
      ],
    ]),
  )
  assert.equal(result.violations.length, 3)
  assert.equal(result.edges, 0)
})

test('仅出现在 Vue 模板的组件仍是运行时依赖', () => {
  const result = inspectDependencies(
    new Map([
      [
        'renderer/A.vue',
        '<template><Widget /></template><script lang="ts" setup>import Widget from \'./Widget.vue\'</script>',
      ],
      ['renderer/Widget.vue', '<template><span /></template>'],
    ]),
  )
  assert.deepEqual(result.violations, [])
  assert.equal(result.edges, 1)
})

test('编辑器内部与外部的入口使用方向相反', () => {
  const result = inspectDependencies(
    new Map([
      ['renderer/src/service/editor/index.ts', "export {state} from './session'"],
      [
        'renderer/src/service/editor/session.ts',
        "import {state} from '@/renderer/src/service/editor';export const session = state",
      ],
      [
        'renderer/src/hook/use-board-tool.ts',
        "import {session} from '@/renderer/src/service/editor/session'",
      ],
    ]),
  )
  assert.equal(result.violations.length, 2)
})

test('分镜入口对外可见，业务内部直接协作且不能从入口回引', () => {
  const result = inspectDependencies(
    new Map([
      ['shared/storyboard/index.ts', "export {cut} from './cut'"],
      ['shared/storyboard/cut.ts', 'export const cut=()=>1'],
      [
        'shared/storyboard/tool.ts',
        "import {cut} from '@/shared/storyboard';export const preview=cut",
      ],
      ['renderer/page.ts', "import {cut} from '@/shared/storyboard/cut'"],
      ['main/workspace.ts', "import {cut} from '@/shared/storyboard'"],
    ]),
  )
  assert.equal(result.violations.length, 2)
  assert.ok(result.violations.every((issue) => issue.includes('分镜切格')))
})

test('主进程业务按目录提供入口，通用文件和其他模块不能直接引用业务内部实现', () => {
  const result = inspectDependencies(
    new Map([
      ['main/module/book/index.ts', "export {render} from './render'"],
      ['main/module/book/render.ts', 'export const render = () => 1'],
      [
        'main/module/page/index.ts',
        "import {render} from '@/main/module/book'; export const paint=render",
      ],
      ['main/module/page/bad.ts', "import {render} from '@/main/module/book/render'"],
      ['main/lib/http.ts', "import type {render} from '@/main/module/book'"],
      ['main/module/book/internal.ts', "const load=()=>import('@/main/module/book')"],
    ]),
  )
  assert.equal(result.violations.length, 3)
  assert.ok(result.violations.some((issue) => issue.includes('通用能力')))
  assert.ok(result.violations.some((issue) => issue.includes('入口调用')))
  assert.ok(result.violations.some((issue) => issue.includes('回引')))
})
test('页面通过组件目录的入口装配，工具、通用组件和业务动作不能回引视图', () => {
  const result = inspectDependencies(
    new Map([
      ['renderer/src/view/Lookup/index.ts', "export {default as Lookup} from './Lookup.vue'"],
      ['renderer/src/view/Lookup/Lookup.vue', '<template><div /></template>'],
      [
        'renderer/src/page/Desktop.vue',
        '<template><Lookup /></template><script lang="ts" setup>import {Lookup} from \'@/renderer/src/view/Lookup\'</script>',
      ],
      ['renderer/src/page/direct.ts', "import Lookup from '@/renderer/src/view/Lookup/Lookup.vue'"],
      ['renderer/src/component/field.ts', "import {Lookup} from '@/renderer/src/view/Lookup'"],
      [
        'renderer/src/service/navigate.ts',
        "const load=()=>import('@/renderer/src/page/Desktop.vue')",
      ],
      ['renderer/src/tool/parse.ts', "import type {Lookup} from '@/renderer/src/view/Lookup'"],
    ]),
  )
  assert.equal(result.violations.length, 4)
  assert.equal(result.violations.filter((issue) => issue.includes('反向引用')).length, 3)
  assert.ok(result.violations.some((issue) => issue.includes('Lookup入口')))
})

test('按场景放置的视图仍可直接引用，配套类型和组件必须从该组件的入口获取', () => {
  const base = 'renderer/src/view/agent'
  const graph = new Map([
    [base + '/WorkspaceAgent.vue', '<template><div /></template>'],
    [base + '/Picker/Picker.vue', '<template><div /></template>'],
    [base + '/Picker/type.ts', 'export type Item = string'],
    [
      base + '/Picker/index.ts',
      "export {default as Picker} from './Picker.vue'\nexport type {Item} from './type'",
    ],
    [
      'renderer/src/page/App.vue',
      '<template><WorkspaceAgent /><Picker /></template><script lang="ts" setup>import WorkspaceAgent from "@/renderer/src/view/agent/WorkspaceAgent.vue"; import {Picker} from "@/renderer/src/view/agent/Picker"</script>',
    ],
  ])
  assert.deepEqual(inspectDependencies(graph).violations, [])
  graph.set(
    base + '/bad.ts',
    "import type {Item} from '@/renderer/src/view/agent/Picker/type'\nconst open = () => import('@/renderer/src/view/agent/Picker/Picker.vue')",
  )
  const { violations } = inspectDependencies(graph)
  assert.equal(violations.length, 2)
  assert.ok(violations.every((issue) => issue.includes('Picker入口')))
})

test('编辑器子目录直接协作，外部场景只能通过编辑器入口使用动作', () => {
  const files = new Map([
    ['renderer/src/service/editor/session.ts', 'export const revision = 2'],
    [
      'renderer/src/service/editor/page/variant.ts',
      "import {revision} from '@/renderer/src/service/editor/session'\nexport const page = revision",
    ],
    [
      'renderer/src/service/editor/index.ts',
      "export {page} from '@/renderer/src/service/editor/page/variant'",
    ],
    [
      'renderer/src/service/storyboard/cut.ts',
      "import {page} from '@/renderer/src/service/editor'",
    ],
  ])
  assert.deepEqual(inspectDependencies(files).violations, [])
  files.set(
    'renderer/src/service/storyboard/bad.ts',
    "import {page} from '@/renderer/src/service/editor/page/variant'",
  )
  files.set(
    'renderer/src/service/editor/page/bad.ts',
    "import {page} from '@/renderer/src/service/editor'",
  )
  const { violations } = inspectDependencies(files)
  assert.equal(violations.length, 2)
  assert.ok(violations.some((issue) => issue.includes('编辑器内部不能经自己的入口回引')))
  assert.ok(violations.some((issue) => issue.includes('通过编辑器入口调用')))
})
