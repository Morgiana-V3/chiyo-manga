import { z } from 'zod'
import type { Asset, Layer } from './model'
import { localPoint, type Point, area } from './panel-geometry'

const coordinate = z.number().min(0).max(1)
const polygon = z
  .array(z.tuple([coordinate, coordinate]))
  .min(3)
  .max(512)
export const maskSchema = z.object({
  points: polygon,
  holes: z.array(polygon).max(20).optional(),
  inverted: z.boolean().optional(),
})
export const regionSchema = maskSchema.extend({
  id: z.string().uuid(),
  name: z.string().min(1).max(200),
  kind: z.enum(['character', 'prop', 'background', 'other']),
  state: z.string().max(1000),
  notes: z.string().max(5000),
  referenceIds: z.array(z.string().uuid()).max(30),
})
export type Region = z.infer<typeof regionSchema>
export type ImageMask = z.infer<typeof maskSchema>
export function imageViewport(layer: Layer, asset: Asset) {
  const [left, top, right, bottom] = layer.sourceCrop ?? [0, 0, 1, 1]
  return {
    x: left * asset.width,
    y: top * asset.height,
    width: (right - left) * asset.width,
    height: (bottom - top) * asset.height,
  }
}
export function imagePoint(layer: Layer, asset: Asset, position: Point): Point {
  const local = localPoint(layer, position)
  const view = imageViewport(layer, asset)
  const scale = Math.max(layer.width / view.width, layer.height / view.height)
  const sourceX = view.x + view.width / 2 + (local[0] - layer.width / 2) / scale
  const sourceY = view.y + view.height / 2 + (local[1] - layer.height / 2) / scale
  return [
    Math.max(0, Math.min(1, sourceX / asset.width)),
    Math.max(0, Math.min(1, sourceY / asset.height)),
  ]
}
export function validToneArea(points: Point[]): boolean {
  return points.length >= 3 && area(points) > Number.EPSILON
}
export function validRegion(points: Point[]): boolean {
  return points.length >= 3 && area(points) > 0.00001
}
export function maskSvg(mask: ImageMask, width: number, height: number): string {
  const polygon = (points: Point[], fill: string) =>
    `<polygon points="${points.map(([x, y]) => `${x * width},${y * height}`).join(' ')}" fill="${fill}"/>`
  const outside = mask.inverted ? 'white' : 'black'
  const inside = mask.inverted ? 'black' : 'white'
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${outside}"/>${polygon(mask.points, inside)}${(mask.holes ?? []).map((hole) => polygon(hole, outside)).join('')}</svg>`
}
