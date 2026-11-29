import { makeLayer, type Layer } from '../../../shared/model'
import { defaultSoundCurve } from '../../../shared/sound-lettering'
import { defaultMotion } from '../../../shared/motion-lines'
import { execute, page, selected } from '../editor'
import { composition } from './composition-context'
function create(effect: Layer['effect'] | 'sound', preset = 0) {
  const p = page.value
  if (!p) return
  const panel = p.layers.find(
    (l) => l.kind === 'panel' && (l.id === selected.value?.id || l.id === selected.value?.parentId),
  )
  const frame = panel ?? {
    x: p.margin,
    y: p.margin,
    width: p.width - 2 * p.margin,
    height: p.height - 2 * p.margin,
    rotation: 0,
  }
  const base = {
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
    rotation: frame.rotation,
    parentId: panel?.id,
    folderId: panel?.folderId,
  }
  let layer: Layer
  if (effect === 'sound') {
    const curve = defaultSoundCurve((['impact', 'slant', 'ambient'] as const)[preset])
    layer = makeLayer('text', {
      ...base,
      x: base.x + base.width * 0.15,
      y: base.y + base.height * 0.22,
      width: Math.max(8, base.width * 0.7),
      height: Math.max(8, base.height * 0.35),
      name: '弧线拟声字',
      text: ['轰隆', '砰！', '沙沙沙'][preset],
      fontSize: Math.max(8, Math.min(180, base.width * 0.12)),
      soundCurve: curve,
      fill: '#171717',
      stroke: '#171717',
    })
  } else
    layer = makeLayer('effect', {
      ...base,
      name: { tone: '网点', speed: '速度线', focus: '集中线', action: '动作线' }[effect],
      effect,
      fill: '#171717',
      motion: effect === 'action' ? defaultMotion() : undefined,
    })
  composition.tool = 'select'
  void execute({ type: 'layer.add', pageId: p.id, layer })
}
export function creationOptions(kind: 'sound' | 'effect') {
  return kind === 'sound'
    ? ['冲击黑字白边', '斜向大拟声', '渐弱环境音'].map((label, i) => ({
        label,
        run: () => create('sound', i),
      }))
    : (['tone', 'speed', 'focus', 'action'] as const).map((id, i) => ({
        label: ['网点', '平行速度线', '放射集中线', '接触动作线'][i],
        run: () => create(id),
      }))
}
