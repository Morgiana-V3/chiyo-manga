import { artworkLayers, isLayerVisible } from './layers'
import type { Project, GenerationSubject, GenerationInput, PixelRect } from './model'

export function castShots(project: Project) {
  const records = new Map(
    project.generations
      .filter((g) => g.status === 'succeeded' && g.resultAssetId && g.input.subjects?.length)
      .map((g) => [g.resultAssetId, g]),
  )
  const assets = new Map(project.assets.map((a) => [a.id, a]))
  return project.pages.flatMap((page, index) => {
    const seen = new Set<string>()
    const layers = artworkLayers(page.layers, 'final')
    return layers.flatMap((layer) => {
      const record = records.get(layer.assetId)
      const asset = layer.assetId && assets.get(layer.assetId)
      if (
        !record ||
        !asset ||
        layer.kind !== 'image' ||
        layer.imageMask ||
        !layer.opacity ||
        !isLayerVisible(layers, layer)
      )
        return []
      let group = layer.folderId
      while (group) {
        const parent = layers.find((l) => l.id === group)
        if (!parent?.opacity) return []
        group = parent.folderId
      }
      const key = [layer.parentId ?? '', asset.id].join('/')
      if (seen.has(key)) return []
      seen.add(key)
      const [x, y, r, b] = layer.sourceCrop ?? [0, 0, 1, 1]
      const crop: PixelRect = {
        left: x * asset.width,
        top: y * asset.height,
        width: (r - x) * asset.width,
        height: (b - y) * asset.height,
      }
      const panel = page.layers.find((l) => l.id === layer.parentId)
      const origin: NonNullable<GenerationInput['castSource']> = {
        pageId: page.id,
        layerId: layer.id,
        generationId: record.id,
        label: (page.name + ' · ' + (panel?.name ?? layer.name)).slice(0, 200),
      }
      return [{ origin, pageNumber: index + 1, asset, crop, subjects: record.input.subjects! }]
    })
  })
}
export function nextShotCast(subjects: GenerationSubject[]): GenerationSubject[] {
  return subjects.map(({ designId, prompt, negative, position, center }) => ({
    designId,
    prompt,
    negative,
    ...(center ? { center: [...center] as [number, number] } : {}),
    position: position ? [...position] : undefined,
  }))
}
