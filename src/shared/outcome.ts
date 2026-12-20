/** 定义业务成功和失败的统一契约，只允许明确标记的业务说明跨出进程。 */
const failureCodes = [
  'INVALID_INPUT',
  'PROJECT_CHANGED',
  'WORKSPACE_BUSY',
  'ACTION_REJECTED',
  'FILE_NOT_FOUND',
  'FILE_CONFLICT',
  'ACCESS_DENIED',
  'DISK_FULL',
  'UNSUPPORTED_STORAGE',
  'REQUEST_CANCELLED',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const
type FailureCode = (typeof failureCodes)[number]

type Failure = {
  /** 失败结果的判别值，固定为 false。 */
  success: false
  /** 供调用程序判断和分支处理的稳定错误码。 */
  code: FailureCode
  /** 可以向作者显示的说明，业务判断使用错误码。 */
  message: string
}
type Outcome<T> =
  | {
      /** 成功结果的判别值，固定为 true。 */
      success: true
      /** 当前动作返回的有效载荷，无返回值时为 undefined。 */
      data: T
    }
  | Failure

/** 面向作者的业务说明。原始异常、请求和凭据不得作为消息传入。 */
class UserIssue extends Error {
  /** 业务异常的稳定错误标识，默认 ACTION_REJECTED。 */
  readonly code: FailureCode

  /**
   * 创建可向用户展示的业务异常，默认错误码为 ACTION_REJECTED。
   * @example throw new UserIssue('请先选择画格', 'INVALID_INPUT')
   */
  constructor(message: string, code: FailureCode = 'ACTION_REJECTED') {
    super(message)
    this.code = code
  }
}

/**
 * 将当前操作的返回值封装为成功结果。
 * @example outcome.success({ imported: 2 })
 */
const success = <T>(data: T): Outcome<T> => ({ success: true, data })

/**
 * 将可公开的错误码和说明转换为可跨进程传递的失败结果。
 * @example outcome.failure('PROJECT_CHANGED', '工程已切换，请刷新后重试')
 */
const failure = (code: FailureCode, message: string): Failure => ({ success: false, code, message })

// Electron 隔离世界会丢弃自定义 Error 的字段。跨边界只传递已经脱敏的普通失败对象。
const isFailure = (value: unknown): value is Failure => {
  if (!value || typeof value !== 'object' || value instanceof Error) return false
  return (
    'success' in value &&
    value.success === false &&
    'code' in value &&
    typeof value.code === 'string' &&
    failureCodes.some((code) => value.code === code) &&
    'message' in value &&
    typeof value.message === 'string'
  )
}

/**
 * 保留已核验的业务错误，对未知异常使用调用方提供的安全说明。
 * @example outcome.fromIssue(error, '保存失败，请重试')
 */
const fromIssue = (error: unknown, fallback = '未能完成当前操作，请核对工程。'): Failure => {
  if (error instanceof UserIssue || isFailure(error)) return failure(error.code, error.message)
  if (error instanceof Error && error.name === 'AbortError')
    return failure('REQUEST_CANCELLED', '操作已取消。')
  return failure('INTERNAL_ERROR', fallback)
}

/**
 * 取出成功结果的数据，失败时抛出保留错误码和安全说明的业务异常。
 * @example const data = outcome.unwrap(result)
 */
const unwrap = <T>(result: Outcome<T>): T => {
  if (result.success) return result.data
  if (isFailure(result)) {
    throw new UserIssue(result.message, result.code)
  }
  throw new UserIssue('未能识别操作结果，请核对当前工程。', 'INTERNAL_ERROR')
}

/**
 * 提供可跨进程传递的成功或失败结果，并保留可供程序判断的错误码。
 * @example outcome.failure('PROJECT_CHANGED', '工程已切换，请刷新后重试')
 */
const outcome = { success, failure, fromIssue, unwrap }

export { outcome, UserIssue }
export type { Failure, FailureCode, Outcome }
