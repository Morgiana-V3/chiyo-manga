/** 从立绘墨迹和可见范围估算人物有效高度及脚点，用于落地与比例调整。 */
import { standingFigureSchema } from '@/shared/schema/layer-effects'
import type { Asset, Layer } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'

import { standingLayer, type GroundPlane, type Footing } from './standing-guide'

type Box = { x: number; y: number; width: number; height: number }
export type StandingInk = {
  /** 完整人物在透明原图中的可见边界，单位为像素。 */
  bounds: Box
  /** 人物双脚中心相对原图左边的距离，单位为像素。 */
  shoeX: number
}
type Source = Pick<Asset, 'width' | 'height' | 'sha256'>

// 忽略微弱的抗锯齿像素。在底部窄带定位脚下阴影，避免伸出的手臂把阴影中心拉偏。
/**
 * 在透明通道中测量站立人物的轮廓和脚底，未分离出人物时给出提示。
 * @example measureStandingInk(alpha, 512, 1024)
 */
export const measureStandingInk = (
  alpha: Uint8Array,
  width: number,
  height: number,
): StandingInk => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    alpha.length !== width * height
  ) {
    throw new UserIssue('透明通道尺寸有误')
  }
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  let isTransparent = false
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] < 32) {
        isTransparent = true
        continue
      }
      if (x < left) {
        left = x
      }
      if (x > right) {
        right = x
      }
      if (y < top) {
        top = y
      }
      bottom = y
    }
  }
  if (right < 0 || !isTransparent) {
    throw new UserIssue('没有分离出人物，请使用完整的透明全身图')
  }
  const bounds = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
  const start = bottom - Math.floor(bounds.height * 0.06)
  let shoeLeft = width
  let shoeRight = -1
  for (let y = start; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (alpha[y * width + x] < 32) {
        continue
      }
      shoeLeft = Math.min(shoeLeft, x)
      shoeRight = Math.max(shoeRight, x)
    }
  }
  return { bounds, shoeX: (shoeLeft + shoeRight + 1) / 2 }
}

/**
 * 判断当前图层和画格是否支持按人物脚底调整站位。
 * @example supportsStanding(layer, frame)
 */
export const supportsStanding = (layer: Layer, frame?: Layer) => {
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

/**
 * 根据图层取景和可见轮廓还原人物当前的脚底落点。
 * @example currentFoot({ frame, layer, source, ink })
 */
export const currentFoot = ({
  frame,
  layer,
  source,
  ink,
}: {
  frame: Box
  layer: Box
  source: Source
  ink: StandingInk
}) => {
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

/**
 * 按透视平面和落脚位置生成图层修改，可选择添加投影。
 * @example placementPatch({ frame, source, ink, x, feet, plane, isShadow: true })
 */
export const placementPatch = ({
  frame,
  source,
  ink,
  x,
  feet,
  plane,
  isShadow,
}: {
  frame: Box
  source: Source
  ink: StandingInk
  x: number
  feet: Footing
  plane: GroundPlane
  isShadow: boolean
}) => {
  const geometry = standingLayer({ frame, source, ink: ink.bounds, x, feet, plane })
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
  ) {
    throw new UserIssue('人物超出可用尺寸，请调整脚点或镜头高度')
  }
  const standing = standingFigureSchema.parse({
    sourceHash: source.sha256,
    plane,
    heightCm: feet.heightCm,
    shadow: isShadow,
    foot: [ink.shoeX / source.width, (ink.bounds.y + ink.bounds.height) / source.height],
    inkHeight: ink.bounds.height / source.height,
  })
  return { ...geometry, standing }
}

/**
 * 根据站立图层及素材信息计算落地阴影。
 * @example standingShadow(layer, source)
 */
export const standingShadow = (layer: Layer, source?: Source) => {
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
