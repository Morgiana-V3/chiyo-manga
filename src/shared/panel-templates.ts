import { z } from 'zod'
import { isLayerVisible, orderedLayers } from './layers'
import type { Layer, Page } from './model'
import type { Point } from './panel-geometry'

export const templateIds = [
  'four-grid',
  'asymmetric-reveal',
  'staggered-tiers',
  'diagonal-clash',
  'vertical-span',
  'middle-banner',
  'pacing-pause',
  'inset-focus',
] as const
export type TemplateId = (typeof templateIds)[number]
export const templateNames: Record<TemplateId, string> = {
  'four-grid': '规则四格',
  'asymmetric-reveal': '铺垫与揭示',
  'staggered-tiers': '错列双层',
  'diagonal-clash': '斜向冲突',
  'vertical-span': '纵向跨行',
  'middle-banner': '中部通栏',
  'pacing-pause': '留白停顿',
  'inset-focus': '同刻插格',
}
const templateFrameSchema = z.object({
  x: z.number().min(-40).max(40),
  y: z.number().min(-40).max(40),
  width: z.number().positive().max(40),
  height: z.number().positive().max(40),
  rotation: z.number().min(-360).max(360),
  strokeWidth: z.number().min(0).max(40),
  stroke: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .or(z.literal('none')),
  fill: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .or(z.literal('none')),
  shape: z.enum(['rectangle', 'ellipse', 'slant', 'polygon']),
  readingOrder: z.number().int().min(1).max(500).nullish(),
  vertices: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(32)
    .optional(),
})
export const savedPanelTemplateSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    frames: z.array(templateFrameSchema).min(1).max(50),
    // Frames stay in reading order for applying scripts and matching old panels.
    // Older saved templates only contain frames, in their original stored order.
    stackOrder: z.array(z.number().int().min(0).max(49)).max(50).optional(),
  })
  .refine(
    ({ frames, stackOrder }) =>
      !stackOrder ||
      (stackOrder.length === frames.length &&
        new Set(stackOrder).size === frames.length &&
        stackOrder.every((index) => index < frames.length)),
    { message: '模板叠放顺序与格框不匹配' },
  )
export type SavedPanelTemplate = z.infer<typeof savedPanelTemplateSchema>
export type TemplateChoice = TemplateId | SavedPanelTemplate
export function capturePanelTemplate(page: Page, name: string) {
  const stack = orderedLayers(page.layers).filter(
    (layer) => layer.kind === 'panel' && isLayerVisible(page.layers, layer),
  )
  const byReading = [...stack].sort(
    (a, b) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501) || a.y - b.y || b.x - a.x,
  )
  const frames = byReading.map(
    ({
      x,
      y,
      width,
      height,
      rotation,
      strokeWidth,
      stroke,
      fill,
      shape,
      readingOrder,
      vertices,
    }) => ({
      x: x / page.width,
      y: y / page.height,
      width: width / page.width,
      height: height / page.height,
      rotation,
      strokeWidth,
      stroke,
      fill,
      shape,
      readingOrder,
      vertices,
    }),
  )
  if (!frames.length || frames.length > 50) {
    throw new Error('模板需要 1–50 个可见漫画格')
  }
  return savedPanelTemplateSchema.parse({
    id: crypto.randomUUID(),
    name,
    frames,
    stackOrder: stack.map((layer) => byReading.indexOf(layer)),
  })
}
type Frame = Pick<
  Layer,
  'x' | 'y' | 'width' | 'height' | 'shape' | 'readingOrder' | 'strokeWidth' | 'fill' | 'vertices'
> &
  Partial<Pick<Layer, 'rotation' | 'stroke'>>
type Box = [number, number, number, number]
function row(top: number, bottom: number, cuts: number[]): Box[] {
  const edges = [0, ...cuts, 1]
  return edges
    .slice(1)
    .map((right, i): Box => [edges[i], top, right, bottom])
    .reverse()
}
const layouts: Record<TemplateId, Box[]> = {
  'four-grid': [...row(0, 0.5, [0.5]), ...row(0.5, 1, [0.5])],
  'asymmetric-reveal': [...row(0, 0.32, [1 / 3, 2 / 3]), ...row(0.32, 1, [])],
  'staggered-tiers': [...row(0, 0.5, [0.64]), ...row(0.5, 1, [0.36])],
  'diagonal-clash': [
    ...row(0, 0.23, []),
    [0.36, 0.23, 1, 0.77],
    [0, 0.23, 0.64, 0.77],
    ...row(0.77, 1, []),
  ],
  'vertical-span': [
    [0.36, 0, 1, 0.5],
    [0.36, 0.5, 1, 1],
    [0, 0, 0.36, 1],
  ],
  'middle-banner': [...row(0, 0.32, [0.5]), ...row(0.32, 0.65, []), ...row(0.65, 1, [0.5])],
  'pacing-pause': [...row(0, 0.34, [0.55]), ...row(0.51, 1, [])],
  'inset-focus': [
    [0, 0, 1, 1],
    [0.62, 0.035, 0.965, 0.34],
  ],
}
export function buildTemplatePanels(
  page: Pick<Page, 'width' | 'height' | 'margin'>,
  templateId: TemplateChoice,
  options?: { gap?: number; gutterH?: number; gutterV?: number; order?: 'reading' | 'stack' },
): Frame[] {
  if (typeof templateId !== 'string') {
    const frames =
      options?.order !== 'reading' && templateId.stackOrder
        ? templateId.stackOrder.map((index) => templateId.frames[index])
        : templateId.frames
    return frames.map((frame) => ({
      ...frame,
      vertices: frame.vertices,
      x: Math.max(-10000, Math.min(10000, frame.x * page.width)),
      y: Math.max(-10000, Math.min(10000, frame.y * page.height)),
      width: Math.max(8, Math.min(10000, frame.width * page.width)),
      height: Math.max(8, Math.min(10000, frame.height * page.height)),
    }))
  }
  const w = page.width - 2 * page.margin
  const h = page.height - 2 * page.margin
  const gap = (value?: number) =>
    Math.min(Math.max(0, value ?? options?.gap ?? Math.min(w, h) * 0.022), Math.min(w, h) * 0.12)
  const gx = gap(options?.gutterH)
  const gy = gap(options?.gutterV)
  return layouts[templateId].map(([l, t, r, b], i) => {
    const x = l * w + (l ? gx / 2 : 0)
    const y = t * h + (t ? gy / 2 : 0)
    const width = r * w - (r < 1 ? gx / 2 : 0) - x
    const height = b * h - (b < 1 ? gy / 2 : 0) - y
    if (Math.min(width, height) < 8) throw new Error('页内可用空间不足，请减小安全边距')
    let vertices: Point[] | undefined
    if (templateId === 'diagonal-clash') {
      const d = (0.28 * w) / width
      if (i === 1)
        vertices = [
          [d, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]
      if (i === 2)
        vertices = [
          [0, 0],
          [1, 0],
          [1 - d, 1],
          [0, 1],
        ]
    }
    return {
      x: x + page.margin,
      y: y + page.margin,
      width,
      height,
      shape: vertices ? 'polygon' : 'rectangle',
      vertices,
      readingOrder: i + 1,
      strokeWidth: templateId === 'inset-focus' && i === 1 ? 2 : 3,
      fill: '#ffffff',
    }
  })
}
