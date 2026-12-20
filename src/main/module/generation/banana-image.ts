/** 把局部修补输入转为 Banana 图像请求，从服务响应中提取结果图。 */
import { services } from '@/main/config/services'
import { mediaLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'

import { readBoundedResponse, cancelResponse } from '@/main/lib/http'

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

// MMSP 最终的 inline_data.done 已含完整图像。跳过前面的预览，也不访问响应中的文件地址。
/**
 * 从流式消息中提取 Banana 修稿结果，回包不完整时提示重试。
 * @example bananaResult(stream)
 */
export const bananaResult = (stream: string) => {
  for (const chunk of stream.split(/\r?\n\r?\n/)) {
    const data = chunk
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trimStart())
      .join('\n')
    if (!data || data === '[DONE]') {
      continue
    }
    let event
    try {
      event = JSON.parse(data)
    } catch {
      throw new UserIssue('Banana 3 的回包不完整，请检查网络。')
    }
    if (event?.error || event?.event_type === 'error') {
      throw new UserIssue('Banana 3 未完成修稿，请检查服务额度和模型权限。')
    }
    if (!Array.isArray(event?.content_items)) {
      continue
    }
    for (const item of event.content_items) {
      if (
        item?.type !== 'inline_data.done' ||
        !imageTypes.has(item.mime_type) ||
        typeof item.data !== 'string'
      ) {
        continue
      }
      if (
        !item.data ||
        item.data.length > mediaLimits.imageBase64Length ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)
      ) {
        throw new UserIssue('Banana 3 返回的图片数据无效或过大。', 'INVALID_INPUT')
      }
      return Buffer.from(item.data, 'base64')
    }
  }
  throw new UserIssue('Banana 3 未返回完整图片，原稿未改动。')
}

/**
 * 通过 POST /api/v1/stream 发送图片及修改要求并读取生成结果。
 * @example await requestBananaImage(request)
 */
export const requestBananaImage = async ({
  prompt,
  images,
  key,
  fetchImpl,
  signal,
}: {
  prompt: string
  images: Buffer[]
  key: string
  fetchImpl: typeof fetch
  signal: AbortSignal
}) => {
  signal.throwIfAborted()
  const response = await fetchImpl(services.bananaStream, {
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
    await cancelResponse(response)
    let hint = '请检查服务状态和可用额度'
    if (response.status === 429) {
      hint = '请求过于频繁，稍后再试'
    }
    if ([401, 403].includes(response.status)) {
      hint = '请检查密钥和模型权限'
    }
    throw new UserIssue(
      'Penguin Go · HTTP ' + response.status + ' · ' + hint,
      'SERVICE_UNAVAILABLE',
    )
  }
  const data = await readBoundedResponse(
    response,
    mediaLimits.bananaResponseBytes,
    'Banana 3 返回数据过大，原稿未改动。',
  )
  return bananaResult(data.toString('utf8'))
}
