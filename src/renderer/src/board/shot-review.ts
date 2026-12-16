import { surfaceCaption } from '../../../shared/surface-text'
import {
  outputAsset,
  resolveBlocking,
  type NaiV5Recipe,
  type NaiV5Subject,
} from '../../../shared/board'
import { blockingSubjects } from '../../../shared/scene-blocking'
import { letteringParts, speakerName } from '../../../shared/lettering'
import { defaultBinding } from '../../../shared/book-spreads'
import { publicationPages, type Layer, type Page, type Project } from '../../../shared/model'
import { readingWindow } from '../../../shared/panel-order'
import { insertPanelArtwork, visiblePrintLayers } from '../../../shared/layers'
import { imageLayer } from '../../../shared/card-layer'
import { visibleLocalBounds } from '../../../shared/panel-geometry'
import { subjectCenter } from '../../../shared/subject-captions'
import { screenTravel, type ShotCamera } from '../../../shared/shot-camera'
import { panelShotChoices, panelShotSize } from './panel-shots'

// Use the printed lines, including merged speech and off-panel captions. The
// script draft and the panel prompt can include information the reader lacks.
export function shotLines(
  page: Page,
  panel?: Layer,
  assets: ReadonlyArray<Pick<Project['assets'][number], 'id' | 'sha256'>> = [],
) {
  return visiblePrintLayers(page)
    .filter(
      (l) =>
        (l.kind === 'balloon' || (l.kind === 'image' && l.surfaceText)) &&
        (!panel || l.parentId === panel.id),
    )
    .sort((a, b) => (a.readingOrder ?? Infinity) - (b.readingOrder ?? Infinity))
    .flatMap((l) => {
      if (l.kind === 'image') {
        const caption = surfaceCaption(
          l.surfaceText,
          assets.find((a) => a.id === l.assetId)?.sha256,
        )
        return caption ? [{ id: l.id, ...caption }] : []
      }
      const name = speakerName(l)
      const text = letteringParts(l)
        .map((t) => t.replaceAll('\n', ''))
        .filter(Boolean)
        .join('　')
      return text ? [{ id: l.id, name, text }] : []
    })
}
export function shotNeighbors(project: Project, page: Page, panel: Layer, boardId?: string) {
  const direction = (project.binding ?? defaultBinding).direction
  const pages = publicationPages(project)
  // Only compare an unadopted variant to other panels of that same variant.
  const variant = !pages.some((p) => p.page.id === page.id)
  const source = variant ? [{ page, start: 1, end: page.spread ? 2 : 1 }] : pages
  const reading = readingWindow(source, page.id, panel.id, direction)
  if (!reading?.current.panel) return
  function frame(entry: NonNullable<typeof reading>['current']) {
    const { page: owner, panel: layer } = entry
    const label = variant
      ? '备选'
      : 'P' + entry.start + (entry.end !== entry.start ? '–' + entry.end : '')
    if (!layer) return { page: owner, panel: layer, position: label + ' · 整页' }
    const shots = panelShotChoices(project, owner, layer.id, boardId)
    const card = (shots.find((o) => o.adopted) ?? shots[0])?.card
    const art = visiblePrintLayers(owner).filter(
      (l) => l.parentId === layer.id && (l.kind === 'image' || l.kind === 'stroke'),
    )
    const sourceImage = art
      .filter((l) => l.kind === 'image' && !l.imageMask && l.assetId)
      .at(-1)?.assetId
    const pending = !art.length && card ? outputAsset(card) : undefined
    const layout = resolveBlocking(project, card?.blocking)
    return {
      page: owner,
      panel: layer,
      position: label + ' · ' + (entry.position + 1) + ' 格',
      recipe:
        card && layout
          ? { ...card.recipe, subjects: blockingSubjects(card.recipe, layout) }
          : card?.recipe,
      source: sourceImage ?? pending,
      pending,
    }
  }
  return {
    previous: reading.previous && frame(reading.previous),
    current: frame(reading.current),
    next: reading.next && frame(reading.next),
    direction,
  }
}

// Preview a candidate using the same layer geometry and paint order as adoption.
// The on-page lettering stays visible and no preview layer enters the project.
export function shotInFrame(project: Project, page: Page, panel: Layer, candidate?: string) {
  if (!candidate) return page
  const asset = project.assets.find((a) => a.id === candidate)
  if (!asset) return page
  const layers = [...page.layers]
  insertPanelArtwork(layers, panel, imageLayer(asset, panel))
  return { ...page, layers }
}

