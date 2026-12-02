import { z } from 'zod'

export const printSettings = z.object({
  paper: z.enum(['native', 'uniform']),
  width: z.number().min(10).max(1500),
  height: z.number().min(10).max(1500),
  fit: z.enum(['inside', 'contain', 'cover']),
  inset: z.number().min(0).max(100),
  bleed: z.number().min(0).max(20),
  marks: z.boolean(),
})
export type PrintSettings = z.infer<typeof printSettings>
export const manuscriptExportSettings = z.object({
  format: z.enum(['cbz', 'pdf']),
  first: z.number().int().min(1).max(100),
  last: z.number().int().min(1).max(100),
  gray: z.boolean(),
  name: z.string().trim().max(150),
  print: printSettings,
})
export type ManuscriptExportSettings = z.infer<typeof manuscriptExportSettings>
export const defaultPrintSettings: PrintSettings = {
  paper: 'native',
  width: 70,
  height: 100,
  fit: 'inside',
  inset: 2,
  bleed: 0,
  marks: false,
}
export interface PressPage {
  name: string
  width: number
  height: number
  dpi: number
  fallbackDpi: boolean
  gray: boolean
  // Pixel edges in source coordinates; exclusive right and bottom.
  ink: [number, number, number, number] | null
  thumbnail: string
  hash: string
}
export interface PressBook {
  ticket: string
  name: string
  pages: PressPage[]
}
export function pressGeometry(
  page: Pick<PressPage, 'width' | 'height' | 'dpi' | 'ink'>,
  settings: PrintSettings,
) {
  const b = settings.bleed
  const originalW = (page.width * 25.4) / page.dpi
  const originalH = (page.height * 25.4) / page.dpi
  const trimW = settings.paper === 'native' ? originalW - 2 * b : settings.width
  const trimH = settings.paper === 'native' ? originalH - 2 * b : settings.height
  if (Math.min(trimW, trimH) <= 0) throw new Error('出血宽度超过原稿可裁范围')
  const bleedW = trimW + 2 * b
  const bleedH = trimH + 2 * b
  const inside = settings.paper === 'uniform' && settings.fit === 'inside'
  const availableW = inside ? trimW - 2 * settings.inset : bleedW
  const availableH = inside ? trimH - 2 * settings.inset : bleedH
  if (Math.min(availableW, availableH) <= 0) throw new Error('页内留白超过净裁尺寸')
  const scale =
    settings.paper === 'native'
      ? 25.4 / page.dpi
      : (settings.fit === 'cover' ? Math.max : Math.min)(
          availableW / page.width,
          availableH / page.height,
        )
  const imageW = page.width * scale
  const imageH = page.height * scale
  const slug = settings.marks ? 7 : 0
  const bleedX = slug
  const trimX = slug + b
  const x = slug + (bleedW - imageW) / 2
  const y = slug + (bleedH - imageH) / 2
  const ink = page.ink
  const outside =
    !!ink &&
    (x + ink[0] * scale < trimX - 1e-7 ||
      y + ink[1] * scale < trimX - 1e-7 ||
      x + ink[2] * scale > trimX + trimW + 1e-7 ||
      y + ink[3] * scale > trimX + trimH + 1e-7)
  return {
    trimW,
    trimH,
    bleedW,
    bleedH,
    mediaW: bleedW + 2 * slug,
    mediaH: bleedH + 2 * slug,
    bleedX,
    trimX,
    x,
    y,
    imageW,
    imageH,
    effectiveDpi: 25.4 / scale,
    outside,
  }
}
export type PressGeometry = ReturnType<typeof pressGeometry>
export function cropLines(g: PressGeometry) {
  const left = g.trimX
  const right = left + g.trimW
  const top = g.trimX
  const bottom = top + g.trimH
  const edge = g.bleedX
  return [top, bottom]
    .flatMap((y) => [
      [edge - 6, y, edge - 1, y],
      [g.mediaW - edge + 1, y, g.mediaW - edge + 6, y],
    ])
    .concat(
      [left, right].flatMap((x) => [
        [x, edge - 6, x, edge - 1],
        [x, g.mediaH - edge + 1, x, g.mediaH - edge + 6],
      ]),
    )
}
