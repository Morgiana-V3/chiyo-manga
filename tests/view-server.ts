/** 在 Node 测试中编译 Vue 与 Less，测试结束后释放 Vite 服务。 */
import { resolve } from 'node:path'
import type { TestContext } from 'node:test'

/** 以 ESM 加载 Vite。经 tsx 转译的 CommonJS 入口会改写 Less 工作线程引用的局部函数。 */
const createViewServer = async (context: TestContext) => {
  const { createServer } = await import('vite')
  const { default: vue } = await import('@vitejs/plugin-vue')
  const server = await createServer({
    configFile: false,
    resolve: { alias: { '@': resolve('src') } },
    plugins: [vue()],
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  })
  context.after(() => server.close())
  return server
}

export { createViewServer }
