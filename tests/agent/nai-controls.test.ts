import { test } from 'node:test'
import assert from 'node:assert/strict'

import { generationInputSchema } from '@/shared/model'
import { naiSampling, naiPrompts } from '@/shared/agent/nai-controls'

test('旧配方沿用各通道的采样默认值，局部重绘只显示可使用的调度', () => {
  const common = generationInputSchema.parse({ prompt: 'manga', seed: 0 })
  assert.equal(naiSampling({ ...common, provider: 'nai-precise' }).noise_schedule, 'karras')
  assert.equal(naiSampling(common).noise_schedule, 'native')
  const src = crypto.randomUUID()
  assert.equal(
    naiSampling({
      ...common,
      sourceAssetId: src,
      provider: 'novelprompt',
      noiseSchedule: 'exponential',
    }).noise_schedule,
    'karras',
  )
  assert.equal(
    naiSampling({
      ...common,
      sourceAssetId: src,
      provider: 'nai-precise',
      noiseSchedule: 'exponential',
    }).noise_schedule,
    'exponential',
  )
  assert.throws(() => generationInputSchema.parse({ ...common, cfgRescale: 1.01 }))
  assert.throws(() => generationInputSchema.parse({ ...common, sampler: 'unknown' }))
  assert.deepEqual(
    naiSampling({
      ...common,
      sampler: 'k_dpmpp_2m_sde',
      cfgRescale: 0.5,
      noiseSchedule: 'polyexponential',
    }),
    { sampler: 'k_dpmpp_2m_sde', cfg_rescale: 0.5, noise_schedule: 'polyexponential' },
  )
})
test('质量词保留 Text 块在最后；默认负面预设不会抑制漫画网点', () => {
  assert.deepEqual(naiPrompts({ base: 'manga', negative: 'artifacts', version: 'v4.5' }), {
    base: 'manga',
    negative: 'artifacts',
  })
  assert.deepEqual(
    naiPrompts({ base: 'manga, Text: Hello', negative: '', version: 'v5', isQuality: true }),
    {
      base: 'manga, very aesthetic, masterpiece, no text, Text: Hello',
      negative: '',
    },
  )
  assert.ok(
    naiPrompts({
      base: 'manga',
      negative: 'bad hands',
      version: 'v4.5',
      isQuality: false,
      uc: 'heavy',
    }).negative.includes('screentone'),
  )
})
