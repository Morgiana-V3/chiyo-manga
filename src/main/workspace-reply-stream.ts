// The model returns a JSON document inside the completion. Only the top-level
// reply string is displayable while that document is still incomplete.
function replyReader() {
  let depth = 0
  let expectingKey = false
  let key = ''
  let string: 'key' | 'reply' | 'skip' | undefined
  let escape = ''
  return (chunk: string) => {
    let delta = ''
    for (let char of chunk) {
      if (string) {
        if (escape) {
          escape += char
          if (escape[1] === 'u' && escape.length < 6) continue
          if (string !== 'skip') char = JSON.parse('"' + escape + '"') as string
          escape = ''
        } else if (char === '\\') {
          escape = char
          continue
        } else if (char === '"') {
          string = undefined
          continue
        }
        if (string === 'key') key += char
        if (string === 'reply') delta += char
      } else if (char === '{' || char === '[') {
        depth++
        expectingKey = depth === 1
      } else if (char === '}' || char === ']') {
        depth--
      } else if (char === ',' && depth === 1) {
        expectingKey = true
      } else if (char === '"' && depth > 0) {
        if (depth === 1 && expectingKey) {
          string = 'key'
          key = ''
          expectingKey = false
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
  if (!reader) throw new Error('对话服务没有返回内容')
  const decoder = new TextDecoder()
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  let pending = ''
  let data: string[] = []
  let bytes = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      signal.throwIfAborted()
      bytes += value?.byteLength ?? 0
      if (bytes > 16 * 1024 * 1024) throw new Error('回复流过长')
      pending += decoder.decode(value, { stream: !done })
      // A trailing CR may be half of a CRLF split between network chunks.
      const end = !done && pending.endsWith('\r') ? pending.length - 1 : pending.length
      const lines = pending.slice(0, end).split(/\r\n|\r|\n/)
      pending = lines.pop()! + pending.slice(end)
      if (done) lines.push(pending, '')
      for (const line of lines) {
        if (!line && data.length) {
          yield data.join('\n')
          data = []
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''))
        }
      }
      if (done) break
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

export async function readWorkspaceReplyStream(
  response: Response,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<string> {
  const readReply = replyReader()
  let content = ''
  let finished = false
  for await (const data of eventData(response, signal)) {
    if (data.trim() === '[DONE]') {
      finished = true
      break
    }
    const event = JSON.parse(data)
    if (event.error) throw new Error('回复流中断')
    if (event.type === 'message_stop') {
      finished = true
      break
    }
    if (event.type === 'message_delta' && event.delta?.stop_reason === 'max_tokens')
      throw new Error('回复流不完整')
    const choice = event.choices?.[0]
    if (choice?.finish_reason) {
      if (choice.finish_reason !== 'stop') throw new Error('回复流不完整')
      finished = true
    }
    const chunk =
      event.type === 'content_block_delta' && event.delta?.type === 'text_delta'
        ? event.delta.text
        : choice?.delta?.content
    if (typeof chunk !== 'string') continue
    content += chunk
    if (content.length > 1024 * 1024) throw new Error('回复内容过长')
    const text = readReply(chunk)
    if (text) onText(text)
  }
  if (!finished) throw new Error('回复流不完整')
  return content
}
