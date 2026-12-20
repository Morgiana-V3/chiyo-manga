/** 将纸面切线定向到阅读顺序，供画布预览、手绘切格和工作台指令共同使用。 */
import type { Action } from '@/shared/model'
import { localPoint, splitPanel, splitShotTarget } from '@/shared/panel/panel-geometry'
import type { Point } from '@/shared/polygon'
import type { Layer, Page } from '@/shared/schema/project'

type SplitAction = Extract<Action, { type: 'panel.split' }>
type Cut = {
  /** 被切分的画格，使用页面中的实际位置和旋转角度。 */
  panel: Layer
  /** 起点和终点都采用纸面像素坐标，允许反向拖动。 */
  from: Point
  to: Point
  /** 留白总宽度，单位为纸面像素。 */
  gapPx: number
  /** 竖切时决定先读左侧还是右侧。 */
  direction: 'rtl' | 'ltr'
  /** 默认由面积最大的格继承原镜头，按下 Alt 或指定换边时反选。 */
  isSwap?: boolean
}

const orientCut = ({ panel, from, to, direction }: Cut) => {
  // 切线正侧保留原格编号。按读向校正笔划，避免反向拖动让两个分格互换。
  const [ax, ay] = localPoint(panel, from)
  const [bx, by] = localPoint(panel, to)
  const isHorizontal = Math.abs(bx - ax) >= Math.abs(by - ay)
  const isReverse = isHorizontal ? bx > ax : by > ay === (direction === 'rtl')
  return isReverse ? { from: to, to: from } : { from, to }
}

type SplitPreview = {
  line: Pick<Cut, 'from' | 'to'>
  pieces: [Point[], Point[]]
  target: 'new' | 'original'
}

/**
 * 计算按阅读顺序排列的两个多边形和镜头归属，拖动时不分配图层编号。
 * @example storyboardService.previewSplit({ panel, from, to, gapPx: 12, direction: 'rtl' })
 */
const previewSplit = (input: Cut): SplitPreview => {
  const line = orientCut(input)
  const pieces = splitPanel({ layer: input.panel, ...line, gapPx: input.gapPx })
  const target = splitShotTarget({ pieces, isSwap: input.isSwap })
  return { line, pieces, target }
}

/**
 * 校验切线并生成可撤销的单刀动作，让原镜头和对白各保留一份。
 * @example storyboardService.createSplitAction({ ...cut, page, isSwap: true })
 */
const createSplitAction = (input: Cut & { page: Page }): SplitAction => {
  const { page, panel, gapPx, isSwap } = input
  const { line, target } = previewSplit(input)
  return {
    type: 'panel.split',
    pageId: page.id,
    id: panel.id,
    newPanelId: crypto.randomUUID(),
    ...line,
    gap: gapPx,
    keepLettering: true,
    ...(isSwap && panel.storyboardShot ? { shotTarget: target } : {}),
    childIds: Object.fromEntries(
      page.layers
        .filter((entry) => entry.parentId === panel.id)
        .map((entry) => [entry.id, crypto.randomUUID()]),
    ),
  }
}

export { previewSplit, createSplitAction }
export type { SplitAction }
