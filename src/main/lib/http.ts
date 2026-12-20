/** 根据主进程运行环境选择请求实现，共用上层传入的请求参数和取消信号。 */
import { UserIssue } from '@/shared/outcome'

/**
 * 从主进程发起网络请求，在 Electron 内沿用应用的网络配置。
 * @example await mainFetch(input, init)
 */
export const mainFetch: typeof fetch = async (input, init) => {
  if (process.versions.electron && process.type === 'browser') {
    const electron = await import('electron')
    const net = electron.net ?? electron.default?.net
    return net.fetch(input instanceof URL ? input.href : input, init)
  }
  return globalThis.fetch(input, init)
}

/**
 * 释放无需继续读取的响应体，连接已关闭时保留原来的业务失败。
 * @example await cancelResponse(response)
 */
export const cancelResponse = async (response: Response) => {
  try {
    await response.body?.cancel()
  } catch {
    // 关闭或被中止的连接不能再次取消，仍然需要报告首次失败。
  }
}

/**
 * 按字节上限读取响应，服务未声明长度时逐块累计，超限即停止。
 * @example const bytes = await readBoundedResponse(response, 8 * 1024 * 1024)
 */
export const readBoundedResponse = async (
  response: Response,
  limit: number,
  message = '服务返回内容过大，已停止读取。',
): Promise<Buffer> => {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    await cancelResponse(response)
    throw new UserIssue(message, 'SERVICE_UNAVAILABLE')
  }
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength > limit) {
      throw new UserIssue(message, 'SERVICE_UNAVAILABLE')
    }
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done: isDone, value } = await reader.read()
      if (isDone) {
        break
      }
      if (!value) {
        continue
      }
      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => {
          // 中断后的连接可能已经关闭，保留触发停止读取的超限原因。
        })
        throw new UserIssue(message, 'SERVICE_UNAVAILABLE')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, total)
}
