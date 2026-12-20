/** 按选定节点或框选范围生成画布图片，并把导出请求交给桌面窗口。 */
import { h, ref, render, type Component } from 'vue'

import { UserIssue } from '@/shared/outcome'
import { withoutStoryboardText } from '@/shared/storyboard-page'
import { cameraScene, resolveBlocking } from '@/shared/board'
import { editorFeedback, assetUrl, state, commandService } from '@/renderer/src/service/editor'
import { inlineAsset } from '@/renderer/src/lib/inline-asset'
import { printService } from '@/renderer/src/service/print-page'
import { outputAsset } from '@/renderer/src/service/nai-v5'
import { drawStudio } from '@/renderer/src/service/camera-render'
import { intersects, type BoardBox as Bounds } from '@/renderer/src/service/board-geometry'

import type { BoardItems, CanvasItem } from './board-items'

type ExportTarget = {
  model: BoardItems
  displayBounds: (item: CanvasItem) => Bounds
  workspaceName: () => string | undefined
  blockingMap: Component
}

/**
 * 根据画布内容与节点边界准备画面导出。
 * @example useBoardExport({ model, displayBounds, workspaceName, blockingMap })
 */
const useBoardExport = ({ model, displayBounds, workspaceName, blockingMap }: ExportTarget) => {
  const { items, pageById, itemTitle, itemCrop } = model
  const isExporting = ref(false)
  const itemImageUrl = async ({
    item,
    isTextHidden = false,
  }: {
    item: CanvasItem
    isTextHidden?: boolean
  }): Promise<string> => {
    if (item.kind === 'camera' && state.value) {
      const canvas = document.createElement('canvas')
      drawStudio({ canvas, scene: cameraScene(state.value.project, item), edge: 1920 })
      return canvas.toDataURL('image/png')
    }
    if (item.kind === 'blocking') {
      const host = document.createElement('div')
      const previous = state.value && resolveBlocking(state.value.project, item.previous)
      const size = Math.max(1260, Math.ceil(displayBounds(item).width))
      let source: string
      try {
        render(h(blockingMap, { layout: item.layout, previous }), host)
        const root = host.querySelector('svg')
        if (!root) {
          throw new UserIssue('走位图尚未就绪，请稍后再试。')
        }
        root.setAttribute('width', String(size))
        root.setAttribute('height', String(size))
        source = new XMLSerializer().serializeToString(root)
      } finally {
        render(null, host)
      }
      const canvas = makeCanvas(size, size)
      const image = await loadImage(
        'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source),
      )
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      return canvas.toDataURL('image/png')
    }
    if (item.kind === 'page') {
      const page = pageById(item.pageId)
      if (!page) {
        throw new UserIssue('找不到这张构图')
      }
      return printService.renderPrintPage({
        page: isTextHidden ? withoutStoryboardText(page) : page,
      })
    }
    if (item.kind === 'text') {
      const canvas = makeCanvas(Math.ceil(item.width), Math.ceil(item.height))
      const context = canvas.getContext('2d')!
      context.font = '16px "Segoe UI", "Microsoft YaHei", sans-serif'
      context.fillStyle = '#e3e3e7'
      context.textBaseline = 'top'
      let y = 7
      for (const paragraph of item.text.split('\n')) {
        let line = ''
        for (const character of paragraph) {
          if (line && context.measureText(line + character).width > item.width - 16) {
            context.fillText(line, 8, y)
            y += 23.2
            line = ''
          }
          line += character
        }
        context.fillText(line, 8, y)
        y += 23.2
      }
      return canvas.toDataURL('image/png')
    }
    const asset = outputAsset(item)
    if (!asset) {
      throw new UserIssue('此节点尚无生成结果')
    }
    return inlineAsset(assetUrl(asset))
  }

  const makeCanvas = (width: number, height: number): HTMLCanvasElement => {
    if (width > 8192 || height > 8192 || width * height > 32000000) {
      throw new UserIssue('导出区域过大，请缩小选区')
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }

  const loadImage = async (url: string): Promise<HTMLImageElement> => {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  }

  const savePng = async (url: string, name: string): Promise<void> => {
    const path = await window.chiyo.exportPanelPng(url, name.slice(0, 240))
    if (path) {
      editorFeedback.notify(`已导出：${path}`)
    }
  }

  const runExport = async (task: () => Promise<void>): Promise<void> => {
    if (isExporting.value || state.value?.busy) {
      return
    }
    isExporting.value = true
    try {
      await commandService.run(task)
    } finally {
      isExporting.value = false
    }
  }

  const exportItem = async ({
    item,
    isTextHidden = false,
  }: {
    item: CanvasItem
    isTextHidden?: boolean
  }): Promise<void> => {
    await runExport(async () => {
      const url = await itemImageUrl({ item, isTextHidden: isTextHidden })
      const crop = itemCrop(item)
      if (!crop) {
        await savePng(url, itemTitle(item) + (isTextHidden ? ' · 无字参考' : ''))
        return
      }
      const image = await loadImage(url)
      const canvas = makeCanvas(crop.width, crop.height)
      canvas
        .getContext('2d')!
        .drawImage(
          image,
          crop.left,
          crop.top,
          crop.width,
          crop.height,
          0,
          0,
          crop.width,
          crop.height,
        )
      await savePng(canvas.toDataURL('image/png'), itemTitle(item))
    })
  }

  const exportArea = async (bounds: Bounds): Promise<void> => {
    await runExport(async () => {
      const matches = items.value
        .filter(
          (item) =>
            item.kind === 'page' ||
            item.kind === 'text' ||
            item.kind === 'blocking' ||
            item.kind === 'camera' ||
            outputAsset(item),
        )
        .map((item) => ({ item, box: displayBounds(item) }))
        .filter(({ box }) => intersects(box, bounds))
      if (!matches.length) {
        throw new UserIssue('选区内没有可导出的内容')
      }
      const canvas = makeCanvas(Math.ceil(bounds.width), Math.ceil(bounds.height))
      const ctx = canvas.getContext('2d')!
      ctx.translate(-bounds.x, -bounds.y)
      for (const { item, box } of matches) {
        const image = await loadImage(await itemImageUrl({ item }))
        const crop = itemCrop(item)
        if (item.kind === 'camera') {
          const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight)
          const width = image.naturalWidth * scale
          const height = image.naturalHeight * scale
          ctx.drawImage(
            image,
            box.x + (box.width - width) / 2,
            box.y + (box.height - height) / 2,
            width,
            height,
          )
          continue
        }
        ctx.drawImage(
          image,
          crop?.left ?? 0,
          crop?.top ?? 0,
          crop?.width ?? image.naturalWidth,
          crop?.height ?? image.naturalHeight,
          box.x,
          box.y,
          box.width,
          box.height,
        )
      }
      await savePng(canvas.toDataURL('image/png'), `${workspaceName() ?? '画布'} · 选区`)
    })
  }

  return { exporting: isExporting, exportItem, exportArea }
}

export { useBoardExport }
