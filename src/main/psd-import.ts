import { initializeCanvas, readPsd, type Layer as PsdLayer } from 'ag-psd'
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import sharp from 'sharp'
import { makeLayer, type Layer, type Page, type PsdPreview } from '../shared/model'

const decodeOptions = {
  useImageData: true,
  skipThumbnail: true,
  skipLinkedFilesData: true,
  totalMemoryLimit: 256 * 1024 * 1024,
}
const fileLimit = 160 * 1024 * 1024
initializeCanvas(
  () => {
    throw new Error('此 PSD 需要未支持的画布转换')
  },
  (width, height) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
    colorSpace: 'srgb',
  }),
)

export async function readPsdFile(path: string) {
  if ((await stat(path)).size > fileLimit) {
    throw new Error('PSD 单文件上限为 160 MB')
  }
  return readFile(path)
}

export function inspectPsd(bytes: Buffer, path: string): PsdPreview {
  if (
    bytes.length < 26 ||
    bytes.length > fileLimit ||
    bytes.toString('ascii', 0, 4) !== '8BPS' ||
    bytes.readUInt16BE(4) !== 1
  ) {
    throw new Error('请选择有效的 PSD 文件')
  }
  const height = bytes.readUInt32BE(14)
  const width = bytes.readUInt32BE(18)
  if (Math.min(width, height) < 256 || Math.max(width, height) > 6000) {
    throw new Error('PSD 页面尺寸需在 256–6000 px 之间')
  }
  if (bytes.readUInt16BE(22) !== 8 || ![1, 3].includes(bytes.readUInt16BE(24))) {
    throw new Error('请选择 8 位 RGB 或灰度 PSD')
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
  let geometryFits = true
  let pixelCount = 0
  function visit(layers: PsdLayer[], depth: number) {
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
        geometryFits &&= depth < 8
        visit(layer.children, depth + 1)
      } else {
        const width = (layer.right ?? 0) - (layer.left ?? 0)
        const height = (layer.bottom ?? 0) - (layer.top ?? 0)
        if (width > 0 && height > 0) {
          canImportLayers = true
          layerCount++
          pixelCount += width * height
          geometryFits &&=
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
  if (!geometryFits || layerCount > 500 || pixelCount > 45_000_000) {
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
      canImportLayers && geometryFits && layerCount <= 500 && pixelCount <= 45_000_000,
    warnings,
  }
}

export async function buildPsdPage(bytes: Buffer, preview: PsdPreview, mode: 'layers' | 'merged') {
  if (mode === 'layers' && !preview.canImportLayers) {
    throw new Error('该文件只能导入合成图')
  }
  const merged = mode === 'merged'
  const psd = readPsd(bytes, {
    ...decodeOptions,
    skipLayerImageData: merged,
    skipCompositeImageData: !merged,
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
  async function layers(items: PsdLayer[], folderId?: string) {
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
        if (png.length > 30 * 1024 * 1024) {
          throw new Error(name + ' · 单个图层超过 30 MB')
        }
        page.layers.push(layer)
        images.push({ png, width: layer.width, height: layer.height, layerId: layer.id, name })
      }
    }
  }
  await layers(merged ? [{ name, imageData: psd.imageData }] : (psd.children ?? []))
  if (!images.length) {
    throw new Error(merged ? '文件中没有保存可用的合成图' : '文件中没有可导入的图层')
  }
  return { page, images }
}
