import { z } from 'zod'
import type { Asset, Layer } from './model'
import {
  groundPlaneSchema,
  footingSchema,
  standingLayer,
  type GroundPlane,
  type Footing,
} from './standing-guide'

// No page coordinates are cached here. A crop or a version change must never
// leave the old shadow behind. The foot is relative to the uncropped source.
const fraction = z.number().min(0).max(1)
export const standingFigureSchema = z.object({
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/u),
  plane: groundPlaneSchema,
  heightCm: footingSchema.shape.heightCm,
  foot: z.tuple([fraction, fraction]),
  inkHeight: fraction,
  shadow: z.boolean(),
})
type Box = { x: number; y: number; width: number; height: number }
export type StandingInk = { bounds: Box; shoeX: number }
type Source = Pick<Asset, 'width' | 'height' | 'sha256'>

// Ignore faint antialiasing. The lower strip puts the shadow below the shoes
// rather than halfway between a hand held out to the side and the other elbow.
export function measureStandingInk(alpha: Uint8Array, width: number, height: number): StandingInk {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    alpha.length !== width * height
  )
    throw new Error('透明通道尺寸有误')
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  let transparent = false
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] < 32) {
        transparent = true
        continue
      }
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      bottom = y
    }
  }
  if (right < 0 || !transparent) throw new Error('没有分离出人物，请使用完整的透明全身图')
  const bounds = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
  const start = bottom - Math.floor(bounds.height * 0.06)
  let shoeLeft = width
  let shoeRight = -1
  for (let y = start; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (alpha[y * width + x] < 32) continue
      shoeLeft = Math.min(shoeLeft, x)
      shoeRight = Math.max(shoeRight, x)
    }
  }
  return { bounds, shoeX: (shoeLeft + shoeRight + 1) / 2 }
}

export function supportsStanding(layer: Layer, frame?: Layer) {
  return (
    layer.kind === 'image' &&
    !!frame &&
    frame.kind === 'panel' &&
    frame.id === layer.parentId &&
    !frame.rotation &&
    !layer.rotation &&
    !layer.imageMask &&
    !layer.sourceCrop &&
    !layer.patchSourceId &&
    !layer.screenPhoto &&
    !layer.breakoutMask
  )
}
export function currentFoot(frame: Box, layer: Box, source: Source, ink: StandingInk) {
  const s = Math.max(layer.width / source.width, layer.height / source.height)
  return {
    x: (layer.x + layer.width / 2 + (ink.shoeX - source.width / 2) * s - frame.x) / frame.width,
    y:
      (layer.y +
        layer.height / 2 +
        (ink.bounds.y + ink.bounds.height - source.height / 2) * s -
        frame.y) /
      frame.height,
  }
}
export function placementPatch(
  frame: Box,
  source: Source,
  ink: StandingInk,
  x: number,
  feet: Footing,
  plane: GroundPlane,
  shadow: boolean,
) {
  const geometry = standingLayer(frame, source, ink.bounds, x, feet, plane)
  geometry.x += ((ink.bounds.x + ink.bounds.width / 2 - ink.shoeX) * geometry.width) / source.width
  if (
    geometry.width < 8 ||
    geometry.height < 8 ||
    geometry.width > 12000 ||
    geometry.height > 10000 ||
    geometry.x < -10000 ||
    geometry.y < -10000 ||
    geometry.x > 12000 ||
    geometry.y > 10000
  )
    throw new Error('人物超出可用尺寸，请调整脚点或镜头高度')
  const standing = standingFigureSchema.parse({
    sourceHash: source.sha256,
    plane,
    heightCm: feet.heightCm,
    shadow,
    foot: [ink.shoeX / source.width, (ink.bounds.y + ink.bounds.height) / source.height],
    inkHeight: ink.bounds.height / source.height,
  })
  return { ...geometry, standing }
}
export function standingShadow(layer: Layer, source?: Source) {
  const s = layer.standing
  if (
    !source ||
    !s?.shadow ||
    layer.kind !== 'image' ||
    s.sourceHash !== source.sha256 ||
    layer.sourceCrop ||
    layer.imageMask ||
    layer.screenPhoto ||
    layer.breakoutMask
  )
    return
  const scale = Math.max(layer.width / source.width, layer.height / source.height)
  const h = s.inkHeight * scale * source.height
  const cy = layer.height / 2 + (s.foot[1] - 0.5) * scale * source.height
  if (cy > layer.height + 1 || cy < 0) return
  return {
    cx: layer.width / 2 + (s.foot[0] - 0.5) * scale * source.width,
    cy: cy - h * 0.011,
    rx: h * 0.16,
    ry: h * 0.019,
  }
}
