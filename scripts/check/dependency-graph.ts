/** 解析源码的实际模块引用。分别报告启动时的循环加载和包含类型引用的依赖环。 */
import { isBuiltin } from 'node:module'
import { posix } from 'node:path'
import ts from 'typescript'
import { compileScript, parse } from 'vue/compiler-sfc'

type Sources = ReadonlyMap<string, string>
type Graph = Map<string, Set<string>>

const moduleNames: Record<string, string> = {
  'renderer/src/service/editor/': '编辑器',
  'shared/storyboard/': '分镜切格',
}

// 业务服务、生命周期和状态处于同层，是否互相形成依赖环由完整图判断。
const rendererLayers = [
  ['tool', 'config', 'type', 'style'],
  ['component', 'lib'],
  ['hook', 'service', 'store'],
  ['view'],
  ['page'],
]
const getLayer = (file: string) => {
  if (!file.startsWith('renderer/src/')) return -1
  const folder = file.split('/')[2]
  return rendererLayers.findIndex((row) => row.includes(folder))
}
// view 里的小写目录只归类场景。带类型的具名组件仍有自己的入口，不能穿过入口读内部实现。
const moduleFolder = (file: string) => {
  const feature = file.match(
    /^(?:main\/module\/[^/]+|renderer\/src\/(?:service|store|hook)\/[^/]+|shared\/storyboard)\//,
  )
  if (feature) return feature[0]
  return file.match(/^renderer\/src\/(?:view|component|page)\/(?:[a-z][^/]*\/)*[A-Z][^/]*\//)?.[0]
}
const checkDirection = (file: string, target: string) => {
  const sourceLayer = getLayer(file)
  const targetLayer = getLayer(target)
  if (sourceLayer >= 0 && targetLayer > sourceLayer) return '界面底层不能反向引用上层'
  if (sourceLayer >= 0 && target === 'renderer/src/main.ts') return '功能不能回引应用入口'
  if (
    /^(?:shared|main)\/config\//.test(file) &&
    !target.startsWith(file.split('/')[0] + '/config/')
  )
    return '配置文件只能引用同层配置'
  if (
    file.startsWith('main/lib/') &&
    target.startsWith('main/') &&
    !/^main\/(?:lib|tool|config)\//.test(target)
  )
    return '通用能力不能依赖桌面业务'
  if (file.startsWith('main/module/') && target === 'main/index.ts') return '功能不能回引主进程入口'
  if (file.startsWith('renderer/src/lib/') && target.startsWith('renderer/src/component/'))
    return '通用能力不能依赖界面组件'
  if (
    sourceLayer === 0 &&
    target.startsWith('shared/') &&
    !/^shared\/(?:config|tool|type)\//.test(target)
  )
    return '前端基础层不能引用共享业务'
  const directory = moduleFolder(target)
  if (!directory) return
  const name = moduleNames[directory] ?? posix.basename(directory)
  const isEntry = target === directory + 'index.ts'
  if (file.startsWith(directory) && isEntry) return name + '内部不能经自己的入口回引'
  if (!file.startsWith(directory) && !isEntry) return '其他模块通过' + name + '入口调用'
}

const scriptSource = (file: string, source: string) => {
  if (!file.endsWith('.vue')) return source
  const { descriptor, errors } = parse(source, { filename: file })
  if (errors.length) {
    throw new Error('无法解析 ' + file + '，' + String(errors[0]))
  }
  if (!descriptor.scriptSetup && !descriptor.script) return ''
  // setup 的导入可能只在模板里使用，先编译组件再判断哪些依赖会进入运行时。
  return compileScript(descriptor, { id: file }).content
}

const importNames = (source: string) => {
  const ast = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true)
  const names = new Set<string>()
  const lazy = new Set<string>()
  const types = new Set<string>()
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
        names.add(node.moduleSpecifier.text)
      }
    }
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      types.add(node.argument.literal.text)
    }
    if (
      ts.isCallExpression(node) &&
      node.arguments.length &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        lazy.add(node.arguments[0].text)
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        names.add(node.arguments[0].text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return { names, lazy, types }
}

const resolveLocal = (file: string, source: string, files: Sources) => {
  const specifier = source.split('?')[0]
  const target = specifier.startsWith('@/')
    ? posix.normalize(specifier.slice(2))
    : posix.join(posix.dirname(file), specifier)
  const choices = [target, target + '.ts', target + '.vue', target + '.js', target + '/index.ts']
  return choices.find((path) => files.has(path)) ?? target
}

const inspectLayer = (file: string, specifier: string, target?: string) => {
  const layer = file.split('/')[0]
  const dependency = target?.split('/')[0]
  if (target?.startsWith('../')) return '引用超出源码目录'
  if (
    dependency &&
    ['main', 'preload', 'renderer', 'shared'].includes(dependency) &&
    dependency !== layer &&
    dependency !== 'shared'
  ) {
    return '跨进程或反向依赖'
  }
  if (
    (layer === 'renderer' || layer === 'shared') &&
    (isBuiltin(specifier) || specifier === 'electron' || specifier.startsWith('electron/'))
  ) {
    return '界面与共享计算不能直接访问桌面进程能力'
  }
  if (specifier.startsWith('../')) return '跨目录引用请使用 @/'
  if (specifier.startsWith('./') && specifier.slice(2).includes('/')) return '跨目录引用请使用 @/'
  if (target) return checkDirection(file, target)
}

const findCycles = (graph: Graph) => {
  const complete = new Set<string>()
  const stack: string[] = []
  const cycles: string[] = []
  const visit = (file: string) => {
    if (complete.has(file)) return
    const at = stack.indexOf(file)
    if (at >= 0) {
      cycles.push([...stack.slice(at), file].join(' → '))
      return
    }
    stack.push(file)
    for (const next of graph.get(file) ?? []) {
      visit(next)
    }
    stack.pop()
    complete.add(file)
  }
  for (const file of graph.keys()) {
    visit(file)
  }
  return cycles
}

/**
 * 校验以 src 为根的文件集合，返回违规依赖、静态运行环、类型引用环与依赖数量。
 * @example inspectDependencies(new Map([['shared/point.ts','export type Point = [number, number]']]))
 */
const inspectDependencies = (files: Sources) => {
  const violations: string[] = []
  const graph: Graph = new Map()
  const all: Graph = new Map()
  let edges = 0
  for (const [file, source] of files) {
    const text = scriptSource(file, source)
    const { names, lazy, types } = importNames(text)
    const runtime = file.endsWith('.d.ts')
      ? new Set<string>()
      : importNames(
          ts.transpileModule(text, {
            compilerOptions: {
              target: ts.ScriptTarget.ES2022,
              module: ts.ModuleKind.ESNext,
            },
          }).outputText,
        ).names
    const dependencies = new Set<string>()
    graph.set(file, dependencies)
    const links = new Set<string>()
    all.set(file, links)
    for (const specifier of new Set([...names, ...lazy, ...types])) {
      const isLocal = specifier.startsWith('.') || specifier.startsWith('@/')
      const target = isLocal ? resolveLocal(file, specifier, files) : undefined
      const issue = inspectLayer(file, specifier, target)
      if (issue) {
        violations.push(file + ' → ' + specifier + '，' + issue)
      }
      if (!target || specifier.includes('?') || /\.(css|less|svg|png|html|json)$/.test(target)) {
        continue
      }
      if (!files.has(target)) {
        violations.push(file + ' → ' + specifier + '，文件不存在')
        continue
      }
      if (names.has(specifier) || types.has(specifier)) {
        links.add(target)
      }
      if (runtime.has(specifier) && !dependencies.has(target)) {
        edges++
        dependencies.add(target)
      }
    }
  }
  const cycles = findCycles(graph)
  const running = new Set(cycles)
  const typeCycles = findCycles(all).filter((chain) => !running.has(chain))
  return { violations, cycles, typeCycles, edges }
}
export { inspectDependencies }
