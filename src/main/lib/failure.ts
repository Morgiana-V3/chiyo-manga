/** 在主进程出口分离可恢复的业务失败、系统错误和脱敏诊断。 */
import { ZodError } from 'zod'

import { outcome, UserIssue, type Failure, type FailureCode } from '@/shared/outcome'

const fileErrors = new Map<string, [FailureCode, string]>([
  ['ENOENT', ['FILE_NOT_FOUND', '找不到文件或目录，请确认位置后重试。']],
  ['EEXIST', ['FILE_CONFLICT', '目标文件已存在，请换一个文件名。']],
  ['EISDIR', ['FILE_CONFLICT', '目标是文件夹，请选择文件名。']],
  ['EBUSY', ['FILE_CONFLICT', '文件正被占用，请关闭占用它的程序后重试。']],
  ['EPERM', ['ACCESS_DENIED', '文件被占用或无法访问，请检查权限或更换保存位置。']],
  ['EACCES', ['ACCESS_DENIED', '没有访问权限，请选择其他位置。']],
  ['ENOSPC', ['DISK_FULL', '磁盘空间不足，请释放空间或更换保存位置。']],
  ['ENOTSUP', ['UNSUPPORTED_STORAGE', '此位置不支持安全写入，请选择本地目录。']],
])

const systemCode = (error: unknown) => {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined
  return typeof error.code === 'string' && /^[A-Z_0-9]{2,32}$/.test(error.code)
    ? error.code
    : undefined
}

/**
 * 将异常转换为带稳定错误码和可公开提示的失败结果。
 * @example failureService.describe(error)
 */
const describe = (error: unknown): Failure => {
  if (error instanceof UserIssue) return outcome.failure(error.code, error.message)
  if (error instanceof ZodError)
    return outcome.failure('INVALID_INPUT', '输入的字段缺失或格式有误，请核对参数。')
  if (error instanceof Error && error.name === 'AbortError') {
    return outcome.failure('REQUEST_CANCELLED', '操作已取消。')
  }

  if (error instanceof Error && error.name === 'TimeoutError') {
    return outcome.failure(
      'SERVICE_UNAVAILABLE',
      '服务响应超时，请核对服务端记录后再决定是否重试。',
    )
  }
  const known = fileErrors.get(systemCode(error) ?? '')
  if (known) return outcome.failure(...known)
  return outcome.failure('INTERNAL_ERROR', '操作未完成，请检查当前工程和文件状态。')
}

/**
 * 记录操作名、错误码和校验位置并返回安全提示，日志不保存用户输入、路径或令牌。
 * @example const failure = failureService.report('assets.import', error)
 */
const report = (operation: string, error: unknown) => {
  const result = describe(error)
  if (!(error instanceof UserIssue)) {
    const locations =
      error instanceof ZodError
        ? error.issues.slice(0, 3).map((issue) => ({ code: issue.code, depth: issue.path.length }))
        : undefined
    console.warn('千代操作失败', {
      operation,
      code: result.code,
      system: systemCode(error),
      locations,
      type: error instanceof Error ? error.constructor.name : typeof error,
    })
  }
  return result
}

/**
 * 按统一规则记录桌面操作失败，向调用方提供可安全展示的说明。
 * @example const failure = failureService.report('assets.import', error)
 */
const failureService = { describe, report }
export { failureService }
