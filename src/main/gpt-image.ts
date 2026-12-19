import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { findGptImageCard, resolveBlocking, type GptImageCard } from '../shared/board'
import { blockingDescription } from '../shared/scene-blocking'
import { stageGuideImage } from './stage-guide'
import { cleanCredential, parseBaseUrl } from './ai-settings'
import { BoardImageQueue, readBoundedResponse, type QueueOptions } from './nai-v5'
import type { ProjectStore } from './project-store'

const imageLimit = 30 * 1024 * 1024
const limitMessage = 'GPT 生图返回图片超过 30MB 限制'

function multipart(fields: Record<string, string>, images: Buffer[], fieldName: string) {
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

function errorDetail(value: unknown): string {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map(errorDetail).filter(Boolean).join(' · ')
  }
  if (value && typeof value === 'object') {
    const fields = value as Record<string, unknown>
    return errorDetail(fields.message ?? fields.detail ?? fields.error ?? fields.msg ?? fields.code)
  }
  return ''
}

async function serviceError(response: Response, token: string, service: string) {
  const raw = await response.text()
  let detail = raw
  try {
    detail = errorDetail(JSON.parse(raw)) || raw
  } catch {
    // Gateways may return a plain text diagnostic.
  }
  const safe = detail
    .replaceAll(token, '[已隐藏]')
    .replace(/data:image\/[^,\s]+;base64,[A-Za-z0-9+/=]+/gi, '[图片]')
    .trim()
  return [service, 'HTTP ' + response.status, safe || response.statusText]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 1000)
}

function imageValue(value: unknown, rawBase64 = false): string | undefined {
  if (typeof value === 'string') {
    const text = value.trim()
    const markdown = text.match(/!\[[^\]]*\]\(\s*<?((?:https?:\/\/|data:image\/)[^\s)>]+)>?\s*\)/i)
    if (markdown) {
      return markdown[1]
    }
    if (/^(?:data:image\/|https?:\/\/)/i.test(text)) {
      return text
    }
    if (rawBase64 && /^[A-Za-z0-9+/\s]+=*$/u.test(text)) {
      return text
    }
    return
  }
  if (Array.isArray(value)) {
    for (const part of value) {
      const found = imageValue(part, rawBase64)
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
      const found = imageValue(
        record[key],
        ['b64_json', 'result', 'images', 'output'].includes(key),
      )
      if (found) {
        return found
      }
    }
  }
}

async function resultPng(
  response: Response,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  token: string,
) {
  let bytes: Buffer
  if (response.headers.get('content-type')?.toLowerCase().startsWith('image/')) {
    bytes = await readBoundedResponse(response, imageLimit, limitMessage)
  } else {
    const json = await readBoundedResponse(
      response,
      Math.ceil((imageLimit * 4) / 3) + 65536,
      limitMessage,
    )
    const payload = JSON.parse(json.toString('utf8'))
    const value = imageValue(payload)
    if (!value) {
      const detail = errorDetail(payload) || payload?.choices?.[0]?.message?.content
      throw new Error(
        'GPT 生图 · HTTP ' + response.status + ' · 响应中缺少图片' + (detail ? ' · ' + detail : ''),
      )
    }
    if (/^https?:\/\//i.test(value)) {
      const url = new URL(value)
      if (url.username || url.password) {
        throw new Error('服务返回了无效的图片地址')
      }
      const download = await fetchImpl(url.href, { signal, redirect: 'follow' })
      if (!download.ok) {
        throw new Error(await serviceError(download, token, 'GPT 图片下载'))
      }
      bytes = await readBoundedResponse(download, imageLimit, limitMessage)
    } else {
      bytes = Buffer.from(value.replace(/^data:image\/[^,]+;base64,/i, ''), 'base64')
    }
  }
  if (bytes.length > imageLimit) {
    throw new Error(limitMessage)
  }
  const png = await sharp(bytes, { limitInputPixels: 80000000 }).rotate().png().toBuffer()
  if (png.length > imageLimit) {
    throw new Error(limitMessage)
  }
  return png
}

