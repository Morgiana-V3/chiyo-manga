import { readBoundedResponse } from './nai-v5'

const endpoint = 'https://go.penguin.ooo/api/v1/stream'
const limit = 48 * 1024 * 1024
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

// MMSP sends a stream of previews followed by a self-contained inline_data.done.
// Never concatenate the previews or follow a file URL provided in a response.
export function bananaResult(stream: string) {
  for (const chunk of stream.split(/\r?\n\r?\n/)) {
    const data = chunk
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n')
    if (!data || data === '[DONE]') continue
    let event
    try {
      event = JSON.parse(data)
    } catch {
      throw new Error('Banana 3 的回包不完整，请检查网络。')
    }
    if (event?.error || event?.event_type === 'error')
      throw new Error('Banana 3 未完成修稿，请检查服务额度和模型权限。')
    if (!Array.isArray(event?.content_items)) continue
    for (const item of event.content_items) {
      if (
        item?.type !== 'inline_data.done' ||
        !imageTypes.has(item.mime_type) ||
        typeof item.data !== 'string'
      )
        continue
      if (
        !item.data ||
        item.data.length > 40 * 1024 * 1024 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)
      )
        throw new Error('Banana 3 返回的图片数据无效或过大。')
      return Buffer.from(item.data, 'base64')
    }
  }
  throw new Error('Banana 3 未返回完整图片，原稿未改动。')
}

export async function requestBananaImage(
  prompt: string,
  images: Buffer[],
  key: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    signal,
    body: JSON.stringify({
      model: 'gemini-nano-banana-3',
      messages: [
        {
          role: 'user',
          content_items: [
            { type: 'text.done', text: prompt },
            ...images.map((image) => ({
              type: 'inline_data.done',
              mime_type: 'image/png',
              data: image.toString('base64'),
            })),
          ],
        },
      ],
      config: { image_config: { aspect_ratio: '1:1', resolution: '1K' } },
    }),
  })
  if (!response.ok) {
    await response.body?.cancel()
    let hint = '请检查服务状态和可用额度'
    if (response.status === 429) hint = '请求过于频繁，稍后再试'
    if ([401, 403].includes(response.status)) hint = '请检查密钥和模型权限'
    throw new Error('Penguin Go · HTTP ' + response.status + ' · ' + hint)
  }
  const data = await readBoundedResponse(response, limit, 'Banana 3 返回数据过大，原稿未改动。')
  return bananaResult(data.toString('utf8'))
}