// Estimate what a *new* result loses to the panel's bounding box. A custom crop
// on existing art or the corners of a slanted panel may cut off additional area.
export function shotFraming(panel: Layer, width: number, height: number) {
  if (!(width > 0 && height > 0) || !Number.isFinite(width + height)) return
  const box = visibleLocalBounds(panel)
  if (!(box.width > 0 && box.height > 0)) return
  const stretch = (width / height) * (box.height / box.width)
  const lost = Math.round((1 - Math.min(stretch, 1 / stretch)) * 100)
  if (lost < 12) return
  const size = panelShotSize(panel)
  const next = (size.width / size.height) * (box.height / box.width)
  const better = Math.min(next, 1 / next) > Math.min(stretch, 1 / stretch) + 0.05
  return { lost, edges: stretch > 1 ? '左右' : '上下', size: better ? size : undefined }
}

function actionCut(a?: ShotCamera, b?: ShotCamera) {
  if (!a || !b || b.beat === 'setup' || a.beat === 'reaction' || b.beat === 'reaction') return ''
  const opposite = {
    left: 'right',
    right: 'left',
    up: 'down',
    down: 'up',
    toward: 'away',
    away: 'toward',
  }
  if (a.travel && b.travel && opposite[a.travel] === b.travel)
    return (
      '从' +
      screenTravel[a.travel][0] +
      '切到' +
      screenTravel[b.travel][0] +
      '。若是同一人连续移动，检查有没有转身或交代新机位。'
    )
  if (a.beat === 'contact' && b.beat === 'contact')
    return '连续两格都在画接触。可把后一格留给落点或对方的反应。'
  return ''
}

export function continuityNote(
  prior: NaiV5Recipe | undefined,
  shot: NaiV5Recipe,
  next?: NaiV5Recipe,
) {
  const before = actionCut(prior?.camera, shot.camera)
  if (before) return '上格到本格，' + before
  const after = actionCut(shot.camera, next?.camera)
  if (after) return '本格到下格，' + after
  if (!prior) return ''
  if (prior.camera?.beat !== shot.camera?.beat || prior.camera?.travel !== shot.camera?.travel)
    return ''
  if (prior.camera?.framing !== shot.camera?.framing || prior.camera?.view !== shot.camera?.view)
    return ''
  const same =
    prior.prompt.trim().length > 0 &&
    prior.prompt.trim() === shot.prompt.trim() &&
    prior.subjects.length === shot.subjects.length &&
    prior.subjects.every((s, i) => {
      const other = shot.subjects[i]
      return (
        s.prompt.trim() === other.prompt.trim() &&
        s.center?.[0] === other.center?.[0] &&
        s.center?.[1] === other.center?.[1]
      )
    })
  if (same) return '两格的画面和角色描述相同。想让时间往前走，可以只改一个动作，或切到动作的结果。'
  const camera = prior.camera
  if (!camera?.framing) return ''
  const a = prior.subjects
  const b = shot.subjects
  if (!a.length || a.length !== b.length || !a.some((s) => s.center) || !b.some((s) => s.center))
    return ''
  const near = a.every((s, i) => {
    const [x, y] = subjectCenter(s, i, a.length)
    const [u, v] = subjectCenter(b[i], i, b.length)
    return Math.abs(x - u) < 0.085 && Math.abs(y - v) < 0.1
  })
  if (!near) return ''
  return '与上一格景别相同，人物落点也接近。停顿可以保留，推进动作时可切到细节或换个高度。'
}

// The figures keep their identity and order. Offsetting their depth should never
// accidentally exchange their left/right relationship or copy a stale pose.
export function stagePair(
  subjects: NaiV5Subject[],
  layout: 'stagger' | 'opposite' | 'reverse',
): NaiV5Subject[] {
  if (subjects.length !== 2) return subjects
  const points = subjects.map((s, i) => subjectCenter(s, i, 2))
  if (layout === 'reverse')
    return subjects.map((s, i) => ({
      ...s,
      center: [Math.round((1 - points[i][0]) * 1000) / 1000, points[i][1]],
    }))
  const left = points[0][0] <= points[1][0] ? 0 : 1
  return subjects.map((s, i) => ({
    ...s,
    center: [i === left ? 0.24 : 0.76, layout === 'opposite' ? 0.5 : [0.64, 0.35][i]],
  }))
}
