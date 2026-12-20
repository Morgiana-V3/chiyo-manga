/** 解析 PSD 的尺寸、图层树与可用图像，把选中的图层转换为书稿页面。 */
import { initializeCanvas, readPsd, type Layer as PsdLayer } from 'ag-psd'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import sharp from 'sharp'

import { fileLimits, mediaLimits, megabyte } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { makeLayer, type Layer, type Page, type PsdPreview } from '@/shared/model'

const decodeOptions = {
  useImageData: true,
  skipThumbnail: true,
  skipLinkedFilesData: true,
  totalMemoryLimit: fileLimits.psdMemoryBytes,
}
initializeCanvas(
  () => {
    throw new UserIssue('此 PSD 需要未支持的画布转换')
  },
  (width, height) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
    colorSpace: 'srgb',
  }),
)

/**
 * 读取供分层导入使用的 PSD 文件内容。
 * @example const bytes = await psdService.readPsdFile(path)
 */
const readPsdFile = async (path: string) => {
  if ((await stat(path)).size > fileLimits.psdBytes) {
    throw new UserIssue('PSD 单文件上限为 ' + fileLimits.psdBytes / megabyte + ' MB')
  }
  return readFile(path)
}

/**
 * 解析 PSD 的画布尺寸和可导入图层，供导入前预览。
 * @example const preview = psdService.inspectPsd(bytes, path)
 */
const inspectPsd = (bytes: Buffer, path: string): PsdPreview => {
  if (
    bytes.length < 26 ||
    bytes.length > fileLimits.psdBytes ||
    bytes.toString('ascii', 0, 4) !== '8BPS' ||
    bytes.readUInt16BE(4) !== 1
  ) {
    throw new UserIssue('请选择有效的 PSD 文件')
  }
  const height = bytes.readUInt32BE(14)
  const width = bytes.readUInt32BE(18)
  if (Math.min(width, height) < 256 || Math.max(width, height) > 6000) {
    throw new UserIssue('PSD 页面尺寸需在 256–6000 px 之间')
  }
  if (bytes.readUInt16BE(22) !== 8 || ![1, 3].includes(bytes.readUInt16BE(24))) {
    throw new UserIssue('请选择 8 位 RGB 或灰度 PSD')
  }
  const psd = readPsd(bytes, {
    ...decodeOptions,
    skipLayerImageData: true,
    skipCompositeImageData: true,
  })
  const resolution = psd.imageResources?.resolutionInfo
  const dpi = Math.round(
    resolution
      ? resolution.horizontalResolution *
          (resolution.horizontalResolutionUnit === 'PPCM' ? 2.54 : 1)
      : 300,
  )
  const warnings: PsdPreview['warnings'] = []
  let layerCount = 0
  let canImportLayers = false
  let isGeometryFits = true
  let pixelCount = 0
  const visit = (layers: PsdLayer[], depth: number) => {
    for (const layer of layers) {
      const issues: string[] = []
      if (layer.blendMode && !['normal', 'pass through'].includes(layer.blendMode)) {
        issues.push('混合模式')
      }
      if (layer.clipping || layer.mask || layer.realMask || layer.vectorMask) {
        issues.push('剪贴或蒙版')
      }
      if (
        layer.effects ||
        layer.adjustment ||
        layer.filterMask ||
        (layer.fillOpacity !== undefined && layer.fillOpacity !== 1)
      ) {
        issues.push('图层效果或调整')
      }
      if (layer.text || layer.vectorFill || layer.placedLayer) {
        issues.push('文字、矢量或智能对象将以像素导入')
      }
      if (layer.children) {
        layerCount++
        isGeometryFits &&= depth < 8
        visit(layer.children, depth + 1)
      } else {
        const width = (layer.right ?? 0) - (layer.left ?? 0)
        const height = (layer.bottom ?? 0) - (layer.top ?? 0)
        if (width > 0 && height > 0) {
          canImportLayers = true
          layerCount++
          pixelCount += width * height
          isGeometryFits &&=
            Math.max(width, height, Math.abs(layer.left ?? 0), Math.abs(layer.top ?? 0)) <= 10000
        } else {
          issues.push('没有可用的像素内容')
        }
      }
      if (issues.length && warnings.length < 500) {
        warnings.push({ name: (layer.name || '未命名图层').slice(0, 200), issues })
      }
    }
  }
  visit(psd.children ?? [], 0)
  if (!isGeometryFits || layerCount > 500 || pixelCount > 45_000_000) {
    warnings.unshift({
      name: '文档',
      issues: ['分层尺寸、数量、像素总量或嵌套超过工程容量，可导入合成图'],
    })
  }
  return {
    ticket: randomUUID(),
    name: (basename(path, extname(path)).trim() || 'PSD 画稿').slice(0, 150),
    width,
    height,
    dpi: dpi >= 72 && dpi <= 1200 ? dpi : 300,
    layerCount,
    canImportLayers:
      canImportLayers && isGeometryFits && layerCount <= 500 && pixelCount <= 45_000_000,
    warnings,
  }
}

