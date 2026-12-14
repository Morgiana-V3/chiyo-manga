import { isLayerLocked, isLayerVisible } from './layers'
import { makeLayer, type Action, type Layer, type Page } from './model'
import type { Point } from './panel-geometry'
import { panelReadingOrder, type Direction } from './panel-order'
import type { StoryboardTechnique, TechniqueLayout } from './storyboard-techniques'

type Beat = StoryboardTechnique['beats'][number]
type BoardEdit = Extract<Action, { type: 'board.edit' }>
interface Slot {
  left: number
  top: number
  right: number
  bottom: number
  vertices?: Point[]
  borderless?: boolean
}

// Work in reading order (the leading edge is 0). Mirror once, including polygon vertices,
// when converting the layout to the physical paper.
function row(count: number, top: number, bottom: number, split = 0.5): Slot[] {
  const edges = count === 2 ? [0, split, 1] : Array.from({ length: count + 1 }, (_, i) => i / count)
  return edges.slice(1).map((right, i) => ({ left: edges[i], top, right, bottom }))
}

function stack(count: number): Slot[] {
  return Array.from({ length: count }, (_, i) => ({
    left: 0,
    top: i / count,
    right: 1,
    bottom: (i + 1) / count,
  }))
}

function grid(count: number, staggered = false): Slot[] {
  const rows = Math.ceil(count / 2)
  const slots: Slot[] = []
  for (let i = 0; i < rows; i++) {
    const split = staggered ? [0.64, 0.36][i % 2] : 0.5
    slots.push(...row(Math.min(2, count - i * 2), i / rows, (i + 1) / rows, split))
  }
  return slots
}

function diagonal(count: number): Slot[] {
  return row(count, 0, 1).map(({ left, right, top, bottom }) => {
    const tilt = 0.18 / count
    const min = left > 0 ? left - tilt : left
    const max = right < 1 ? right + tilt : right
    const width = max - min
    const vertices: Point[] = [
      [left > 0 ? (2 * tilt) / width : 0, 0],
      [1, 0],
      [right < 1 ? 1 - (2 * tilt) / width : 1, 1],
      [0, 1],
    ]
    return { left: min, top, right: max, bottom, vertices }
  })
}

