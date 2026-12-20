/** 从 Vue 模板与脚本中核对源码职责、组件名、根样式和动效归属。 */
import { posix } from 'node:path'
import { parse, type SFCTemplateBlock } from 'vue/compiler-sfc'

const hasResponsibility = (source: string) => {
  const header = source
    .replace(/^#![^\n]*\n/, '')
    .trimStart()
    .match(/^\/\*\*([\s\S]*?)\*\//)
  return !!header && /\p{Script=Han}/u.test(header[1])
}

const isReexport = (file: string, source: string) =>
  posix.basename(file) === 'index.ts' &&
  /^(?:\s*export\s+(?:type\s+)?\{[^}]+\}\s+from\s+['"][^'"]+['"]\s*;?)+\s*$/.test(source)

// Teleport 和 Transition 不会渲染自身，根 class 由它们直接包裹的节点承载。
const rootClasses = (template: SFCTemplateBlock) => {
  const classes = new Set<string>()
  const visit = (nodes: NonNullable<SFCTemplateBlock['ast']>['children']) => {
    for (const node of nodes) {
      if (!('tag' in node)) {
        continue
      }
      if (
        ['template', 'teleport', 'transition', 'transitiongroup', 'suspense', 'keepalive'].includes(
          node.tag.toLowerCase(),
        )
      ) {
        visit(node.children)
        continue
      }
      for (const prop of node.props) {
        if (prop.name !== 'class' || !('value' in prop) || !prop.value) {
          continue
        }
        for (const token of prop.value.content.split(/\s+/)) {
          classes.add(token)
        }
      }
    }
  }
  visit(template.ast?.children ?? [])
  return classes
}

const kebabCase = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()

/**
 * 检查以 src 为根的文件。空数组表示没有发现书写问题。
 * @example inspectSource('renderer/src/page/App.vue', source)
 */
const inspectSource = (file: string, source: string): string[] => {
  const violations: string[] = []
  const report = (message: string) => violations.push(file + '，' + message)
  if (!file.endsWith('.vue')) {
    if (!hasResponsibility(source) && !isReexport(file, source)) {
      report('缺少中文文件职责')
    }
    return violations
  }
  const { descriptor, errors } = parse(source, { filename: file })
  if (errors.length) return [file + '，无法解析组件']
  const { template, scriptSetup, styles } = descriptor
  const name = posix.basename(file, '.vue')
  const directory = file.split('/')[2]
  const component = kebabCase(name)
  const root = directory + '--' + component
  if (!/^[A-Z][A-Za-z0-9]+$/.test(name)) {
    report('组件文件须使用 PascalCase')
  }
  if (!template || !rootClasses(template).has(root)) {
    report('根元素缺少 ' + root)
  }
  if (!scriptSetup || scriptSetup.lang !== 'ts' || descriptor.script) {
    report('使用单个 TypeScript setup 脚本')
  }
  if (!hasResponsibility(scriptSetup?.content ?? '')) {
    report('脚本开头缺少中文文件职责')
  }
  for (const style of styles) {
    if (!style.scoped || style.lang !== 'less') {
      report('组件样式必须使用有作用域的 Less')
    }
    if (style.src) {
      continue
    }
    if (!style.content.includes('.' + root)) {
      report('组件样式应按根 class 组织')
    }
    for (const match of style.content.matchAll(/@keyframes\s+([-\w]+)/g)) {
      if (!match[1].startsWith(component + '-')) {
        report('关键帧名称应以 ' + component + '- 开头')
      }
    }
  }
  return violations
}

export { inspectSource }
