/** 验证错误出口只传递可公开的信息，调用方不必解析提示语。 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { z } from 'zod'

import { failureService } from '@/main/lib/failure'
import { UserIssue } from '@/shared/outcome'

test('错误按代码区分，系统消息和校验输入不会进入前台结果', () => {
  const source = 'private-path / token-for-test'
  const exception = Object.assign(new Error(source), { code: 'ENOSPC' })
  const input = z.object({ value: z.number() }).safeParse({ value: source })
  const failures = [
    failureService.describe(exception),
    failureService.describe(input.error),
    failureService.describe(new Error(source)),
  ]
  assert.deepEqual(
    failures.map((item) => item.code),
    ['DISK_FULL', 'INVALID_INPUT', 'INTERNAL_ERROR'],
  )
  for (const result of failures) {
    assert.equal(result.success, false)
    assert.ok(!JSON.stringify(result).includes(source))
  }
})

test('业务错误可以修改提示文字而不改变程序判断', () => {
  for (const message of ['工程已变化', '请重新读取工程快照']) {
    assert.deepEqual(failureService.describe(new UserIssue(message, 'PROJECT_CHANGED')), {
      success: false,
      code: 'PROJECT_CHANGED',
      message,
    })
  }
})
