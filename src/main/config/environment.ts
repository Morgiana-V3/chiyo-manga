/** 主进程的部署配置。启动项和凭据按需读取，不缓存或记录密钥。 */
import { version } from '#manifest'

const environment = {
  /** 向外部 Agent 报告与应用构建一致的版本。 */
  version,
  /** 开发环境中渲染页面的地址，未指定时加载打包后的页面。 */
  get rendererUrl() {
    return process.env.ELECTRON_RENDERER_URL
  },
  /** 可选的调试端口，未设置时应用不主动开启调试端口。 */
  get debugPort() {
    return process.env.CHIYO_DEBUG_PORT
  },
  /** 系统提供的 OpenAI 密钥，两端去空格，未设置时返回空字符串。 */
  get openAiKey() {
    return process.env.OPENAI_API_KEY?.trim() ?? ''
  },
}

export { environment }
