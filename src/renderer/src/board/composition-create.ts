import { balloonPreferences, makeLayer, type Layer } from '../../../shared/model'
import { inkBalloonIds, inkBalloons, type InkBalloon } from '../../../shared/ink-balloons'
import { dialogueStyles } from '../../../shared/lettering'
import { defaultTail } from '../../../shared/balloon-geometry'
import {
  buildTemplatePanels,
  templateIds,
  templateNames,
  type TemplateChoice,
} from '../../../shared/panel-templates'
import { isLayerLocked } from '../../../shared/layers'
import {
  soundInBox,
  soundPresetIds,
  soundPresets,
  type SoundPreset,
} from '../../../shared/sound-presets'
import { defaultMotion } from '../../../shared/motion-lines'
import { execute, page, selected, notice } from '../editor'
import { composition } from './composition-context'

type Style = NonNullable<Layer['balloonStyle']>
export type Preset =
  | { kind: 'template'; id: TemplateChoice; label: string }
  | { kind: 'balloon'; id: Style; label: string; ink?: InkBalloon }
  | { kind: 'sound'; id: SoundPreset; label: string; text: string }
  | { kind: 'effect'; id: Layer['effect']; label: string }
export type PresetHit = { x: number; y: number; panel?: Layer }

export const presets: Preset[] = [
  ...templateIds.map((id) => ({ kind: 'template' as const, id, label: templateNames[id] })),
  ...(Object.keys(dialogueStyles) as Style[]).map((id) => ({
    kind: 'balloon' as const,
    id,
    label: dialogueStyles[id],
  })),
  ...inkBalloonIds.map((ink) => ({
    kind: 'balloon' as const,
    id: inkBalloons[ink].base,
    ink,
    label: inkBalloons[ink].name,
  })),
  ...soundPresetIds.map((id) => ({
    kind: 'sound' as const,
    id,
    label: soundPresets[id].label,
    text: soundPresets[id].sample,
  })),
  ...(['tone', 'speed', 'focus', 'action'] as const).map((id, i) => ({
    kind: 'effect' as const,
    id,
    label: ['网点', '平行速度线', '放射集中线', '接触动作线'][i],
  })),
]

function presetLayer(preset: Exclude<Preset, { kind: 'template' }>, width: number, height: number) {
  const size = { width, height, x: 0, y: 0, name: preset.label }
  if (preset.kind === 'balloon')
    return makeLayer('balloon', {
      ...size,
      balloonStyle: preset.id,
      balloonInk: preset.ink,
      ...(preset.id === 'borderless' ? { strokeWidth: 0, textPadding: 1 } : { textPadding: 14 }),
      tails: ['borderless', 'caption'].includes(preset.id) ? [] : [defaultTail()],
      text: '在这里输入对白',
      autoFit: true,
    })
  if (preset.kind === 'sound')
    return soundInBox(
      makeLayer('text', {
        ...size,
        text: preset.text,
        fontSize: Math.max(8, Math.min(160, width * 0.26, height * 0.56)),
        fill: '#171717',
        stroke: '#171717',
      }),
      preset.id,
    )
  return makeLayer('effect', {
    ...size,
    effect: preset.id,
    fill: '#171717',
    motion: preset.id === 'action' ? defaultMotion() : undefined,
  })
}

export function presetPreview(preset: Preset) {
  if (preset.kind === 'template')
    return buildTemplatePanels({ width: 120, height: 160, margin: 5 }, preset.id, { gap: 4 }).map(
      (frame) =>
        makeLayer('panel', { ...frame, fill: '#dad7d9', stroke: '#363339', strokeWidth: 2 }),
    )
  const layer =
    preset.kind === 'sound' ? presetLayer(preset, 236, 115) : presetLayer(preset, 120, 70)
  if (preset.kind === 'balloon') {
    layer.text = preset.id === 'borderless' ? '心声' : ''
  }
  return [layer]
}

export function createPreset(
  preset: Exclude<Preset, { kind: 'template' }>,
  hit?: PresetHit,
  editText?: (layer: Layer) => void,
) {
  const p = page.value
  if (!p) return
  const panel = hit
    ? hit.panel
    : p.layers.find(
        (l) =>
          l.kind === 'panel' && (l.id === selected.value?.id || l.id === selected.value?.parentId),
      )
  if (panel && isLayerLocked(p.layers, panel)) {
    notice.value = '请先解锁漫画格'
    return
  }
  const frame = panel ?? {
    x: p.margin,
    y: p.margin,
    width: p.width - 2 * p.margin,
    height: p.height - 2 * p.margin,
    rotation: 0,
  }
  const vertical = preset.kind === 'balloon' && !!balloonPreferences().vertical
  const width = Math.max(
    8,
    preset.kind === 'balloon'
      ? Math.min(vertical ? 160 : 250, frame.width)
      : frame.width * (preset.kind === 'sound' ? 0.7 : 1),
  )
  const height = Math.max(
    8,
    preset.kind === 'balloon'
      ? Math.min(vertical ? 250 : 160, frame.height)
      : frame.height * (preset.kind === 'sound' ? 0.35 : 1),
  )
  const layer = presetLayer(preset, width, height)
  layer.x += hit ? hit.x - width / 2 : frame.x + (frame.width - width) / 2
  layer.y += hit
    ? hit.y - height / 2
    : frame.y + (preset.kind === 'sound' ? frame.height * 0.22 : (frame.height - height) / 2)
  layer.rotation = frame.rotation
  layer.parentId = panel?.id
  layer.folderId = panel?.folderId
  composition.tool = 'select'
  composition.transforming = false
  composition.templatePreview = undefined
  if (preset.kind === 'balloon' && editText) {
    layer.text = ''
    layer.balanceDialogue = true
    editText(layer)
    return
  }
  return execute({ type: 'layer.add', pageId: p.id, layer })
}
export function creationOptions(kind: 'sound' | 'effect') {
  return presets
    .filter((preset) => preset.kind === kind)
    .map((preset) => ({
      label: preset.kind === 'sound' ? preset.label + ' · ' + preset.text : preset.label,
      run: () => createPreset(preset as Extract<Preset, { kind: 'sound' | 'effect' }>),
    }))
}
