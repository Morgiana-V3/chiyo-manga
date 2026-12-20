/** 定义构图预设和对应命中区域，根据作者选择生成画格布局。 */
import { compositionService } from '@/renderer/src/store/composition-context'
import { balloonPreferences, makeLayer, type Layer } from '@/shared/model'
import { inkBalloonIds, inkBalloons, type InkBalloon } from '@/shared/lettering/ink-balloons'
import { dialogueStyles } from '@/shared/lettering/dialogue'
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import {
  buildTemplatePanels,
  templateIds,
  templateNames,
  type TemplateChoice,
} from '@/shared/panel/panel-templates'
import { isLayerLocked } from '@/shared/layer/layers'
import {
  soundInBox,
  soundPresetIds,
  soundPresets,
  type SoundPreset,
} from '@/shared/lettering/sound-presets'
import { defaultMotion } from '@/shared/layer/motion-lines'
import { editorFeedback, page, selected, commandService } from '@/renderer/src/service/editor'

type Style = NonNullable<Layer['balloonStyle']>
export type Preset =
  | {
      /** 分格模板预设标记。 */
      kind: 'template'
      /** 内置模板编号或自定义模板。 */
      id: TemplateChoice
      /** 分格模板显示名称。 */
      label: string
    }
  | {
      /** 对白气泡预设标记。 */
      kind: 'balloon'
      /** 气泡外形样式。 */
      id: Style
      /** 气泡预设的显示名称。 */
      label: string
      /** 可选的手绘气泡模板，省略时使用基本外形。 */
      ink?: InkBalloon
    }
  | {
      /** 拟声字预设标记。 */
      kind: 'sound'
      /** 拟声字样式标识。 */
      id: SoundPreset
      /** 拟声字预设的显示名称。 */
      label: string
      /** 放置预设时填入的初始文字。 */
      text: string
    }
  | {
      /** 画面效果预设标记。 */
      kind: 'effect'
      /** 效果图层要应用的类别。 */
      id: Layer['effect']
      /** 效果预设的显示名称。 */
      label: string
    }
export type PresetHit = {
  /** 落点相对页面左边的像素距离。 */
  x: number
  /** 落点相对页面上边的像素距离。 */
  y: number
  /** 落点命中的画格，落在空白处时省略。 */
  panel?: Layer
}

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

const presetLayer = (
  preset: Exclude<Preset, { kind: 'template' }>,
  width: number,
  height: number,
) => {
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

/**
 * 将模板或单个预设转换成可绘制的缩略图层。
 * @example presetPreview(preset)
 */
export const presetPreview = (preset: Preset) => {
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

/**
 * 在命中位置创建预设元素，文字类元素可直接进入编辑。
 * @example createPreset(preset, hit, editText)
 */
export const createPreset = (
  preset: Exclude<Preset, { kind: 'template' }>,
  hit?: PresetHit,
  editText?: (layer: Layer) => void,
) => {
  const p = page.value
  if (!p) return
  const panel = hit
    ? hit.panel
    : p.layers.find(
        (l) =>
          l.kind === 'panel' && (l.id === selected.value?.id || l.id === selected.value?.parentId),
      )
  if (panel && isLayerLocked(p.layers, panel)) {
    editorFeedback.notify('请先解锁漫画格')
    return
  }
  const frame = panel ?? {
    x: p.margin,
    y: p.margin,
    width: p.width - 2 * p.margin,
    height: p.height - 2 * p.margin,
    rotation: 0,
  }
  const isVertical = preset.kind === 'balloon' && !!balloonPreferences().vertical
  const width = Math.max(
    8,
    preset.kind === 'balloon'
      ? Math.min(isVertical ? 160 : 250, frame.width)
      : frame.width * (preset.kind === 'sound' ? 0.7 : 1),
  )
  const height = Math.max(
    8,
    preset.kind === 'balloon'
      ? Math.min(isVertical ? 250 : 160, frame.height)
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
  compositionService.selectTool('select')
  compositionService.finishTransform()
  if (preset.kind === 'balloon' && editText) {
    layer.text = ''
    layer.balanceDialogue = true
    editText(layer)
    return
  }
  return commandService.execute({ type: 'layer.add', pageId: p.id, layer })
}

/**
 * 按元素类型列出可用的创建选项。
 * @example creationOptions(kind)
 */
export const creationOptions = (kind: 'sound' | 'effect') => {
  return presets
    .filter((preset) => preset.kind === kind)
    .map((preset) => ({
      label: preset.kind === 'sound' ? preset.label + ' · ' + preset.text : preset.label,
      run: () => createPreset(preset as Extract<Preset, { kind: 'sound' | 'effect' }>),
    }))
}
