/** 组装 GPT 生图和编辑请求，校验返回图片并按队列快照写入画布。 */
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'

import { inspectServiceError } from '@/main/lib/service-response'
import { mediaLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { findGptImageCard, resolveBlocking, type GptImageCard } from '@/shared/board/element'
import { blockingDescription } from '@/shared/blocking/scene-blocking'
import { stageGuideImage } from '@/main/module/asset'
import { cleanCredential, parseBaseUrl } from '@/main/module/settings'
import type { ProjectStore } from '@/main/module/project'
import { readBoundedResponse } from '@/main/lib/http'

import { BoardImageQueue, type QueueOptions } from './nai-v5'

const limitMessage = 'GPT 生图返回图片超过 ' + mediaLimits.imageSizeMb + 'MB 限制'

const multipart = (fields: Record<string, string>, images: Buffer[], fieldName: string) => {
  const boundary = 'chiyo-' + randomUUID()
  const parts: Buffer[] = []
  for (const [key, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
      ),
    )
  }
  for (const [index, image] of images.entries()) {
    const filename = 'reference-' + (index + 1) + '.png'
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      image,
      Buffer.from('\r\n'),
    )
  }
  parts.push(Buffer.from('--' + boundary + '--\r\n'))
  return { body: Buffer.concat(parts), contentType: 'multipart/form-data; boundary=' + boundary }
}

const imageValue = ({
  value,
  isRawBase64 = false,
}: {
  value: unknown
  isRawBase64?: boolean
}): string | undefined => {
  if (typeof value === 'string') {
    const text = value.trim()
    const markdown = text.match(/!\[[^\]]*\]\(\s*<?((?:https?:\/\/|data:image\/)[^\s)>]+)>?\s*\)/i)
    if (markdown) {
      return markdown[1]
    }
    if (/^(?:data:image\/|https?:\/\/)/i.test(text)) {
      return text
    }
    if (isRawBase64 && /^[A-Za-z0-9+/\s]+=*$/u.test(text)) {
      return text
    }
    return
  }
  if (Array.isArray(value)) {
    for (const part of value) {
      const found = imageValue({ value: part, isRawBase64: isRawBase64 })
      if (found) {
        return found
      }
    }
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const key of [
      'b64_json',
      'result',
      'url',
      'image_url',
      'images',
      'output',
      'data',
      'choices',
      'message',
      'content',
      'text',
    ]) {
      const found = imageValue({
        value: record[key],
        isRawBase64: ['b64_json', 'result', 'images', 'output'].includes(key),
      })
      if (found) {
        return found
      }
    }
  }
}

const resultPng = async ({
  response,
  fetchImpl,
  signal,
}: {
  response: Response
  fetchImpl: typeof fetch
  signal: AbortSignal
}) => {
  let bytes: Buffer
  if (response.headers.get('content-type')?.toLowerCase().startsWith('image/')) {
    bytes = await readBoundedResponse(response, mediaLimits.imageBytes, limitMessage)
  } else {
    const json = await readBoundedResponse(response, mediaLimits.imageJsonBytes, limitMessage)
    const payload = JSON.parse(json.toString('utf8'))
    const value = imageValue({ value: payload })
    if (!value) {
      throw new UserIssue(
        'GPT 生图 · HTTP ' + response.status + ' · 响应中缺少图片，请核对模型与服务端记录。',
        'SERVICE_UNAVAILABLE',
      )
    }
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value)
      if (url.username || url.password) {
        throw new UserIssue('服务返回了无效的图片地址', 'INVALID_INPUT')
      }
      const download = await fetchImpl(url.href, { signal, redirect: 'follow' })
      if (!download.ok) {
        throw (await inspectServiceError(download, 'GPT 图片下载')).issue
      }
      bytes = await readBoundedResponse(download, mediaLimits.imageBytes, limitMessage)
    } else {
      bytes = Buffer.from(value.replace(/^data:image\/[^,]+;base64,/i, ''), 'base64')
    }
  }
  if (bytes.length > mediaLimits.imageBytes) {
    throw new UserIssue(limitMessage, 'SERVICE_UNAVAILABLE')
  }
  const png = await sharp(bytes, { limitInputPixels: mediaLimits.imagePixels })
    .rotate()
    .png()
    .toBuffer()
  if (png.length > mediaLimits.imageBytes) {
    throw new UserIssue(limitMessage, 'SERVICE_UNAVAILABLE')
  }
  return png
}

/**
 * 根据是否带参考图调用 POST /images/edits 或 POST /images/generations。
 * @example await requestGptImage(request)
 */
