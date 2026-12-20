/** 分镜服务。统一预览与提交，组织分格、画框和整页分镜的计算。 */
export { storyboardService } from './service'
export type { DivisionAxis } from './division'
export {
  buildTechniqueLayers,
  canCreateTechniquePanels,
  planTechniqueEdits,
  techniquePanels,
} from './storyboard-application'
export { renderStoryboardFrame, storyboardProjection } from './storyboard-frame'
export {
  layoutDividers,
  moveDivider,
  shiftedDivider,
  type LayoutDivider,
  type LayoutHandle,
} from './storyboard-layout'
export { newStoryboardPage, withoutStoryboardText } from './storyboard-page'
