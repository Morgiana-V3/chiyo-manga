import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { techniqueArt } from '../src/shared/technique-art'
import {
  findTechniques,
  storyboardTechniques,
  techniqueById,
  techniqueSources,
} from '../src/shared/storyboard-techniques'

const catalogueIds = `
  emphasis four-beat inset-detail diagonal-impact vertical-drop
  spanning-panel horizontal-bands open-border edge-bleed splash-page
  break-frame staggered-rows establish-space distance-change over-shoulder
  clean-reverse subjective-view high-low-angle fixed-focus-shift foreground-framing
  eyeline-match axis-change action-match screen-direction motion-phases
  tempo-shift environment-cutaway anticipation-reaction emotion-reversal identical-hold
  time-ellipsis dramatic-irony page-turn-hook continuous-montage parallel-montage
  crosscut contrast-montage lyrical-montage subjective-montage visual-metaphor
  recurring-motif same-place-time graphic-match balloon-flow offscreen-voice
  sound-bridge silent-beat sound-graphic balloon-tangency scroll-reveal
  dutch-angle one-point-perspective parallel-speed-lines radial-focus-lines silhouette-staging
  deep-staging single-panel-sequence action-star whisper-balloon three-way-dialogue
  ensemble-reestablish three-person-handoff cooperative-blocking paired-reactions-grid parallel-strands-merge
  parallel-diagonal-play divisional-panels double-spread manscape metonymic-framing
  onomatopoeic-substitution overlap-panels style-ga serpentine poof-cloud
  radio-balloon
  joined-balloons interrupting-balloons shared-balloon thought-balloon uni-flash
  monologue-caption balloon-connectors burst-balloon wavy-balloon butted-balloon
  ellipsis-balloon pictorial-balloon traveled-path future-path vibration-lines
  partial-afterimage suppletion-lines impact-star parallel-hatching cross-hatching
  pallor-lines contour-hatching stippled-glow glossy-black-hair chibi-shift
  emotional-floral-background lost-edge white-keyline rain-line-reversal blind-shadows
  eyes-in-shadow negative-panel dialogue-angles wide-panel-placement dialogue-pauses
  action-outcome identity-clue turn-back character-knowledge
  script-choice script-misread script-contrast script-depth
`
  .trim()
  .split(/\s+/u)

test('图鉴编号和旧项目 ID 稳定，九个分类均可检索，来源可解析', () => {
  assert.deepEqual(
    storyboardTechniques.map((entry) => entry.id),
    catalogueIds,
  )
  for (const [group, count] of Object.entries({
    格框与版式: 18,
    景别与机位: 11,
    动作与视线: 15,
    节奏与信息: 14,
    时空与蒙太奇: 10,
    对白与声音: 21,
    多人场面与密集分镜: 8,
    排线与光影: 11,
    调优方案: 11,
  })) {
    assert.equal(findTechniques('', group).length, count, group)
  }
  for (const entry of storyboardTechniques) {
    assert.equal(techniqueById.get(entry.id), entry)
    assert.ok(entry.use.trim() && entry.caution.trim() && entry.aliases.length, entry.id)
    for (const query of [entry.name, ...entry.aliases]) {
      assert.ok(findTechniques(query, entry.group).includes(entry), query)
    }
    assert.ok(entry.sources.length, entry.id)
    for (const key of entry.sources) {
      assert.ok(techniqueSources[key]?.label.trim(), key)
      assert.equal(new URL(techniqueSources[key].url).protocol, 'https:')
    }
  }
  assert.ok(findTechniques('小格铺垫，大格揭示').includes(techniqueById.get('emphasis')!))
})

test('每张整页与分步 WebP 都能解码且只引用一次，保留定稿原图尺寸', async () => {
  assert.deepEqual(Object.keys(techniqueArt).sort(), [...catalogueIds].sort())
  const root = join(process.cwd(), 'src/renderer/public/reference')
  const referenced = new Set<string>()
  const sizes: Record<string, number[]> = {
    'horizontal-bands': [748, 1080],
    'axis-change': [832, 1022],
    'three-way-dialogue': [960, 1642],
    'ensemble-reestablish': [832, 1290],
    'cooperative-blocking': [1216, 832],
    'divisional-panels': [1067, 862],
    'double-spread': [1216, 832],
    manscape: [1216, 832],
    'overlap-panels': [788, 1163],
    serpentine: [1216, 832],
    'dialogue-angles': [1708, 1792],
    'wide-panel-placement': [2556, 1303],
    'dialogue-pauses': [1708, 1303],
    'action-outcome': [1800, 1387],
    'identity-clue': [1800, 1263],
    'turn-back': [1800, 1424],
    'character-knowledge': [1800, 1409],
    'script-choice': [1800, 1511],
    'script-misread': [1800, 1286],
    'script-contrast': [1800, 1417],
    'script-depth': [1800, 1217],
  }
  for (const entry of storyboardTechniques) {
    const { file, steps, caption } = techniqueArt[entry.id]
    assert.ok(caption.trim(), entry.name)
    assert.equal(file, `v5-${entry.id}.webp`)
    if (steps) {
      assert.deepEqual(
        steps,
        entry.beats.map((_, index) => `v5-${entry.id}-step-${index + 1}.webp`),
      )
    }
    for (const image of [file, ...(steps ?? [])]) {
      assert.ok(!referenced.has(image), image)
      referenced.add(image)
      const decoder = sharp(join(root, image), { failOn: 'warning' })
      assert.equal((await decoder.metadata()).format, 'webp', image)
      const { info } = await decoder.raw().toBuffer({ resolveWithObject: true })
      if (image === file) {
        assert.deepEqual([info.width, info.height], sizes[entry.id] ?? [832, 1216], file)
      }
    }
  }
  // Vite copies the entire public directory, including any unreferenced trial folders.
  assert.deepEqual(readdirSync(root).sort(), ['CREDITS.txt', 'guides', ...referenced].sort())
})
