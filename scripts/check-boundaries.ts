/** 扫描桌面工程各进程和共享代码的依赖方向，阻止同层运行环进入构建。 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { inspectDependencies } from './check/dependency-graph'
import { inspectPublicDocumentation } from './check/public-documentation'
import { inspectSource } from './check/source-style'

const sources = new Map<string, string>()
for (const file of readdirSync('src', { recursive: true, withFileTypes: true })) {
  if (!file.isFile() || !/\.(ts|vue|js)$/.test(file.name)) {
    continue
  }
  const path = join(file.parentPath, file.name)
  sources.set(relative('src', path).replaceAll('\\', '/'), readFileSync(path, 'utf8'))
}
const { violations, cycles, typeCycles, edges } = inspectDependencies(sources)
for (const [file, source] of sources) {
  violations.push(...inspectSource(file, source))
  if (file.endsWith('.ts') && !file.endsWith('.d.ts')) {
    violations.push(...inspectPublicDocumentation(file, source))
  }
}
if (violations.length || cycles.length || typeCycles.length) {
  throw new Error(
    [
      ...violations,
      ...cycles.map((chain) => '运行时依赖环 ' + chain),
      ...typeCycles.map((chain) => '含类型引用的依赖环 ' + chain),
    ].join('\n'),
  )
}
process.stdout.write(
  '依赖检查通过，共 ' +
    sources.size +
    ' 份源码、' +
    edges +
    ' 条静态运行依赖，未发现跨层违规、运行时依赖环或类型引用环。\n',
)