function layoutSlots(layout: TechniqueLayout, count: number): Slot[] {
  if (layout === 'split-top' || layout === 'split-middle') {
    if (count !== 4) throw new Error('三排四格版式需要四个画格')
    const split = layout === 'split-top' ? 0 : 1
    return [0, 1, 2].flatMap((index) => row(index === split ? 2 : 1, index / 3, (index + 1) / 3))
  }
  if (layout === 'wide-first' || layout === 'wide-middle' || layout === 'wide-last') {
    if (count !== 5) throw new Error('三排宽格版式需要五个画格')
    const emphasis = { 'wide-first': 0, 'wide-middle': 1, 'wide-last': 2 }[layout]
    const rows: Slot[] = []
    let y = 0
    for (let i = 0; i < 3; i++) {
      const wide = i === emphasis
      const end = i === 2 ? 1 : y + (wide ? 0.4 : 0.3)
      rows.push(...row(wide ? 1 : 2, y, end))
      y = end
    }
    return rows
  }
  if (layout === 'overlap') {
    if (count !== 2) {
      throw new Error('格框叠置需要前后两个画格')
    }
    return [
      { left: 0, top: 0, right: 0.64, bottom: 0.62 },
      { left: 0.36, top: 0.4, right: 1, bottom: 1 },
    ]
  }
  if (layout === 'spread') {
    if (count !== 3) {
      throw new Error('跨页版式需要一幅通栏和两个细节格')
    }
    return [...row(1, 0, 0.65), ...row(2, 0.65, 1)]
  }
  if (layout === 'portrait-sidebar') {
    if (count !== 4) {
      throw new Error('全身造型画需要一幅全身像和三个旁格')
    }
    return [
      { left: 0, top: 0, right: 0.5, bottom: 1, borderless: true },
      ...stack(3).map((slot) => ({ ...slot, left: 0.5 })),
    ]
  }
  if (layout === 'serpentine') {
    if (count !== 4) {
      throw new Error('蛇形四格需要两行各两个画格')
    }
    return [...row(2, 0, 0.5), ...row(2, 0.5, 1).reverse()]
  }
  if (layout === 'diagonal-strips') {
    // Transpose the side-by-side polygons into stacked strips and retain their winding.
    return diagonal(count).map(({ left, right, vertices }) => ({
      left: 0,
      top: left,
      right: 1,
      bottom: right,
      vertices: vertices?.map(([x, y]): Point => [y, x]).reverse(),
    }))
  }
  if (layout === 'inset') {
    if (count !== 2) throw new Error('插格需要主格和细节格两个步骤')
    return [...row(1, 0, 1), { left: 0.6, top: 0.61, right: 0.965, bottom: 0.955 }]
  }
  if (layout === 'vertical-span') {
    if (count !== 3) throw new Error('纵跨行版式需要一个纵格和两个相邻格')
    return [
      { left: 0, top: 0, right: 0.47, bottom: 1 },
      { left: 0.47, top: 0, right: 1, bottom: 0.5 },
      { left: 0.47, top: 0.5, right: 1, bottom: 1 },
    ]
  }
  if (count === 1) return layout === 'panorama' ? row(1, 0.28, 0.72) : row(1, 0, 1)
  switch (layout) {
    case 'pair':
    case 'triptych':
      return row(count, 0, 1)
    case 'diagonal':
      return diagonal(count)
    case 'column':
    case 'borderless':
      return stack(count)
    case 'panorama':
      return [...row(1, 0, 0.4), ...row(count - 1, 0.4, 1)]
    case 'hero':
      return [...row(count - 1, 0, 0.32), ...row(1, 0.32, 1)]
    case 'pause':
      return [...row(count - 1, 0, 0.39), ...row(1, 0.57, 1)]
    case 'staggered':
      return count === 2
        ? [
            { left: 0, top: 0, right: 0.79, bottom: 0.5 },
            { left: 0.21, top: 0.5, right: 1, bottom: 1 },
          ]
        : grid(count, true)
    default:
      return grid(count)
  }
}

function checkedBeats(
  technique: StoryboardTechnique,
  beats: readonly Beat[],
  step?: number,
): Beat[] {
  if (!beats.length || beats.length > 6 || beats.length !== technique.beats.length)
    throw new Error('分镜步骤与所选技巧不一致')
  if (step !== undefined && (!Number.isInteger(step) || step < 1 || step > beats.length))
    throw new Error('请选择技法中的有效步骤')
  const chosen = step === undefined ? beats : [beats[step - 1]]
  return chosen.map((beat) => {
    const title = beat.title.trim()
    const direction = beat.direction.trim()
    if (!title || title.length > 200) throw new Error('每格名称需为 1 至 200 个字符')
    if (!direction || direction.length > 10000)
      throw new Error('每格分镜说明需为 1 至 10000 个字符')
    return { title, direction }
  })
}