export const requestGptImage = async ({
  base,
  token,
  fields,
  images,
  fetchImpl,
  signal,
}: {
  base: string
  token: string
  fields: { model: string; prompt: string; size?: string }
  images: Buffer[]
  fetchImpl: typeof fetch
  signal: AbortSignal
}) => {
  const { model, prompt, size = 'auto' } = fields
  signal.throwIfAborted()
  const post = (path: string, body: RequestInit['body'], contentType: string) => {
    return fetchImpl(base + path, {
      method: 'POST',
      signal,
      redirect: 'follow',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': contentType },
      body,
    })
  }
  const edit = (fieldName: string) => {
    const form = multipart(fields, images, fieldName)
    return post('/images/edits', form.body, form.contentType)
  }
  let response = images.length
    ? await edit(images.length === 1 ? 'image' : 'image[]')
    : await post('/images/generations', JSON.stringify(fields), 'application/json')
  if (!response.ok) {
    let diagnostic = await inspectServiceError(response, 'GPT 生图', token)
    // 某些兼容网关把不接受 image[] 的 422 也归为端点不支持，允许改用重复 image 字段一次。
    const canChangeField =
      diagnostic.isImageFieldRejected || (response.status === 422 && diagnostic.isEndpointRejected)
    if (images.length > 1 && canChangeField) {
      signal.throwIfAborted()
      response = await edit('image')
      if (response.ok) return resultPng({ response, fetchImpl, signal })
      diagnostic = await inspectServiceError(response, 'GPT 生图', token)
    }
    if (!diagnostic.isEndpointRejected) {
      throw diagnostic.issue
    }
    signal.throwIfAborted()
    const content = [
      { type: 'text', text: size === 'auto' ? prompt : prompt + '\n画幅：' + size },
      ...images.map((image) => ({
        type: 'image_url',
        image_url: { url: 'data:image/png;base64,' + image.toString('base64') },
      })),
    ]
    response = await post(
      '/chat/completions',
      JSON.stringify({ model, messages: [{ role: 'user', content }] }),
      'application/json',
    )
    if (!response.ok) {
      throw (await inspectServiceError(response, 'GPT 生图对话接口', token)).issue
    }
  }
  return resultPng({ response, fetchImpl, signal })
}

export class GptImageQueue extends BoardImageQueue<GptImageCard> {
  /**
   * 创建 GPT 生图队列，在加入任务时核对提示词和参考图。
   * @example new GptImageQueue(store, options)
   */
  constructor(store: ProjectStore, options: QueueOptions = {}) {
    super({
      store,
      options,
      adapter: {
        kind: 'gpt-image',
        findCard: findGptImageCard,
        createRequest: ({ card, settings, project, path }) => {
          const token = cleanCredential(settings.gptImageApiKey)
          if (!token) {
            throw new UserIssue('请先设置 GPT 生图 API Key')
          }
          const { model, size, references } = card.recipe
          if (!card.recipe.prompt.trim()) {
            throw new UserIssue('请填写生图提示词')
          }
          const layout = resolveBlocking(project, card.blocking)
          const isGuideEnabled = !!card.blocking?.sceneGuide
          if (isGuideEnabled && references.length >= 16) {
            throw new UserIssue('请为灰模取景图留出一张参考图的位置')
          }
          const prompt = [
            card.recipe.prompt,
            layout && blockingDescription(layout),
            isGuideEnabled &&
              '最后一张图是灰模取景图。只沿用建筑结构、透视、人物落点与遮挡。人物和画风以其他设定为准，不画出灰模或彩色占位人。',
          ]
            .filter(Boolean)
            .join('\n\n')
          const base = parseBaseUrl(settings.gptImageBaseUrl).href.replace(/\/+$/, '')
          const sources = references.map((ref) => {
            const asset = project.assets.find((asset) => asset.id === ref.assetId)
            const crop = asset?.referenceViews?.find((view) => view.id === ref.viewId)
            if (!asset || (ref.viewId && !crop)) {
              throw new UserIssue('参考图或局部取景不存在')
            }
            return { path: path(asset.id), crop }
          })
          const provenance = sources.length ? 'GPT 参考图编辑' : 'GPT 文生图'
          return {
            name: 'GPT 生图工作稿',
            provenance: isGuideEnabled ? 'GPT 灰模参考图编辑' : provenance,
            async generate(fetchImpl, signal) {
              const fields = { model, prompt, ...(size === 'auto' ? {} : { size }) }
              const images: Buffer[] = []
              for (const source of sources) {
                signal.throwIfAborted()
                const image = sharp(source.path)
                if (source.crop) {
                  const { left, top, width, height } = source.crop
                  image.extract({ left, top, width, height })
                }
                images.push(await image.png().toBuffer())
              }

              if (isGuideEnabled) {
                images.push(await stageGuideImage(layout))
              }
              return requestGptImage({ base, token, fields, images, fetchImpl, signal })
            },
          }
        },
      },
    })
  }
}
