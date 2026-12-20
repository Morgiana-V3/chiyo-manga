/** 从画页收集台词和气泡，计算排字框并把编辑内容转换为图层变更。 */
import { UserIssue } from '@/shared/outcome'
import { balloonFit } from '@/shared/lettering/balloon-fit'
import { annotationHitPanel } from '@/shared/review/annotations'
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import { isLayerLocked } from '@/shared/layer/layers'
import { letteringOutline, pageLettering } from '@/shared/lettering/dialogue'
import { makeLayer, type Action, type Layer, type Page } from '@/shared/model'
import { outsidePanel, type Point } from '@/shared/panel/panel-geometry'
import type { BoardBox } from '@/renderer/src/service/board'

import { layoutBalloonText } from './balloon-text'

export type LetteringEdit = {
  /** 排字所属页面标识。 */
  pageId: string
  /** 开始编辑时的目标图层。 */
  layer: Layer
  /** 是否正在新建排字图层。 */
  creating: boolean
  /** 当前气泡分瓣的数组下标，省略时编辑主体。 */
  lobe?: number
  /** 待应用的台词或说明文字。 */
  text: string
  /** 是否从上到下竖排文字。 */
  vertical: boolean
  /** 排字字号，单位为纸面像素。 */
  fontSize: number
  /** 是否平衡对白各行长度，省略时沿用图层设置。 */
  balanceDialogue?: boolean
  /** 是否正在画面上直接编辑文字。 */
  inline: boolean
  /** 提交时是否根据文字重新适配气泡，未设置时沿用当前范围。 */
  fit?: boolean
}

/**
 * 将拖动范围约束到页面并生成排字区域。
 * @example letteringBox({ paper, layer, start, end })
 */
export const letteringBox = ({
  paper,
  layer,
  start,
  end,
}: {
  paper: Pick<Page, 'width' | 'height'>
  layer: Layer
  start: Point
  end?: Point
}): BoardBox => {
  const isBalloon = layer.kind === 'balloon'
  const minSize = isBalloon ? 88 : 48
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
  const tailSpace = !end && isBalloon ? Math.min(paper.height - height, height * 0.3) : 0
  return {
    x: Math.max(0, Math.min(paper.width - width, left)),
    y: Math.max(0, Math.min(paper.height - height - tailSpace, top)),
    width,
    height,
  }
}

/**
 * 在指定起点建立文字或气泡图层的初始数据。
 * @example startLetteringLayer(kind, paper, start)
 */
export const startLetteringLayer = (kind: 'balloon' | 'text', paper: Page, start: Point) => {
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
  return { ...layer, ...letteringBox({ paper, layer, start }) }
}

// 只有整块文字放得下时才挂到画格内。跨格气泡保留在纸面上，避免尾巴和对白被裁掉。
/**
 * 将排字图层关联到所处的页面内容。
 * @example attachLettering(page, layer)
 */
export const attachLettering = (page: Page, layer: Layer): Layer => {
  const { x, y, width, height } = layer
  const panel = annotationHitPanel({ page, pageX: x + width / 2, pageY: y + height / 2 })?.panel
  if (!panel || isLayerLocked(page.layers, panel)) return layer
  if (letteringOutline(layer).some((point) => outsidePanel(panel, point))) return layer
  return { ...layer, parentId: panel.id, folderId: panel.folderId }
}

/**
 * 按阅读方向排列可填入台词的位置。
 * @example letteringTargets(page, direction)
 */
export const letteringTargets = (page: Page, direction: 'rtl' | 'ltr' = 'rtl') => {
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

/**
 * 读取整层或指定分瓣的文字，分瓣不存在时返回 undefined。
 * @example partText(layer, lobe)
 */
export const partText = (layer: Layer, lobe?: number) => {
  return lobe === undefined ? layer.text : layer.lobes?.[lobe]?.text
}

/**
 * 将排字修改应用到图层副本，处理留白与多瓣气泡。
 * @example editedLettering({ layer, edit, isBlank })
 */
export const editedLettering = ({
  layer,
  edit,
  isBlank = false,
}: {
  layer: Layer
  edit: LetteringEdit
  isBlank?: boolean
}): Layer => {
  const { vertical: isVertical, fontSize, balanceDialogue } = edit
  const text = isBlank ? '' : edit.text
  if (edit.lobe === undefined) {
    const next = { ...layer, text: edit.text, vertical: isVertical, fontSize, balanceDialogue }
    if (edit.fit) {
      Object.assign(
        next,
        balloonFit({ layer: next, layout: layoutBalloonText, isTipPreserved: !edit.creating }),
      )
    }
    next.text = text
    return next
  }
  const lobes = layer.lobes?.map((lobe, index) => (index === edit.lobe ? { ...lobe, text } : lobe))
  return { ...layer, lobes, vertical: isVertical, fontSize, balanceDialogue }
}

/**
 * 核对原文后生成排字动作，原文已变化时提示重新编辑。
 * @example letteringAction(page, edit)
 */
export const letteringAction = (page: Page, edit: LetteringEdit): Action | undefined => {
  if (page.id !== edit.pageId) return
  const { layer, lobe, text, fontSize, vertical: isVertical } = edit
  if (edit.creating) {
    return { type: 'layer.add', pageId: page.id, layer: editedLettering({ layer, edit }) }
  }
  const current = page.layers.find((entry) => entry.id === layer.id)
  const original = partText(layer, lobe)
  if (!current || isLayerLocked(page.layers, current) || original === undefined) return
  const patch: Partial<Layer> = {}
  if (text !== original) {
    if (partText(current, lobe) !== original) {
      throw new UserIssue('文字已变更，请重新打开编辑')
    }
    if (lobe === undefined) {
      patch.text = text
    } else {
      patch.lobes = editedLettering({ layer: current, edit }).lobes
    }
  }
  if (fontSize !== layer.fontSize) {
    patch.fontSize = fontSize
  }
  if (isVertical !== layer.vertical) {
    patch.vertical = isVertical
  }
  if (!!edit.balanceDialogue !== !!layer.balanceDialogue) {
    patch.balanceDialogue = !!edit.balanceDialogue
  }
  if (edit.fit && lobe === undefined) {
    Object.assign(patch, balloonFit({ layer: { ...current, ...patch }, layout: layoutBalloonText }))
  }
  if (!Object.keys(patch).length) return
  return { type: 'layer.update', pageId: page.id, id: layer.id, patch }
}
