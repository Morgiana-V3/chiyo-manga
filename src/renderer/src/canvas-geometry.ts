import type { Layer } from '../../shared/model'
import { localPoint, panelVertices, validPanel, type Point } from '../../shared/panel-geometry'
import { soundCurveSchema } from '../../shared/sound-lettering'
import { motionSchema, defaultMotion } from '../../shared/motion-lines'
import { defaultTail, outlineNodes } from '../../shared/balloon-geometry'

export interface ShapeHandle {
  kind: 'vertex' | 'outline' | 'tip' | 'bend' | 'lobe' | 'sound' | 'motion'
  index: number
  point: Point
  label: string
}
export function shapeHandles(layer: Layer): ShapeHandle[] {
  if (layer.soundCurve)
    return layer.soundCurve.points.map((point, index) => ({
      kind: 'sound',
      index,
      point,
      label: ['起点', '中控点', '终点'][index],
    }))
  if (layer.kind === 'effect' && layer.effect === 'action') {
    const motion = layer.motion ?? defaultMotion()
    return [motion.contact, motion.end].map((point, index) => ({
      kind: 'motion',
      index,
      point,
      label: index ? '线尾' : '接触点',
    }))
  }
  if (layer.kind === 'panel')
    return panelVertices(layer).map((point, index) => ({
      kind: 'vertex',
      index,
      point,
      label: `格框顶点 ${index + 1}`,
    }))
  if (layer.kind !== 'balloon') return []
  if (!layer.balloonStyle) return shapeHandles(editableBalloon(layer))
  const handles: ShapeHandle[] = []
  if (layer.balloonInk || ['oval', 'organic', 'whisper'].includes(layer.balloonStyle)) {
    handles.push(
      ...outlineNodes(layer).map((point, index): ShapeHandle => ({
        kind: 'outline',
        index,
        point,
        label: `轮廓节点 ${index + 1}`,
      })),
    )
  }
  for (const [index, tail] of (layer.tails ?? []).entries()) {
    handles.push(
      { kind: 'tip', index, point: tail.tip, label: `尾尖 ${index + 1}` },
      { kind: 'bend', index, point: tail.bend, label: `尾巴弯曲 ${index + 1}` },
    )
  }
  for (const [index, lobe] of (layer.lobes ?? []).entries())
    handles.push({
      kind: 'lobe',
      index,
      point: [lobe.x + lobe.width / 2, lobe.y + lobe.height / 2],
      label: `连体气泡 ${index + 1}`,
    })
  return handles
}
// Legacy ellipses have one scalar tail. Materialize editable nodes only on a real drag.
function editableBalloon(layer: Layer): Layer {
  const tail = defaultTail()
  tail.tip = [
    Math.min(5, Math.max(-4, 0.64 + layer.tail / layer.width)),
    Math.min(5, 1 + Math.abs(layer.tail) / layer.height),
  ]
  return { ...layer, balloonStyle: 'oval', tails: [tail] }
}
export function moveShapeHandle(
  layer: Layer,
  handle: ShapeHandle,
  position: Point,
): Partial<Layer> {
  if (layer.kind === 'balloon' && !layer.balloonStyle) {
    const editable = editableBalloon(layer)
    return {
      balloonStyle: editable.balloonStyle,
      tails: editable.tails,
      ...moveShapeHandle(editable, handle, position),
    }
  }
  const local = localPoint(layer, position)
  const normalized: Point = [local[0] / layer.width, local[1] / layer.height]
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
  const bounded = normalized.map((v) => clamp(v, 0, 1)) as Point
  if (handle.kind === 'sound') {
    if (!layer.soundCurve) return {}
    const curve = soundCurveSchema.parse(layer.soundCurve)
    curve.points[handle.index] = bounded
    if (curve.autoSpace) curve.autoSpace = false
    return soundCurveSchema.safeParse(curve).success ? { soundCurve: curve } : {}
  }
  if (handle.kind === 'motion') {
    const motion = {
      ...(layer.motion ?? defaultMotion()),
      [handle.index ? 'end' : 'contact']: bounded,
    }
    return motionSchema.safeParse(motion).success ? { motion } : {}
  }
  if (handle.kind === 'vertex') {
    const vertices = panelVertices(layer).map((point): Point => [...point])
    vertices[handle.index] = normalized.map((v) => clamp(v, 0, 1)) as Point
    if (!validPanel(vertices)) return {}
    return { shape: 'polygon', vertices }
  }
  if (handle.kind === 'outline') {
    const outline = outlineNodes(layer).map((point): Point => [...point])
    // Keep each point in its angular sector to avoid a self-intersecting contour.
    const angle = (handle.index * Math.PI) / 4
    const radius = clamp(
      (normalized[0] - 0.5) * Math.cos(angle) + (normalized[1] - 0.5) * Math.sin(angle),
      0.22,
      0.8,
    )
    outline[handle.index] = [0.5 + Math.cos(angle) * radius, 0.5 + Math.sin(angle) * radius]
    return { outline }
  }
  if (handle.kind === 'lobe') {
    const lobes = JSON.parse(JSON.stringify(layer.lobes ?? [])) as NonNullable<Layer['lobes']>
    const lobe = lobes[handle.index]
    lobe.x = clamp(normalized[0] - lobe.width / 2, -2, 2)
    lobe.y = clamp(normalized[1] - lobe.height / 2, -2, 2)
    return { lobes }
  }
  const tails = JSON.parse(JSON.stringify(layer.tails ?? [])) as NonNullable<Layer['tails']>
  if (handle.kind === 'tip') delete tails[handle.index].anchor
  tails[handle.index][handle.kind] = normalized.map((v) => clamp(v, -4, 5)) as Point
  return { tails }
}
