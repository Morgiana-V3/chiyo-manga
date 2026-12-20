/** 维护正在编辑的构图、焦点和手势状态，提供进入构图与定位纸面区域的入口。 */
import { readonly, reactive, type InjectionKey } from 'vue'

import type { CompositionTool } from '@/shared/desktop/view'

export type { CompositionTool } from '@/shared/desktop/view'

type CompositionContext = {
  boardId?: string
  itemId?: string
  pageId?: string
  tool: CompositionTool
  pickingBreakoutTargets?: boolean
  settingsPage?: string
  inspectPage?: string
  openTechniques?: boolean
  orderingPanels?: boolean
  framingId?: string
  activeGesture?: boolean
  inspectorFocus?: { kind: 'text' | 'annotation'; id: string }
  transforming: boolean
  focusMode: boolean
  showGuides: boolean
  splitGap: number
}

const initialComposition = (): CompositionContext => ({
  boardId: undefined,
  itemId: undefined,
  pageId: undefined,
  tool: 'select',
  pickingBreakoutTargets: false,
  transforming: false,
  inspectorFocus: undefined,
  settingsPage: undefined,
  inspectPage: undefined,
  openTechniques: false,
  orderingPanels: false,
  framingId: undefined,
  activeGesture: false,
  focusMode: false,
  showGuides: false,
  splitGap: 20,
})

const current = reactive<CompositionContext>(initialComposition())
const composition = readonly(current)

/**
 * 在指定画布打开构图并定位对应页面。
 * @example compositionService.openComposition(boardId, itemId, pageId)
 */
const setComposition = (boardId?: string, itemId?: string, pageId?: string) => {
  Object.assign(current, initialComposition(), { boardId, itemId, pageId })
}

/**
 * 切换构图编辑工具。
 * @example compositionService.selectTool('knife')
 */
const selectTool = (tool: CompositionTool) => {
  current.tool = tool
}

/**
 * 按指定状态显示或隐藏辅助线。
 * @example compositionService.changeGuides({ isVisible: true })
 */
const changeGuides = ({ isVisible }: { isVisible: boolean }) => {
  current.showGuides = isVisible
}

/**
 * 切换辅助线的显示状态。
 * @example compositionService.toggleGuides()
 */
const toggleGuides = () => {
  current.showGuides = !current.showGuides
}

/**
 * 标记构图变换开始。
 * @example compositionService.beginTransform()
 */
const beginTransform = () => {
  current.transforming = true
}

/**
 * 结束当前构图变换。
 * @example compositionService.finishTransform()
 */
const finishTransform = () => {
  current.transforming = false
}

/**
 * 收起构图页面设置。
 * @example compositionService.closeSettings()
 */
const closeSettings = () => {
  current.settingsPage = undefined
}

/**
 * 切换指定页面的构图设置。
 * @example compositionService.toggleSettings(pageId)
 */
const toggleSettings = (pageId: string) => {
  current.settingsPage = current.settingsPage === pageId ? undefined : pageId
}

/**
 * 指定正在调整取景的图层，省略标识时结束取景。
 * @example compositionService.frameLayer(layerId)
 */
const frameLayer = (layerId?: string) => {
  current.framingId = layerId
}

/**
 * 打开或关闭越框目标选择。
 * @example compositionService.pickBreakoutTargets({ isOpen })
 */
const pickBreakoutTargets = ({ isOpen }: { isOpen: boolean }) => {
  current.pickingBreakoutTargets = isOpen
}

/**
 * 开始调整画格的阅读顺序。
 * @example compositionService.startPanelOrder()
 */
const startPanelOrder = () => {
  current.orderingPanels = true
}

/**
 * 结束画格阅读顺序调整。
 * @example compositionService.endPanelOrder()
 */
const endPanelOrder = () => {
  current.orderingPanels = false
}

/**
 * 更新构图是否处于手势操作中。
 * @example compositionService.changeGesture({ isActive })
 */
const changeGesture = ({ isActive }: { isActive: boolean }) => {
  current.activeGesture = isActive
}

/**
 * 请求工作台打开分镜技法选择。
 * @example compositionService.requestTechniques()
 */
const requestTechniques = () => {
  current.openTechniques = true
}

/**
 * 标记本次技法选择请求已处理。
 * @example compositionService.finishTechniqueRequest()
 */
const finishTechniqueRequest = () => {
  current.openTechniques = false
}

/**
 * 请求属性面板聚焦到指定检查项。
 * @example compositionService.focusInspector(target)
 */
const focusInspector = (target?: CompositionContext['inspectorFocus']) => {
  current.inspectorFocus = target
}

/**
 * 进入专注编辑模式。
 * @example compositionService.enterFocusMode()
 */
const enterFocusMode = () => {
  current.focusMode = true
}

/**
 * 退出专注编辑模式并恢复常规视图。
 * @example compositionService.leaveFocusMode()
 */
const leaveFocusMode = () => {
  current.focusMode = false
}

/**
 * 将指定页设为当前属性检查对象。
 * @example compositionService.inspectPage(pageId)
 */
const inspectPage = (pageId?: string) => {
  current.inspectPage = pageId
}

/**
 * 按画稿像素设置刀口间距，滑杆和数值框共用取整与范围限制。
 * @example compositionService.setSplitGap(12)
 */
const setSplitGap = (gapPx: number) => {
  if (!Number.isFinite(gapPx)) return
  current.splitGap = Math.min(100, Math.max(0, Math.round(gapPx)))
}

/**
 * 控制构图工具、辅助线、格间距和专注模式。
 * @example compositionService.setSplitGap(12)
 */
const compositionService = {
  openComposition: setComposition,
  selectTool,
  changeGuides,
  toggleGuides,
  beginTransform,
  finishTransform,
  closeSettings,
  toggleSettings,
  frameLayer,
  pickBreakoutTargets,
  startPanelOrder,
  endPanelOrder,
  changeGesture,
  requestTechniques,
  finishTechniqueRequest,
  focusInspector,
  enterFocusMode,
  leaveFocusMode,
  inspectPage,
  setSplitGap,
}

export { composition, compositionService }

export const openCompositionEditor: InjectionKey<(id: string) => Promise<void>> =
  Symbol('open-composition-editor')

export const revealPaperArea: InjectionKey<(bounds: DOMRect) => void> = Symbol('reveal-paper-area')
