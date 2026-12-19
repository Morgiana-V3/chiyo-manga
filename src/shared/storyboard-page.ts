import { makeLayer, type Page } from './model'
import { visiblePrintLayers } from './layers'

// Keep balloon geometry, but leave typesetting for after generation.
export function withoutStoryboardText(page: Page): Page {
  return {
    ...page,
    layers: page.layers
      .filter((l) => l.kind !== 'text')
      .map((l) => {
        if (l.kind === 'balloon')
          return { ...l, text: '', lobes: l.lobes?.map((b) => ({ ...b, text: '' })) }
        return l.surfaceText ? { ...l, surfaceText: null } : l
      }),
  }
}

// Carry the layout into a separate draft. Do not import artwork, text, camera
// bindings, approval state or author notes from the manuscript.
export function newStoryboardPage(source?: Page): Page {
  const panels = source ? visiblePrintLayers(source).filter((l) => l.kind === 'panel') : []
  return {
    id: crypto.randomUUID(),
    name: source ? source.name.slice(0, 190) + ' · 分镜稿' : '分镜稿',
    storyboard: true,
    width: source?.width ?? 1200,
    height: source?.height ?? 1800,
    dpi: source?.dpi ?? 300,
    margin: source?.margin ?? 60,
    spread: source?.spread,
    printRenderer: 'software-v1',
    layers: panels.map((p) =>
      makeLayer('panel', {
        name: p.name,
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation,
        shape: p.shape,
        vertices: p.vertices,
        readingOrder: p.readingOrder,
        fill: '#ffffff',
        stroke: p.stroke,
        strokeWidth: p.strokeWidth,
      }),
    ),
  }
}
