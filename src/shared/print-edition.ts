import { z } from 'zod'
import { artworkLayers, visiblePrintLayers } from './layers'
import type { Project, Page } from './model'
import { socialSettings, socialPresets, socialPreset } from './social-edition'

export const printSettings = z.object({
  paper: z.enum(['native', 'uniform']),
  width: z.number().min(10).max(1500),
  height: z.number().min(10).max(1500),
  fit: z.enum(['inside', 'contain', 'cover']),
  inset: z.number().min(0).max(100),
  bleed: z.number().min(0).max(20),
  marks: z.boolean(),
  doubleSpread: z.boolean().optional(),
})
export type PrintSettings = z.infer<typeof printSettings>
export const manuscriptExportSettings = z
  .object({
    format: z.enum(['cbz', 'pdf', 'reader', 'html', 'social']),
    social: socialSettings.optional(),
    includeChapters: z.boolean().optional(),
    includeNotes: z.boolean().optional(),
    includeArt: z.boolean().optional(),
    artOnly: z.boolean().optional(),
    first: z.number().int().min(1).max(100),
    last: z.number().int().min(1).max(100),
    gray: z.boolean(),
    name: z.string().trim().max(150),
    print: printSettings,
  })
  .transform((o) => {
    if (o.format === 'social')
      return { ...o, social: o.social ?? socialPreset(), print: { ...defaultPrintSettings } }
    if (o.format === 'html')
      return {
        ...o,
        includeChapters: !o.artOnly && !!o.includeChapters,
        includeNotes: !o.artOnly && !!o.includeNotes,
        includeArt: !o.artOnly && !!o.includeArt,
        print: { ...defaultPrintSettings },
      }
    if (o.format === 'reader') return { ...o, print: { ...defaultPrintSettings } }
    return o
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
// Use the same subset in manuscript checks, the proof and the final renderer.
export function printProject(project: Project, artOnly?: boolean): Project {
  if (!artOnly) return project
  return {
    ...project,
    pages: project.pages.map((page) => {
      const layers = artworkLayers(page.layers, 'sample-art')
      return {
        ...page,
        layers,
        storyLinks: page.storyLinks?.filter(
          (link) => link.mode === 'visual' && layers.some((l) => l.id === link.targetId),
        ),
      }
    }),
  }
}

export function needsColorCheck(page: Page) {
  const tinted = (hex: string) => hex !== 'none' && !/^#([0-9a-f]{2})\1\1$/i.test(hex)
  return visiblePrintLayers(page).some(
    (l) =>
      !!l.sceneCamera ||
      !!l.screenPhoto ||
      (l.kind === 'image' && !l.grayscale) ||
      (l.soundCurve && tinted(l.soundCurve.border)) ||
      tinted(l.stroke) ||
      tinted(l.fill),
  )
}

export function editionExtension(format: ManuscriptExportSettings['format']) {
  if (format === 'social') return 'zip'
  return format === 'reader' ? 'pdf' : format
}
export function editionFilename(settings: ManuscriptExportSettings, title: string) {
  const ext = '.' + editionExtension(settings.format)
  const raw =
    (settings.name || title)
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/[. ]+$/, '')
      .replace(/\.(cbz|pdf|html?|zip)$/i, '') || '书稿'
  let suffix = settings.format === 'reader' ? ' · 阅读版' : ''
  if (settings.format === 'html') suffix = ' · 试读'
  if (settings.format === 'social')
    suffix = ' · ' + socialPresets[settings.social?.preset ?? 'strip'].name
  if (settings.artOnly) suffix += ' · 无字稿'
  return (raw.endsWith(suffix) ? raw : raw + suffix) + ext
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
  page: Pick<PressPage, 'width' | 'height' | 'dpi' | 'ink'> & { spread?: boolean },
  settings: PrintSettings,
) {
  const b = settings.bleed
  const originalW = (page.width * 25.4) / page.dpi
  const originalH = (page.height * 25.4) / page.dpi
  const trimW =
    settings.paper === 'native'
      ? originalW - 2 * b
      : settings.width * (page.spread && settings.doubleSpread ? 2 : 1)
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
