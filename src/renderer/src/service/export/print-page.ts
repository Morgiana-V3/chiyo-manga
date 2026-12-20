/** 接收启动时注册的页面渲染组件，在独立容器完成画稿输出后释放资源。 */
import { createApp, type Component } from 'vue'

import { UserIssue } from '@/shared/outcome'
import { panelExportPolygons } from '@/shared/artwork/breakout'
import { artworkLayers, isLayerVisible, type ArtworkView } from '@/shared/layer/layers'
import type { Layer, Page } from '@/shared/model'
import { panelVertices } from '@/shared/panel/panel-geometry'
import { withoutStoryboardText } from '@/shared/storyboard'
import { canvasPanelSource } from '@/shared/board/canvas-panel'
import { inlineAsset } from '@/renderer/src/lib/inline-asset'
import { state } from '@/renderer/src/service/editor'
import { fontLoader } from '@/renderer/src/service/lettering'

import { screenRaster, writeScreenRaster } from './screen-print'

let pageRenderer: Component | undefined

/**
 * 注册页面排版组件并返回释放方法，渲染服务由此避免依赖工作台界面。
 * @example printService.registerPageRenderer(component)
 */
const registerPageRenderer = (component: Component) => {
  pageRenderer = component
  return () => {
    if (pageRenderer === component) {
      pageRenderer = undefined
    }
  }
}

/**
 * 按页面或画格取景渲染成可导出的 PNG 数据地址。
 * @example const png = await printService.renderPrintPage({ page })
 */
const renderPrintPage = async ({
  page,
  panel,
  view = 'final',
  options = {},
}: {
  page: Page
  panel?: Layer
  view?: ArtworkView
  options?:
    | { includeBreakout?: boolean; inspect?: (root: SVGSVGElement) => void }
    | ((root: SVGSVGElement) => void)
}): Promise<string> => {
  const inspect = typeof options === 'function' ? options : options.inspect
  const mount = document.createElement('div')
  const visible = artworkLayers(page.layers, view).filter((l) => isLayerVisible(page.layers, l))
  const usedFonts = new Set(visible.map((l) => l.fontFamily))
  const fonts = (state.value?.project.fonts ?? []).filter((f) => usedFonts.has(f.id))
  await Promise.all(fonts.map(fontLoader.ensureFont))
  const extended = !!panel && typeof options !== 'function' && options.includeBreakout
  if (!pageRenderer) {
    throw new UserIssue('页面渲染尚未就绪。', 'SERVICE_UNAVAILABLE')
  }
  const app = createApp(pageRenderer, { page, view, exportPanel: extended ? panel.id : undefined })
  app.config.idPrefix = 'print-' + crypto.randomUUID()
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
    if (extended && panel) {
      const points = panelExportPolygons(panel, visible).flat()
      let left = Infinity
      let top = Infinity
      let right = -Infinity
      let bottom = -Infinity
      for (const [x, y] of points) {
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x)
        bottom = Math.max(bottom, y)
      }
      left = Math.floor(left + 1e-8)
      top = Math.floor(top + 1e-8)
      const width = Math.ceil(right - 1e-8) - left
      const height = Math.ceil(bottom - 1e-8) - top
      const content = document.createElementNS(root.namespaceURI!, 'g')
      content.setAttribute(
        'transform',
        `translate(${panel.width / 2} ${panel.height / 2}) rotate(${-panel.rotation}) translate(${-panel.x - panel.width / 2} ${-panel.y - panel.height / 2})`,
      )
      content.append(...Array.from(root.childNodes))
      root.append(content)
      root.setAttribute('viewBox', `${left} ${top} ${width} ${height}`)
      root.setAttribute('width', String(width))
      root.setAttribute('height', String(height))
    }
    if (fonts.length) {
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
      style.textContent = (
        await Promise.all(
          fonts.map(
            async (f) =>
              `@font-face {font-family:"Chiyo-${f.id}";src:url("${await inlineAsset('chiyo://font/' + f.id)}")}`,
          ),
        )
      ).join('\n')
      root.prepend(style)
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
      if (href.startsWith('data:image/png;base64,')) {
        continue
      }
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
      output.width = Number(root.getAttribute('width'))
      output.height = Number(root.getAttribute('height'))
      if (panel && !extended) {
        output.width = Math.round(panel.width)
        output.height = Math.round(panel.height)
      }
      // 正式出稿沿用 Chromium 的字体抗锯齿和显示栅格化。原图取样与编辑校样使用可重复的处理方式。
      const isSoftware =
        view !== 'final' &&
        (view === 'sample-art' ||
          view === 'sample-final' ||
          page.printRenderer === 'software-v1' ||
          page.layers.some((l) => l.sceneCamera || l.screenPhoto || l.surfaceText))
      const ctx = output.getContext('2d', isSoftware ? { willReadFrequently: true } : undefined)!
      if (extended) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, output.width, output.height)
      }
      if (panel && !extended) {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, output.width, output.height)
        ctx.scale(output.width / panel.width, output.height / panel.height)
        ctx.beginPath()
        panelVertices(panel).forEach(([x, y], i) =>
          i === 0
            ? ctx.moveTo(x * panel.width, y * panel.height)
            : ctx.lineTo(x * panel.width, y * panel.height),
        )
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

/**
 * 按画格范围渲染用于检查墨迹的页面图像。
 * @example await printService.renderPanelInk(page, panel)
 */
const renderPanelInk = (page: Page, panel: Layer) => {
  const { sourcePage } = canvasPanelSource(page, panel)
  return renderPrintPage({
    page: { ...sourcePage, printRenderer: 'software-v1' },
    panel,
    view: 'visible',
  })
}

/**
 * 定位工作区页面并按指定范围渲染预览。
 * @example await printService.renderWorkspacePage({ pages, pageId, panelId, view })
 */
const renderWorkspacePage = ({
  pages,
  pageId,
  panelId,
  view = 'final',
}: {
  pages: Page[] | undefined
  pageId?: string
  panelId?: string
  view?: ArtworkView | 'edit-ink' | 'storyboard-no-text'
}): Promise<string> => {
  const page = pages?.find((entry) => entry.id === pageId)
  if (!page) {
    throw new UserIssue('页面尚未就绪')
  }
  const panel = page.layers.find((layer) => layer.kind === 'panel' && layer.id === panelId)
  if (panelId && !panel) {
    throw new UserIssue('目标格框已变化')
  }
  if (view === 'storyboard-no-text') {
    if (!page.storyboard) {
      throw new UserIssue('仅分镜稿可去字导出')
    }
    return renderPrintPage({ page: withoutStoryboardText(page), panel })
  }
  if (view === 'edit-ink') {
    if (!panel) {
      throw new UserIssue('请选择要编辑的画格')
    }
    return renderPanelInk(page, panel)
  }
  return renderPrintPage({ page, panel, view })
}

/**
 * 按页面、画格或工作区范围渲染输出。
 * @example const png = await printService.renderPrintPage({ page })
 */
const printService = { registerPageRenderer, renderPrintPage, renderPanelInk, renderWorkspacePage }

export { printService }
