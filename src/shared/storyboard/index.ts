/** 分镜切格入口。预览与提交共用切线、读向、格距和镜头继承规则。 */
import { createSplitAction, previewSplit } from './cut'
import { planPanelDivision } from './division'

/**
 * 预览切线、创建单次切分或规划整组等分。
 * @example storyboardService.planPanelDivision({ page, panelId: panel.id, axis: 'rows', count: 3, gapPx: 12, direction: 'rtl' })
 */
const storyboardService = { previewSplit, createSplitAction, planPanelDivision }

export { storyboardService }
export type { DivisionAxis } from './division'
