/** 在独立页面快照上推演连续切格，保证作者看到的预览与提交的动作来自同一份结果。 */
import { UserIssue } from '@/shared/outcome'
import { applyPanelSplit } from '@/shared/panel/panel-actions'
import {
  largestShotPanel,
  panelVertices,
  layerPaperPoint,
  visibleLocalBounds,
} from '@/shared/panel/panel-geometry'
import { area } from '@/shared/polygon'
import type { Layer, Page } from '@/shared/schema/project'

import { createSplitAction, type SplitAction } from './cut'

type DivisionAxis = 'rows' | 'columns'
type Division = {
  /** 只读原页，预览成功或失败都不能改写它。 */
  page: Page
  /** 在原页内定位目标，避免传入另一版本的画格。 */
  panelId: string
  /** 按行或按列等分，取旋转前的局部方向。 */
  axis: DivisionAxis
  /** 最终格数，范围 2 至 6。 */
  count: number
  /** 相邻两格的留白，范围 0 至 100 纸面像素。 */
  gapPx: number
  /** 竖切后画格的阅读顺序。 */
  direction: 'rtl' | 'ltr'
  /** 默认复制普通对象。渲染进程可注入能解开响应式代理的复制函数。 */
  clonePage?: (source: Page) => Page
}

/**
 * 生成等分画格的动作组、预览图层和以纸面像素计的各格尺寸。
 * @example storyboardService.planPanelDivision({ page, panelId, axis: 'rows', count: 3, gapPx: 12, direction: 'rtl' })
 */
const planPanelDivision = ({
  page: source,
  panelId,
  axis,
  count,
  gapPx: gap,
  direction,
  clonePage = structuredClone,
}: Division) => {
  if (!Number.isInteger(count) || count < 2 || count > 6) {
    throw new UserIssue('请选择 2 至 6 格', 'INVALID_INPUT')
  }
  if (!Number.isFinite(gap) || gap < 0 || gap > 100) {
    throw new UserIssue('格距应在 0 至 100 px 之间', 'INVALID_INPUT')
  }
  const page = clonePage(source)
  const currentPanel = page.layers.find((layer) => layer.id === panelId && layer.kind === 'panel')
  if (!currentPanel) {
    throw new UserIssue('画格已移除，请重新选择', 'PROJECT_CHANGED')
  }
  // 带底稿的画格每切一次都会重新取景，后续切线仍按最初的纸面范围定位。
  const panel = structuredClone(currentPanel)
  const hasShot = !!panel.storyboardShot
  const bounds = visibleLocalBounds(panel)
  const isRows = axis === 'rows'
  const extent = isRows ? bounds.height : bounds.width
  const size = (extent - gap * (count - 1)) / count
  if (size < 8) {
    throw new UserIssue('画格太小，请减少格数或格距', 'INVALID_INPUT')
  }
  const actions: SplitAction[] = []
  // 从尾格开始切，剩余部分始终继承原编号，旋转后也能沿用原格坐标。
  for (let part = count - 1; part >= 1; part--) {
    const offset = part * size + (part - 0.5) * gap
    const x = bounds.minX + (direction === 'rtl' ? extent - offset : offset)
    const y = bounds.minY + offset
    const from = layerPaperPoint(panel, isRows ? [bounds.minX, y] : [x, bounds.minY])
    const to = layerPaperPoint(panel, isRows ? [bounds.maxX, y] : [x, bounds.maxY])
    const cut = createSplitAction({ page, panel: currentPanel, from, to, gapPx: gap, direction })
    if (hasShot) {
      cut.shotTarget = 'original'
    }
    applyPanelSplit(page, cut)
    actions.push(cut)
  }
  // 梯形等宽不等面积。等全部分割完成后，用纸面平方像素比较各格。
  if (hasShot) {
    const ids = new Set([panel.id, ...actions.map((a) => a.newPanelId)])
    const pieces = page.layers.filter((l) => ids.has(l.id))
    const visibleArea = (l: Layer) => area(panelVertices(l)) * l.width * l.height
    const largest = pieces[largestShotPanel(pieces.map(visibleArea))]
    const cut = actions.find((a) => a.newPanelId === largest.id)
    if (cut) {
      cut.shotTarget = 'new'
      largest.storyboardShot = pieces[0].storyboardShot
      delete pieces[0].storyboardShot
    }
  }
  return { actions, layers: page.layers, size }
}

export { planPanelDivision }
export type { DivisionAxis }
