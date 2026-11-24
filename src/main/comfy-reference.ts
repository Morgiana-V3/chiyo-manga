import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import type { Generation, GenerationInput } from '../shared/model'
import type { ProjectStore } from './project-store'

const endpoint = 'http://127.0.0.1:8188'
async function request(route: string, options: RequestInit = {}) {
  const result = await fetch(endpoint + route, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  }).catch(() => {
    throw new Error('本机 ComfyUI 未响应，请检查 127.0.0.1:8188 服务')
  })
  if (!result.ok)
    throw new Error(`ComfyUI ${result.status}: ${(await result.text()).slice(0, 600)}`)
  return result
}

function graph(input: GenerationInput, files: string[], id: string) {
  const node = (class_type: string, inputs: Record<string, unknown>) => ({ class_type, inputs })
  const imageInputs: Record<string, unknown> = {}
  const nodes: Record<string, ReturnType<typeof node>> = {}
  files.forEach((file, index) => {
    const key = String(10 + index)
    nodes[key] = node('LoadImage', { image: file })
    imageInputs['images.image_' + (index + 1)] = [key, 0]
  })
  return {
    ...nodes,
    1: node('UNETLoader', {
      unet_name: 'qwen_image_2.1_int8_convrot.safetensors',
      weight_dtype: 'default',
    }),
    2: node('CLIPLoader', {
      clip_name: 'qwen3vl_8b_w4a8.safetensors',
      type: 'qwen_image',
      device: 'default',
    }),
    3: node('VAELoader', { vae_name: 'qwen_image_2.1_vae_bf16.safetensors' }),
    4: node('TextEncodeQwenImage21', {
      clip: ['2', 0],
      vae: ['3', 0],
      prompt: input.prompt,
      negative_prompt: input.negative,
      resolution: input.referenceResolution ?? 640,
      ...imageInputs,
    }),
    5: node('QwenImage21Cache', { model: ['1', 0], device: 'auto', dtype: 'default' }),
    6: node('KSampler', {
      model: ['5', 0],
      positive: ['4', 0],
      negative: ['4', 1],
      latent_image: ['4', 2],
      seed: input.seed,
      steps: input.steps,
      cfg: 1,
      sampler_name: 'euler',
      scheduler: 'simple',
      denoise: 1,
    }),
    7: node('VAEDecode', { samples: ['6', 0], vae: ['3', 0] }),
    8: node('SaveImage', { images: ['7', 0], filename_prefix: 'chiyo/' + id }),
  }
}
const historySchema = z.record(
  z.string(),
  z.object({
    status: z.object({ status_str: z.string() }),
    outputs: z.record(
      z.string(),
      z
        .object({
          images: z
            .array(
              z.object({ filename: z.string(), subfolder: z.string(), type: z.literal('output') }),
            )
            .optional(),
        })
        .passthrough(),
    ),
  }),
)

export async function localReference(store: ProjectStore, record: Generation, resume: boolean) {
  const id = record.id
  const directory = join(store.directory, 'executions', id)
  const output = join(directory, 'candidate.png')
  let submitted = resume
  store.busy = true
  try {
    store.persist()
    mkdirSync(directory, { recursive: true })
    if (!resume) {
      const inputs: string[] = []
      for (const assetId of record.input.referenceIds) {
        const data = readFileSync(store.assetPath(assetId))
        const upload = new FormData()
        upload.append(
          'image',
          new Blob([new Uint8Array(data)], { type: 'image/png' }),
          assetId + '.png',
        )
        upload.append('subfolder', 'chiyo')
        const file = z
          .object({ name: z.string(), subfolder: z.string() })
          .parse(await (await request('/upload/image', { method: 'POST', body: upload })).json())
        inputs.push([file.subfolder, file.name].filter(Boolean).join('/'))
      }
      record.input.seed ??= randomInt(0, 0x100000000)
      const body = { prompt_id: id, prompt: graph(record.input, inputs, id) }
      writeFileSync(join(directory, 'request.json'), JSON.stringify(body, null, 2))
      store.persist()
      submitted = true
      const response = await request('/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const queued = z.object({ prompt_id: z.string() }).parse(await response.json())
      record.receipt = queued.prompt_id
      record.message = '本地 ComfyUI 已接收参考图，等待画稿…'
      store.persist()
    }
    if (!existsSync(output)) {
      const jobId = record.receipt || id
      const deadline = Date.now() + (resume ? 0 : 20 * 60 * 1000)
      for (;;) {
        const history = historySchema.parse(
          await (await request('/history/' + encodeURIComponent(jobId))).json(),
        )[jobId]
        if (history) {
          if (history.status.status_str === 'error') {
            submitted = false
            throw new Error('ComfyUI 执行失败，请检查本机服务日志')
          }
          const image = history.outputs['8']?.images?.[0]
          if (!image) throw new Error('任务记录中没有输出图片')
          writeFileSync(
            output + '.tmp',
            Buffer.from(await (await request('/view?' + new URLSearchParams(image))).arrayBuffer()),
          )
          renameSync(output + '.tmp', output)
          break
        }
        if (Date.now() >= deadline) throw new Error('尚无完成回执，可继续查询原操作')
        await delay(2000)
      }
    }
    const existing = store.project.assets.find(
      (asset) => asset.provenance === 'ComfyUI / Qwen Image 2.1 · ' + id,
    )
    const asset =
      existing ??
      (await store.importImage(output, 'artwork', {
        libraryRole: 'work',
        name: '参考图画稿 ' + store.project.generations.length,
        provenance: 'ComfyUI / Qwen Image 2.1 · ' + id,
      }))
    const current = store.project.generations.find((entry) => entry.id === id)!
    current.resultAssetId = asset.id
    current.resultPath = output
    current.status = 'succeeded'
    current.message = '本地生成完成 · ' + record.input.referenceIds.length + ' 张图像参考'
    store.log('ComfyUI', current.message + ' · ' + id)
  } catch (error) {
    const current = store.project.generations.find((entry) => entry.id === id)!
    current.status = submitted ? 'unknown' : 'failed'
    current.message = error instanceof Error ? error.message : String(error)
    store.log('ComfyUI', current.message, 'failed')
    throw error
  } finally {
    store.busy = false
    store.persist()
  }
}