function unsupportedEndpoint(status: number, detail: string) {
  if ([404, 405, 501].includes(status)) {
    return true
  }
  const namesEndpoint = /endpoint|route|\/images\/(?:edits|generations)|接口|端点/i.test(detail)
  const unavailable =
    /not (?:supported|found|implemented)|unsupported|unknown (?:endpoint|route)|does not support|不支持|不存在/i.test(
      detail,
    )
  return (
    (namesEndpoint && unavailable) ||
    /(?:only supports?|use|仅支持|请使用).{0,60}chat\/completions/i.test(detail)
  )
}

export async function requestGptImage(
  base: string,
  token: string,
  fields: { model: string; prompt: string; size?: string },
  images: Buffer[],
  fetchImpl: typeof fetch,
  signal: AbortSignal,
) {
  const { model, prompt, size = 'auto' } = fields
  signal.throwIfAborted()
  function post(path: string, body: RequestInit['body'], contentType: string) {
    return fetchImpl(base + path, {
      method: 'POST',
      signal,
      redirect: 'follow',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': contentType },
      body,
    })
  }
  function edit(fieldName: string) {
    const form = multipart(fields, images, fieldName)
    return post('/images/edits', form.body, form.contentType)
  }
  let response = images.length
    ? await edit(images.length === 1 ? 'image' : 'image[]')
    : await post('/images/generations', JSON.stringify(fields), 'application/json')
  if (images.length > 1 && [400, 422].includes(response.status)) {
    await response.body?.cancel()
    response = await edit('image')
  }
  if (!response.ok) {
    const detail = await serviceError(response, token, 'GPT 生图')
    if (!unsupportedEndpoint(response.status, detail)) {
      throw new Error(detail)
    }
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
      throw new Error(await serviceError(response, token, 'GPT 生图对话接口'))
    }
  }
  return resultPng(response, fetchImpl, signal, token)
}

export class GptImageQueue extends BoardImageQueue<GptImageCard> {
  constructor(store: ProjectStore, options: QueueOptions = {}) {
    super(
      store,
      options,
      findGptImageCard,
      (card, settings, project, path) => {
        const token = cleanCredential(settings.gptImageApiKey)
        if (!token) {
          throw new Error('请先设置 GPT 生图 API Key')
        }
        const { model, size, references } = card.recipe
        if (!card.recipe.prompt.trim()) {
          throw new Error('请填写生图提示词')
        }
        const layout = resolveBlocking(project, card.blocking)
        const useGuide = !!card.blocking?.sceneGuide
        if (useGuide && references.length >= 16)
          throw new Error('请为灰模取景图留出一张参考图的位置')
        const prompt = [
          card.recipe.prompt,
          layout && blockingDescription(layout),
          useGuide &&
            '最后一张图是灰模取景图。只沿用建筑结构、透视、人物落点与遮挡。人物和画风以其他设定为准，不画出灰模或彩色占位人。',
        ]
          .filter(Boolean)
          .join('\n\n')
        const base = parseBaseUrl(settings.gptImageBaseUrl).href.replace(/\/+$/, '')
        const sources = references.map((ref) => {
          const asset = project.assets.find((asset) => asset.id === ref.assetId)
          const crop = asset?.referenceViews?.find((view) => view.id === ref.viewId)
          if (!asset || (ref.viewId && !crop)) {
            throw new Error('参考图或局部取景不存在')
          }
          return { path: path(asset.id), crop }
        })
        const provenance = sources.length ? 'GPT 参考图编辑' : 'GPT 文生图'
        return {
          token,
          name: 'GPT 生图工作稿',
          provenance: useGuide ? 'GPT 灰模参考图编辑' : provenance,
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

            if (useGuide) images.push(await stageGuideImage(layout))
            return requestGptImage(base, token, fields, images, fetchImpl, signal)
          },
        }
      },
      'gpt-image',
    )
  }
}
