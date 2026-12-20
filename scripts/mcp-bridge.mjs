/** 在标准输入输出与当前千代桌面实例之间转发 MCP 消息，拒绝把既有会话转交给重启后的实例。 */
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const descriptorPath = process.argv[2]
if (!descriptorPath) {
  process.stderr.write('用法：node mcp-bridge.mjs <Chiyo 数据目录/bridge.json>\n')
  process.exit(1)
}
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
let session
for await (const line of lines) {
  let request
  try {
    request = JSON.parse(line)
    if (!session && request.method !== 'initialize') {
      throw new Error('请先 initialize')
    }
    let descriptor
    try {
      descriptor = JSON.parse(readFileSync(descriptorPath, 'utf8'))
    } catch {
      throw new Error(
        '未找到运行中的千代实例，请打开软件并重新连接。若使用了仅本次启动的配置，请重新复制。',
      )
    }
    if (
      !Number.isInteger(descriptor.port) ||
      descriptor.port < 1 ||
      descriptor.port > 65535 ||
      typeof descriptor.token !== 'string' ||
      !descriptor.token
    ) {
      throw new Error('连接信息无效，请重新复制千代 MCP 配置。')
    }
    // 应用重启后，同一个配置目录可能指向另一个进程。已经初始化的会话不能移交给新实例。
    if (
      session &&
      (descriptor.token !== session.token ||
        descriptor.port !== session.port ||
        descriptor.pid !== session.pid)
    ) {
      throw new Error('千代已重启，请重新连接 MCP，读取画布后再继续。')
    }
    const response = await fetch(`http://127.0.0.1:${descriptor.port}/rpc`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${descriptor.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(120000),
    })
    if (!response.ok) {
      throw new Error(`连接失败：${response.status}`)
    }
    if (response.status !== 204) {
      const reply = await response.text()
      if (request.method === 'initialize' && JSON.parse(reply).result) {
        session = descriptor
      }
      if (request.id !== undefined) {
        process.stdout.write(`${reply}\n`)
      }
    }
  } catch (error) {
    if (request?.id !== undefined) {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: request.id, error: { code: -32000, message: `千代桌面连接失败。未知写入请先查询记录，不要重试。${error.message}` } })}\n`,
      )
    } else {
      process.stderr.write(`${error.message}\n`)
    }
  }
}