export function buildTechniqueLayers(
  page: Page,
  technique: StoryboardTechnique,
  direction: Direction,
  beats: readonly Beat[],
): Layer[] {
  const shots = checkedBeats(technique, beats)
  const margin = technique.layout === 'bleed' ? 0 : page.margin
  const innerWidth = page.width - 2 * margin
  const innerHeight = page.height - 2 * margin
  const halfGap = Math.min(innerWidth, innerHeight) * 0.011
  return layoutSlots(technique.layout, shots.length).map((slot, i) => {
    const left = slot.left * innerWidth + (slot.left > 0 ? halfGap : 0)
    const right = slot.right * innerWidth - (slot.right < 1 ? halfGap : 0)
    const top = slot.top * innerHeight + (slot.top > 0 ? halfGap : 0)
    const bottom = slot.bottom * innerHeight - (slot.bottom < 1 ? halfGap : 0)
    if (Math.min(right - left, bottom - top) < 8)
      throw new Error('画格空间不足，请减小页面边距或使用更大画纸')
    let vertices = slot.vertices
    if (direction === 'rtl' && vertices)
      vertices = vertices.map(([x, y]): Point => [1 - x, y]).reverse()
    return makeLayer('panel', {
      x: margin + (direction === 'rtl' ? innerWidth - right : left),
      y: margin + top,
      width: right - left,
      height: bottom - top,
      ...(vertices ? { shape: 'polygon' as const, vertices } : {}),
      ...(slot.borderless || technique.layout === 'borderless' || technique.layout === 'bleed'
        ? { stroke: 'none', strokeWidth: 0 }
        : {}),
      readingOrder: i + 1,
      name: shots[i].title,
      prompt: shots[i].direction,
      storyboardTechniques: [
        { id: technique.id, step: technique.sourceSteps?.[i] ?? i + 1, title: shots[i].title },
      ],
    })
  })
}

export function canCreateTechniquePanels(page: Page): boolean {
  return page.layers.length === 0 && !page.approvedDraft
}

export function techniquePanels(page: Page, direction: Direction): Layer[] {
  const byId = new Map(page.layers.map((layer) => [layer.id, layer]))
  const panels = page.layers.filter((layer) => {
    if (layer.kind !== 'panel' || !isLayerVisible(page.layers, layer)) return false
    for (let node: Layer | undefined = layer; node; node = byId.get(node.folderId ?? ''))
      if (node.opacity === 0) return false
    return true
  })
  return panelReadingOrder(panels, direction)
}

function appendDirection(panel: Layer, beat: Beat): string {
  const text = beat.title + '：' + beat.direction
  const existing = '\n\n' + panel.prompt + '\n\n'
  if (
    existing.includes('\n\n' + text + '\n\n') ||
    (panel.name === beat.title && existing.includes('\n\n' + beat.direction + '\n\n'))
  )
    return panel.prompt
  const next = panel.prompt ? panel.prompt + '\n\n' + text : text
  if (next.length > 10000) throw new Error('追加后分镜说明超过 10000 个字符，请缩短这一格的说明')
  return next
}

export function planTechniqueEdits(
  page: Page,
  technique: StoryboardTechnique,
  direction: Direction,
  beats: readonly Beat[],
  mode: 'create' | 'apply',
  startId?: string,
  step?: number,
): BoardEdit {
  if (mode === 'create') {
    if (!canCreateTechniquePanels(page))
      throw new Error('本页已有画面，请选择现有画格，或在新页建立分镜')
    const layers = buildTechniqueLayers(page, technique, direction, beats)
    return {
      type: 'board.edit',
      actions: layers.map((layer) => ({ type: 'layer.add', pageId: page.id, layer })),
    }
  }
  const shots = checkedBeats(technique, beats, step)
  const panels = techniquePanels(page, direction)
  const start = startId ? panels.findIndex((panel) => panel.id === startId) : 0
  if (start < 0) throw new Error('起始漫画格已变化，请重新选择')
  const targets = panels.slice(start, start + shots.length)
  if (targets.length !== shots.length) throw new Error('从起始格开始的可见漫画格数量不足')
  if (targets.some((panel) => isLayerLocked(page.layers, panel)))
    throw new Error('目标漫画格或其文件夹已锁定')
  return {
    type: 'board.edit',
    actions: targets.map((panel, i) => {
      const techniques = (panel.storyboardTechniques ?? []).filter(
        (item) => item.id !== technique.id,
      )
      const entry = {
        id: technique.id,
        step: technique.sourceSteps?.[(step ?? i + 1) - 1] ?? step ?? i + 1,
        title: shots[i].title,
      }
      techniques.push(entry)
      return {
        type: 'layer.update',
        pageId: page.id,
        id: panel.id,
        patch: { prompt: appendDirection(panel, shots[i]), storyboardTechniques: techniques },
      }
    }),
  }
}
