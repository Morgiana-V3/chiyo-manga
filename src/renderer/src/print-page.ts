import { screenRaster, writeScreenRaster } from './screen-print'
import { createApp } from 'vue'
import type { Layer, Page } from '../../shared/model'
import { panelVertices } from '../../shared/panel-geometry'
import { canvasPanelSource } from '../../shared/canvas-panel'
import type { ArtworkView } from '../../shared/layers'
import PrintPage from './components/PrintPage.vue'

export async function inlineAsset(href: string): Promise<string> {
  const response = await fetch(href)
  if (!response.ok) throw new Error('导出时无法读取画稿素材')
  const blob = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('导出时无法解码画稿素材'))
    reader.readAsDataURL(blob)
  })
}

export async function printHash(url: string): Promise<string> {
  const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (ch) => ch.charCodeAt(0))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

// The proof also locates a detail in page coordinates. Keep its transform in the signature.
export async function featureShotHash(page: Page, panel: Layer, rendered?: string) {
  const image = await printHash(rendered ?? (await renderPrintPage(page, panel, 'sample-final')))
  const signature = JSON.stringify([
    image,
    page.width,
    page.height,
    panel.x,
    panel.y,
    panel.width,
    panel.height,
    panel.rotation,
  ])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signature))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function renderPrintPage(
  page: Page,
  panel?: Layer,
  view: ArtworkView = 'final',
  inspect?: (root: SVGSVGElement) => void,
): Promise<string> {
  const mount = document.createElement('div')
  const app = createApp(PrintPage, { page, view })
  app.mount(mount)
  try {
    const root = mount.querySelector('svg')!
    if (inspect) {
      mount.style.cssText =
        'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none'
      mount.setAttribute('aria-hidden', 'true')
      document.body.append(mount)
      try {
        inspect(root)
      } finally {
        mount.remove()
      }
    }
    const assets = new Map<string, string>()
    for (const image of root.querySelectorAll('image')) {
      const screen = image.getAttribute('data-screen-raster')
      if (screen) {
        writeScreenRaster(image, await screenRaster(screen))
        image.removeAttribute('data-screen-raster')
        continue
      }
      const href = image.getAttribute('href')!
      const data = assets.get(href) ?? (await inlineAsset(href))
      assets.set(href, data)
      image.setAttribute('href', data)
    }
    const blob = new Blob([new XMLSerializer().serializeToString(root)], {
      type: 'image/svg+xml;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      const output = document.createElement('canvas')
      output.width = Math.round(panel?.width ?? page.width)
      output.height = Math.round(panel?.height ?? page.height)
      // Keep saved print proofs on their original raster path. New pages use CPU sampling
      // because Chromium may change GPU downsampling after the first draw of a small figure.
      const software =
        view === 'sample-art' ||
        view === 'sample-final' ||
        page.printRenderer === 'software-v1' ||
        page.layers.some((l) => l.sceneCamera || l.screenPhoto)
      const ctx = output.getContext('2d', software ? { willReadFrequently: true } : undefined)!
      if (panel) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, output.width, output.height)
        ctx.scale(output.width / panel.width, output.height / panel.height)
        ctx.beginPath()
        panelVertices(panel).forEach(([x, y], i) => {
          if (i === 0) ctx.moveTo(x * panel.width, y * panel.height)
          else ctx.lineTo(x * panel.width, y * panel.height)
        })
        ctx.closePath()
        ctx.clip()
        ctx.translate(panel.width / 2, panel.height / 2)
        ctx.rotate((-panel.rotation * Math.PI) / 180)
        ctx.translate(-panel.x - panel.width / 2, -panel.y - panel.height / 2)
      }
      ctx.drawImage(image, 0, 0)
      return output.toDataURL('image/png')
    } finally {
      URL.revokeObjectURL(url)
    }
  } finally {
    app.unmount()
  }
}

export function renderPanelInk(page: Page, panel: Layer) {
  const { sourcePage } = canvasPanelSource(page, panel)
  return renderPrintPage({ ...sourcePage, printRenderer: 'software-v1' }, panel, 'visible')
}

export function renderWorkspacePage(
  pages: Page[] | undefined,
  pageId?: string,
  panelId?: string,
  view: ArtworkView | 'edit-ink' = 'final',
): Promise<string> {
  const page = pages?.find((entry) => entry.id === pageId)
  if (!page) {
    throw new Error('页面尚未就绪')
  }
  const panel = page.layers.find((layer) => layer.kind === 'panel' && layer.id === panelId)
  if (panelId && !panel) {
    throw new Error('目标格框已变化')
  }
  if (view === 'edit-ink') {
    if (!panel) {
      throw new Error('请选择要编辑的画格')
    }
    return renderPanelInk(page, panel)
  }
  return renderPrintPage(page, panel, view)
}