/**
 * 按照选定模式将 PSD 预览中的图层转换为漫画页数据。
 * @example await psdService.buildPsdPage(bytes, preview, 'layers')
 */
const buildPsdPage = async (bytes: Buffer, preview: PsdPreview, mode: 'layers' | 'merged') => {
  if (mode === 'layers' && !preview.canImportLayers) {
    throw new UserIssue('该文件只能导入合成图')
  }
  const isMerged = mode === 'merged'
  const psd = readPsd(bytes, {
    ...decodeOptions,
    skipLayerImageData: isMerged,
    skipCompositeImageData: !isMerged,
  })
  const { name, width, height, dpi } = preview
  const page: Page = {
    id: randomUUID(),
    name,
    width,
    height,
    dpi,
    margin: 0,
    printRenderer: 'software-v1',
    layers: [],
  }
  const images: { png: Buffer; width: number; height: number; layerId: string; name: string }[] = []
  const layers = async (items: PsdLayer[], folderId?: string) => {
    for (const item of items) {
      const name = (item.name?.trim() || 'PSD 图层').slice(0, 180)
      const shared: Partial<Layer> = {
        name,
        folderId,
        visible: !item.hidden,
        opacity: item.opacity ?? 1,
      }
      if (item.children) {
        const folder = makeLayer('group', { ...shared, x: 0, y: 0 })
        page.layers.push(folder)
        await layers(item.children, folder.id)
      } else if (item.imageData) {
        const { width, height, data } = item.imageData
        if (!width || !height || data.BYTES_PER_ELEMENT !== 1) {
          continue
        }
        const rgba = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        const layer = makeLayer('image', {
          ...shared,
          x: item.left ?? 0,
          y: item.top ?? 0,
          width: Math.max(8, width),
          height: Math.max(8, height),
        })
        const png = await sharp(rgba, { raw: { width, height, channels: 4 } })
          .extend({
            left: 0,
            top: 0,
            right: layer.width - width,
            bottom: layer.height - height,
            background: '#0000',
          })
          .png()
          .toBuffer()
        if (png.length > mediaLimits.imageBytes) {
          throw new UserIssue(name + ' · 单个图层超过 ' + mediaLimits.imageSizeMb + ' MB')
        }
        page.layers.push(layer)
        images.push({ png, width: layer.width, height: layer.height, layerId: layer.id, name })
      }
    }
  }
  await layers(isMerged ? [{ name, imageData: psd.imageData }] : (psd.children ?? []))
  if (!images.length) {
    throw new UserIssue(isMerged ? '文件中没有保存可用的合成图' : '文件中没有可导入的图层')
  }
  return { page, images }
}

/**
 * 读取 PSD 并在导入前检查分层结构。
 * @example const preview = psdService.inspectPsd(bytes, path)
 */
const psdService = { readPsdFile, inspectPsd, buildPsdPage }

export { psdService }
