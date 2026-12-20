/** 记录桌面端直接使用的固定服务地址，用户自选的服务地址仍由工程设置提供。 */
const services = {
  /** 只有该来源可以使用环境中的 OpenAI 凭据。 */
  openAiOrigin: 'https://api.openai.com',
  /** NovelAI V5 生图及账户状态共用的服务来源。 */
  novelAiOrigin: 'https://image.novelai.net',
  /** Banana 修稿请求的流式服务地址。 */
  bananaStream: 'https://go.penguin.ooo/api/v1/stream',
}
export { services }
