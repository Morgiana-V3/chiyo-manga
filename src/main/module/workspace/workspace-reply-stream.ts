/** 从不同服务的事件流还原增量回复，处理分块、结束标志和取消。 */
import { networkLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'

// 模型在回复里返回 JSON。文档尚未完整时只能展示最外层的回复文本。
const replyReader = () => {
  let depth = 0
  let isExpectingKey = false
  let key = ''
  let string: 'key' | 'reply' | 'skip' | undefined
  let escape = ''
  return (chunk: string) => {
    let delta = ''
    for (let char of chunk) {
      if (string) {
        if (escape) {
          escape += char
          if (escape[1] === 'u' && escape.length < 6) {
            continue
          }
          if (string !== 'skip') {
            char = JSON.parse('"' + escape + '"') as string
          }
          escape = ''
        } else if (char === '\\') {
          escape = char
          continue
        } else if (char === '"') {
          string = undefined
          continue
        }
        if (string === 'key') {
          key += char
        }
        if (string === 'reply') {
          delta += char
        }
      } else if (char === '{' || char === '[') {
        depth++
        isExpectingKey = depth === 1
      } else if (char === '}' || char === ']') {
        depth--
      } else if (char === ',' && depth === 1) {
        isExpectingKey = true
      } else if (char === '"' && depth > 0) {
        if (depth === 1 && isExpectingKey) {
          string = 'key'
          key = ''
          isExpectingKey = false
        } else {
          string = depth === 1 && key === 'reply' ? 'reply' : 'skip'
        }
      }
    }
    return delta
  }
}

async function* eventData(response: Response, signal: AbortSignal) {
  const reader = response.body?.getReader()
  if (!reader) {
    throw new UserIssue('对话服务没有返回内容')
  }
  const decoder = new TextDecoder()
  const cancel = () =>
    void reader.cancel().catch(() => {
      // 已关闭的流无法再次取消，调用方仍会收到原有中断信号。
    })
  signal.addEventListener('abort', cancel, { once: true })
  let pending = ''
  let data: string[] = []
  let bytes = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { value, done: isDone } = await reader.read()
      signal.throwIfAborted()
      bytes += value?.byteLength ?? 0
      if (bytes > networkLimits.replyBytes) {
        throw new UserIssue('回复流过长')
      }
      pending += decoder.decode(value, { stream: !isDone })
      // 分块末尾的回车可能与下一块开头的换行属于同一个换行符。
      const end = !isDone && pending.endsWith('\r') ? pending.length - 1 : pending.length
      const lines = pending.slice(0, end).split(/\r\n|\r|\n/)
      pending = lines.pop()! + pending.slice(end)
      if (isDone) {
        lines.push(pending, '')
      }
      for (const line of lines) {
        if (!line && data.length) {
          yield data.join('\n')
          data = []
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''))
        }
      }
      if (isDone) {
        break
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

/**
 * 逐段读取模型回复，向调用方报告新增文字并响应取消信号。
 * @example await readWorkspaceReplyStream(response, signal, onText)
 */
export const readWorkspaceReplyStream = async (
  response: Response,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<string> => {
  const readReply = replyReader()
  let content = ''
  let isFinished = false
  for await (const data of eventData(response, signal)) {
    if (data.trim() === '[DONE]') {
      isFinished = true
      break
    }
    const event = JSON.parse(data)
    if (event.error) {
      throw new UserIssue('回复流中断')
    }
    if (event.type === 'message_stop') {
      isFinished = true
      break
    }
    if (event.type === 'message_delta' && event.delta?.stop_reason === 'max_tokens') {
      throw new UserIssue('回复流不完整')
    }
    const choice = event.choices?.[0]
    if (choice?.finish_reason) {
      if (choice.finish_reason !== 'stop') {
        throw new UserIssue('回复流不完整')
      }
      isFinished = true
    }
    const chunk =
      event.type === 'content_block_delta' && event.delta?.type === 'text_delta'
        ? event.delta.text
        : choice?.delta?.content
    if (typeof chunk !== 'string') {
      continue
    }
    content += chunk
    if (content.length > networkLimits.replyCharacters) {
      throw new UserIssue('回复内容过长')
    }
    const text = readReply(chunk)
    if (text) {
      onText(text)
    }
  }
  if (!isFinished) {
    throw new UserIssue('回复流不完整')
  }
  return content
}
