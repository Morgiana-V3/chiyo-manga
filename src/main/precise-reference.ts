import { net } from 'electron'
import sharp from 'sharp'
import { unzipSync } from 'fflate'
import { createHash, randomInt } from 'node:crypto'
import { paddedReference } from './reference-image'
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { Generation } from '../shared/model'
import type { ProjectStore } from './project-store'
import { inpaintMask, prepareInfill, mergeInfill } from './precise-inpaint'
import { naiSampling, naiPrompts } from '../shared/nai-controls'
import { draftCaptions } from '../shared/novel-draft'

const host = 'https://image.novelai.net'
const balanceSchema = z.object({
  trainingStepsLeft: z.object({
    fixedTrainingStepsLeft: z.number(),
    purchasedTrainingSteps: z.number(),
  }),
})
async function balance(token: string) {
  const response = await net.fetch(host + '/user/subscription', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error('NovelAI 账户检查失败 · HTTP ' + response.status)
  const { trainingStepsLeft } = balanceSchema.parse(await response.json())
  return trainingStepsLeft.fixedTrainingStepsLeft + trainingStepsLeft.purchasedTrainingSteps
}

export async function preciseReference(
  store: ProjectStore,
  record: Generation,
  token: string,
  resume: boolean,
) {
  const directory = join(store.directory, 'executions', record.id)
  const output = join(directory, 'original.png')
  let uncertain = resume
  store.busy = true
  try {
    store.persist()
    mkdirSync(directory, { recursive: true })
    const input = record.input
    const source = input.sourceAssetId
      ? store.project.assets.find((asset) => asset.id === input.sourceAssetId)
      : undefined
    if (input.sourceAssetId && !source) throw new Error('找不到局部重绘底稿')
    const exactMask = source ? await inpaintMask(input, source.width, source.height) : undefined
    if (!resume) {
      const before = await balance(token)
      const images = await Promise.all(
        input.referenceIds.map((id) =>
          paddedReference(
            store.assetPath(id),
            input.referenceCrops?.find((c) => c.assetId === id),
          ),
        ),
      )
      const types = input.referenceIds.map((id, index) =>
        index > 0 || store.project.assets.find((asset) => asset.id === id)?.kind === 'style'
          ? 'style'
          : 'character',
      )
      const seed = (input.seed ??= randomInt(0, 0x100000000))
      const caption = (text: string) => ({ caption: { base_caption: text, char_captions: [] } })
      const text = naiPrompts(
        input.prompt,
        input.negative,
        'v4.5',
        input.qualityTags,
        input.ucPreset,
      )
      const captions = draftCaptions({ ...input, prompt: text.base, negative: text.negative })
      const sampling = naiSampling(input)
      const eulerOptions =
        sampling.sampler === 'k_euler_ancestral'
          ? { deliberate_euler_ancestral_bug: false, prefer_brownian: true }
          : {}
      const weights = types.map((role) =>
        role === 'style' ? (input.styleStrength ?? 0.65) : (input.characterStrength ?? 0.9),
      )
      const payload = {
        input: captions.input,
        model: 'nai-diffusion-4-5-full',
        action: 'generate',
        parameters: {
          params_version: 3,
          width: input.width,
          height: input.height,
          steps: input.steps,
          scale: input.scale,
          seed,
          n_samples: 1,
          ...sampling,
          negative_prompt: captions.negative_prompt,
          ucPreset: 3,
          qualityToggle: false,
          add_original_image: true,
          legacy: false,
          legacy_uc: false,
          v4_prompt: captions.v4_prompt,
          v4_negative_prompt: captions.v4_negative_prompt,
          ...(images.length
            ? {
                director_reference_images: images.map((image) => image.toString('base64')),
                director_reference_descriptions: types.map((type) => ({
                  ...caption(type),
                  legacy_uc: false,
                })),
                director_reference_strength_values: weights,
                director_reference_secondary_strength_values: types.map(() => 0.1),
                director_reference_information_extracted: types.map(() => 1),
              }
            : {}),
        },
      }
      if (input.compositionAssetId) {
        const composition = await sharp(store.assetPath(input.compositionAssetId))
          .flatten({ background: '#fff' })
          .resize(input.width, input.height, { fit: 'contain', background: '#fff' })
          .png()
          .toBuffer()
        payload.action = 'img2img'
        Object.assign(payload.parameters, {
          image: composition.toString('base64'),
          strength: input.strength,
          noise: input.compositionNoise ?? 0,
          extra_noise_seed: (seed - 1) >>> 0,
          ...eulerOptions,
        })
      } else if (source && exactMask) {
        payload.action = 'infill'
        payload.model += '-inpainting'
        Object.assign(
          payload.parameters,
          await prepareInfill(
            store.assetPath(source.id),
            exactMask,
            source.width,
            source.height,
            input.guideGray,
          ),
          {
            params_version: 4,
            add_original_image: false,
            extra_noise_seed: (seed - 1) >>> 0,
            ...eulerOptions,
            ...(input.strength < 1
              ? { img2img: { strength: input.strength, color_correct: true } }
              : {}),
          },
        )
      }
      record.receipt = JSON.stringify({
        before,
        model: payload.model,
        action: payload.action,
        compositionAssetId: input.compositionAssetId,
        seed,
        types,
        weights,
        assets: input.referenceIds,
        referenceCrops: input.referenceCrops,
        referenceHashes: images.map((image) => createHash('sha256').update(image).digest('hex')),
      })
      record.message = '已准备参考图片，正在向 NovelAI 请求画稿…'
      store.persist()
      uncertain = true
      const response = await net.fetch(host + '/ai/generate-image', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          Accept: 'application/zip',
        },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(240000),
      })
      if (!response.ok) {
        if (response.status < 500) uncertain = false
        throw new Error('NovelAI 生成失败 · HTTP ' + response.status)
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      const png = Object.values(
        unzipSync(bytes, {
          filter: (entry) => entry.name.endsWith('.png') && entry.originalSize <= 30 * 1024 * 1024,
        }),
      )[0]
      if (!png) throw new Error('NovelAI 回执中未找到 PNG')
      await sharp(png).metadata()
      writeFileSync(output + '.tmp', png)
      renameSync(output + '.tmp', output)
      const after = await balance(token).catch(() => null)
      record.receipt = JSON.stringify({
        ...JSON.parse(record.receipt),
        after,
        anlasChange: after === null ? null : after - before,
      })
      store.persist()
    }
    if (!existsSync(output)) throw new Error('本机未保存该操作的返图，请核查账户与原回执')
    let candidatePath = output
    if (source && exactMask) {
      candidatePath = join(directory, 'candidate.png')
      const merged = await mergeInfill(
        store.assetPath(source.id),
        output,
        exactMask,
        source.width,
        source.height,
      )
      writeFileSync(candidatePath + '.tmp', merged)
      renameSync(candidatePath + '.tmp', candidatePath)
    }
    const provenance = 'NovelAI V4.5 精准参考 · ' + record.id
    const asset =
      store.project.assets.find((asset) => asset.provenance === provenance) ??
      (await store.importImage(candidatePath, 'artwork', {
        libraryRole: 'work',
        name:
          (input.purpose === 'page-draft' ? 'NovelAI 整页草稿 ' : 'NovelAI 参考画稿 ') +
          store.project.generations.length,
        familyId: source?.id,
        provenance,
      }))
    const current = store.project.generations.find((item) => item.id === record.id)!
    current.resultAssetId = asset.id
    current.resultPath = output
    current.status = 'succeeded'
    current.message =
      (source ? '已按原选区合成重绘候选' : 'NovelAI 已返回原始 PNG') +
      ' · ' +
      input.referenceIds.length +
      ' 张精准参考'
    store.log('NovelAI', current.message + ' · ' + record.id)
  } catch (error) {
    const current = store.project.generations.find((item) => item.id === record.id)!
    current.status = uncertain ? 'unknown' : 'failed'
    current.message = error instanceof Error ? error.message : String(error)
    store.log('NovelAI', current.message, 'failed')
    throw error
  } finally {
    store.busy = false
    store.persist()
  }
}
