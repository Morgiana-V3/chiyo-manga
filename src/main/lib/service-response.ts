/** 从外部服务响应中提取可操作的判断条件，原始正文只在当前检查中使用。 */
import { networkLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'

import { readBoundedResponse } from './http'

const hints: Record<number, string> = {
  400: '请求参数无效，请核对模型和图片设置',
  401: 'API Key 无效或已过期，请检查当前服务的密钥',
  402: '余额或订阅不足，请核对账户额度',
  403: '没有访问权限，请检查密钥和模型权限',
  404: '接口不存在，请检查服务地址',
  405: '服务不支持当前请求方式，请检查接口设置',
  408: '请求超时，请核对服务端记录后再决定是否重试',
  413: '请求内容过大，请减少参考图或缩小图片尺寸',
  422: '服务无法处理当前参数，请核对模型和图片设置',
  429: '请求过于频繁，请稍后重试',
}

// 兼容服务可能用字符串、数组或嵌套的错误对象，不遍历请求快照和其他用户数据。
const messages = (data: unknown, depth = 0): string[] => {
  if (depth > 5) return []
  if (typeof data === 'string') return [data.trim()]
  if (Array.isArray(data)) return data.flatMap((value) => messages(value, depth + 1))
  if (!data || typeof data !== 'object') return []
  const record = data as Record<string, unknown>
  return ['message', 'error', 'detail', 'code', 'msg'].flatMap((key) =>
    messages(record[key], depth + 1),
  )
}

const diagnostics = async (response: Response) => {
  let text: string
  try {
    const bytes = await readBoundedResponse(response, networkLimits.diagnosticBytes)
    text = bytes.toString('utf8').trim()
  } catch {
    // 状态码依然有效。无法确认具体拒绝原因时，禁止按正文自动补发。
    return []
  }
  try {
    return messages(JSON.parse(text))
  } catch {
    // 部分网关以纯文本返回端点或并发诊断，只按受支持的模式识别。
    return [text]
  }
}

const rejectsEndpoint = (detail: string) => {
  const hasEndpointName = /endpoint|route|\/images\/(?:edits|generations)|接口|端点/i.test(detail)
  const isUnavailable =
    /not (?:supported|found|implemented)|unsupported|unknown (?:endpoint|route)|does not support|不支持|不存在/i.test(
      detail,
    )
  return (
    (hasEndpointName && isUnavailable) ||
    /(?:only supports?|use|仅支持|请使用).{0,60}chat\/completions/i.test(detail)
  )
}

const rejectsImageField = (text: string) => {
  // 网关可能回显 data:image 或文件名，只有明确指向字段的拒绝才能改变上传形式。
  const field = text.trim().replace(/["'`]/g, '')
  return (
    /^(?:the )?image(?:\[\])?(?: field| parameter)? (?:is )?(?:required|missing|unknown|unsupported|not allowed)\b/i.test(
      field,
    ) ||
    /^(?:missing|unknown|unsupported|unexpected) (?:required )?(?:field|parameter|argument)[\s:]+image(?:\[\])?(?:\s|[.,]|$)/i.test(
      field,
    ) ||
    /^(?:缺少|不支持|未知)(?:图片)?(?:字段|参数)[\s:：]*image(?:\[\])?(?:\s|[。,.]|$)/i.test(field)
  )
}

/**
 * 按状态码和已知诊断识别请求被拒的原因，返回可公开的错误和单独的兼容处理条件。
 * @example const diagnostic = await inspectServiceError(response, 'GPT 生图', token)
 */
const inspectServiceError = async (response: Response, service: string, key?: string) => {
  const { status } = response
  const lines = await diagnostics(response)
  const hasInvalidFields = status === 400 || status === 422
  const isEndpointRejected =
    [404, 405, 501].includes(status) || (hasInvalidFields && lines.some(rejectsEndpoint))
  const isImageFieldRejected = hasInvalidFields && lines.some(rejectsImageField)
  const isConcurrencyLocked =
    status === 429 && lines.some((line) => /^Concurrent generation is locked[.!]?$/i.test(line))
  let hint = hints[status] ?? '请求失败，请检查服务地址和当前配置'
  if (status >= 500) {
    hint = '服务端暂时不可用，请核对服务端记录后再决定是否重试'
  } else if (status === 401 && service === 'NovelAI') {
    hint = 'Token 无效或已被重新生成，请在 NovelAI 账户设置重新获取 Persistent API Token'
  } else if (isConcurrencyLocked) {
    hint = '上一次生成尚未结束，请等待当前任务完成'
  }
  // 保留作者熟悉的诊断标记，禁止把网关的自由文本或回显的其他凭据带入工程。
  if (status === 401 && key && lines.some((line) => line === 'invalid ' + key)) {
    hint += ' · invalid [已隐藏]'
  }
  if (status === 429 && lines.some((line) => /^rate limit\b/i.test(line))) {
    hint += ' · rate limit'
  }
  const issue = new UserIssue(service + ' · HTTP ' + status + ' · ' + hint, 'SERVICE_UNAVAILABLE')
  return { issue, isEndpointRejected, isImageFieldRejected, isConcurrencyLocked }
}

export { inspectServiceError }
