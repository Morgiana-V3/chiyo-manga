import { balloonFit } from '../../../shared/balloon-fit'
import { layoutBalloonText } from '../balloon-text'
import { annotationHitPanel } from '../../../shared/annotations'
import { defaultTail } from '../../../shared/balloon-geometry'
import { isLayerLocked } from '../../../shared/layers'
import { letteringOutline, pageLettering } from '../../../shared/lettering'
import { makeLayer, type Action, type Layer, type Page } from '../../../shared/model'
import { outsidePanel, type Point } from '../../../shared/panel-geometry'
import type { BoardBox } from './geometry'

export interface LetteringEdit {
  pageId: string
  layer: Layer
  creating: boolean
  lobe?: number
  text: string
  vertical: boolean
  fontSize: number
  balanceDialogue?: boolean
  inline: boolean
  fit?: boolean
}

export function letteringBox(
  paper: Pick<Page, 'width' | 'height'>,
  layer: Layer,
  start: Point,
  end?: Point,
): BoardBox {
  const balloon = layer.kind === 'balloon'
  const minSize = balloon ? 88 : 48
  const clickWidth = layer.vertical ? 142 : 260
  const clickHeight = layer.vertical ? 260 : 142
  const width = Math.min(
    paper.width,
    end ? Math.max(minSize, Math.abs(end[0] - start[0])) : clickWidth,
  )
  const height = Math.min(
    paper.height,
    end ? Math.max(minSize, Math.abs(end[1] - start[1])) : clickHeight,
  )
  const left = end ? Math.min(start[0], end[0]) : start[0] - width / 2
  const top = end ? Math.min(start[1], end[1]) : start[1] - height / 2
  const tailSpace = !end && balloon ? Math.min(paper.height - height, height * 0.3) : 0
  return {
    x: Math.max(0, Math.min(paper.width - width, left)),
    y: Math.max(0, Math.min(paper.height - height - tailSpace, top)),
    width,
    height,
  }
}

export function startLetteringLayer(kind: 'balloon' | 'text', paper: Page, start: Point) {
  const layer = makeLayer(
    kind,
    kind === 'balloon'
      ? {
          balloonStyle: 'organic',
          tails: [defaultTail()],
          autoFit: true,
          balanceDialogue: true,
          textPadding: 14,
        }
      : { fill: 'none', strokeWidth: 0 },
  )
  return { ...layer, ...letteringBox(paper, layer, start) }
}

// Only attach when the entire new block fits. A balloon straddling a frame
// stays on the page so neither its tail nor the dialogue gets clipped.
export function attachLettering(page: Page, layer: Layer): Layer {
  const { x, y, width, height } = layer
  const panel = annotationHitPanel(page, x + width / 2, y + height / 2)?.panel
  if (!panel || isLayerLocked(page.layers, panel)) return layer
  if (letteringOutline(layer).some((point) => outsidePanel(panel, point))) return layer
  return { ...layer, parentId: panel.id, folderId: panel.folderId }
}

export function letteringTargets(page: Page, direction: 'rtl' | 'ltr' = 'rtl') {
  return pageLettering(page, direction).flatMap(({ layer }) => {
    if (layer.soundCurve || isLayerLocked(page.layers, layer)) return []
    const lobes = (layer.lobes ?? []).map(({ beforeBody }, index) => ({
      layerId: layer.id,
      lobe: index,
      beforeBody,
    }))
    return [
      ...lobes.filter((lobe) => lobe.beforeBody),
      { layerId: layer.id, lobe: undefined },
      ...lobes.filter((lobe) => !lobe.beforeBody),
    ]
  })
}

export function partText(layer: Layer, lobe?: number) {
  return lobe === undefined ? layer.text : layer.lobes?.[lobe]?.text
}

export function editedLettering(layer: Layer, edit: LetteringEdit, blank = false): Layer {
  const { vertical, fontSize, balanceDialogue } = edit
  const text = blank ? '' : edit.text
  if (edit.lobe === undefined) {
    const next = { ...layer, text: edit.text, vertical, fontSize, balanceDialogue }
    if (edit.fit) Object.assign(next, balloonFit(next, layoutBalloonText, !edit.creating))
    next.text = text
    return next
  }
  const lobes = layer.lobes?.map((lobe, index) => (index === edit.lobe ? { ...lobe, text } : lobe))
  return { ...layer, lobes, vertical, fontSize, balanceDialogue }
}

export function letteringAction(page: Page, edit: LetteringEdit): Action | undefined {
  if (page.id !== edit.pageId) return
  const { layer, lobe, text, fontSize, vertical } = edit
  if (edit.creating) {
    return { type: 'layer.add', pageId: page.id, layer: editedLettering(layer, edit) }
  }
  const current = page.layers.find((entry) => entry.id === layer.id)
  const original = partText(layer, lobe)
  if (!current || isLayerLocked(page.layers, current) || original === undefined) return
  const patch: Partial<Layer> = {}
  if (text !== original) {
    if (partText(current, lobe) !== original) throw new Error('文字已变更，请重新打开编辑')
    if (lobe === undefined) patch.text = text
    else patch.lobes = editedLettering(current, edit).lobes
  }
  if (fontSize !== layer.fontSize) patch.fontSize = fontSize
  if (vertical !== layer.vertical) patch.vertical = vertical
  if (!!edit.balanceDialogue !== !!layer.balanceDialogue)
    patch.balanceDialogue = !!edit.balanceDialogue
  if (edit.fit && lobe === undefined)
    Object.assign(patch, balloonFit({ ...current, ...patch }, layoutBalloonText))
  if (!Object.keys(patch).length) return
  return { type: 'layer.update', pageId: page.id, id: layer.id, patch }
}
